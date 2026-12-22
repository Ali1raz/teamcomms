import z from "zod";
import type { Message, Prisma } from "@/generated/prisma/client";
import { THREAD_REPLY_LIMIT } from "@/lib/app/constants";
import { sensitiveInfoAj } from "@/lib/arcjet-helpers";
import type { ConversationScopeType } from "@/lib/conversation";
import { inngest } from "@/lib/inngest/client";
import { analyzeContent, validMentionIds } from "@/lib/mentions";
import { isManagerRole } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { groupReactions } from "@/lib/utils";
import {
  createMessageSchema,
  listMessagesSchema,
  messageListItemSchema,
  RawReactionSchema,
  saveMessageSchema,
  subscribeMessageSchema,
  toggleReactionSchema,
  unsaveMessageSchema,
  unsubscribeMessageSchema,
  updateMessageSchema,
} from "../(organization)/organizations/schema";
import { readsecurityMiddleware } from "../middlewares/arcjet/read";
import { standardsecurityMiddleware } from "../middlewares/arcjet/standard";
import { writesecurityMiddleware } from "../middlewares/arcjet/write";
import { requireAuthMiddleware } from "../middlewares/auth";
import { base } from "../middlewares/bast";
import { requireMemberMiddleware } from "../middlewares/member";
import {
  requireActiveOrganizationMiddleware,
  requireOrganizationMiddleware,
} from "../middlewares/organization";
import { requireMessageCreatePermissionMiddleware } from "../middlewares/permission";
import { requireTeamAccessMiddleware } from "../middlewares/team";

async function findConversationInOrganization(
  scope: ConversationScopeType,
  organizationId: string
) {
  if (scope.kind === "team") {
    return prisma.team.findFirst({
      where: { id: scope.teamId, organizationId },
      select: { id: true },
    });
  }
  return prisma.channel.findFirst({
    where: { id: scope.channelId, organizationId },
    select: { id: true },
  });
}

function messageScopeWhere(scope: ConversationScopeType) {
  return scope.kind === "team"
    ? { teamId: scope.teamId }
    : { channelId: scope.channelId };
}

function organizationScopeWhere(organizationId: string) {
  return {
    OR: [{ team: { organizationId } }, { channel: { organizationId } }],
  };
}

async function findAccessibleMessage(
  messageId: string,
  organizationId: string,
  userId: string,
  role: string
) {
  const message = await prisma.message.findFirst({
    where: { id: messageId, ...organizationScopeWhere(organizationId) },
    select: { id: true, teamId: true },
  });

  if (!message) return { message: null, reason: "not-found" as const };

  if (message.teamId && !isManagerRole(role)) {
    const teamMember = await prisma.teamMember.findUnique({
      where: { teamId_userId: { teamId: message.teamId, userId } },
      select: { id: true },
    });

    if (!teamMember) return { message: null, reason: "forbidden" as const };
  }

  return { message, reason: null };
}

// Keyset cursor. Anchoring on (createdAt, id) keeps pagination working even
// when the last message of a page is deleted between requests.
function encodeMessageCursor(message: { id: string; createdAt: Date }) {
  return `${message.createdAt.toISOString()}_${message.id}`;
}

function decodeMessageCursor(cursor: string) {
  const separator = cursor.lastIndexOf("_");
  if (separator <= 0) return null;

  const createdAt = new Date(cursor.slice(0, separator));
  const id = cursor.slice(separator + 1);
  if (Number.isNaN(createdAt.getTime()) || !id) return null;

  return { createdAt, id };
}

export const createMessage = base
  .use(requireAuthMiddleware)
  .use(requireOrganizationMiddleware)
  .use(requireMemberMiddleware)
  .use(requireMessageCreatePermissionMiddleware)
  .use(standardsecurityMiddleware)
  .use(writesecurityMiddleware)
  .route({
    method: "POST",
    path: "/messages",
    summary: "create new message",
    tags: ["message"],
  })
  .input(createMessageSchema)
  .use(requireActiveOrganizationMiddleware, (input) => input.organizationId)
  .use(requireTeamAccessMiddleware, (input) =>
    input.scope.kind === "team" ? input.scope.teamId : null
  )
  .output(z.custom<Message & { mentionedUserIds: string[] }>())
  .handler(async ({ context, input, errors }) => {
    // Run the PII check here because the middleware layer cannot see parsed input.
    const analyzed = analyzeContent(input.content);
    if (!analyzed || (!analyzed.plainText && !input.imageUrl)) {
      throw errors.BAD_REQUEST({ message: "Message content is required" });
    }

    const sensitiveInfoDecision = await sensitiveInfoAj().protect(
      context.request,
      {
        userId: context.user.id,
        // image-only messages have no plain text; fall back to the raw content
        // so the PII check still runs on whatever text exists.
        sensitiveInfoValue: analyzed.plainText ?? input.content,
      }
    );

    if (sensitiveInfoDecision.isDenied()) {
      if (sensitiveInfoDecision.reason.isSensitiveInfo()) {
        throw errors.FORBIDDEN({
          message:
            "Sensitive information detected. Please remove PII (e.g. credit card numbers, phone numbers) and try again!",
        });
      }

      throw errors.FORBIDDEN({
        message: "Request blocked!",
      });
    }

    const scopeWhere = messageScopeWhere(input.scope);
    const scopeTeamId = input.scope.kind === "team" ? input.scope.teamId : null;

    // These reads are independent of each other, so run them concurrently
    // instead of paying three sequential round trips before the write.
    const [conversation, parentMessage, mentionedUserIds] = await Promise.all([
      findConversationInOrganization(input.scope, context.organization.id),
      input.threadId
        ? prisma.message.findFirst({
            where: {
              id: input.threadId,
              threadId: null,
              ...scopeWhere,
            },
            select: { id: true },
          })
        : null,
      validMentionIds({
        teamId: scopeTeamId,
        organizationId: context.organization.id,
        authorId: context.user.id,
        candidateIds: analyzed?.candidateMentionIds ?? [],
      }),
    ]);

    if (!conversation) {
      throw errors.NOT_FOUND({ message: "Conversation not found" });
    }

    if (input.threadId && !parentMessage) {
      throw errors.BAD_REQUEST({ message: "Parent message not found" });
    }

    // A single nested write is already atomic, so no interactive transaction
    // is needed here; it would only hold a connection longer.
    const message = await prisma.message.create({
      data: {
        content: input.content,
        imageUrl: input.imageUrl,
        userId: context.user.id,
        threadId: input.threadId,
        ...scopeWhere,
        mentions: {
          createMany: {
            data: mentionedUserIds.map((userId) => ({ userId })),
          },
        },
      },
    });

    if (mentionedUserIds.length) {
      try {
        await inngest.send({
          id: `message-users-mentioned-${message.id}`, // dedupes duplicate sends
          name: "message/users.mentioned",
          data: {
            messageId: message.id,
            mentionedUserIds,
            organizationId: context.organization.id,
            teamId: scopeTeamId,
          },
        });
      } catch (error) {
        // The message is already saved; a queue failure must not fail the send.
        console.error("Failed to queue mention emails", error);
      }
    }

    if (input.threadId) {
      try {
        await inngest.send({
          id: `message-subscription-reply-${message.id}`,
          name: "message/reply.created",
          data: {
            messageId: message.id,
            parentMessageId: input.threadId,
            organizationId: context.organization.id,
            teamId: scopeTeamId,
          },
        });
      } catch (error) {
        // The reply is already saved; a queue failure must not fail the send.
        console.error("Failed to queue subscription reply emails", error);
      }
    }

    return { ...message, mentionedUserIds };
  });

export const listMessages = base
  .use(requireAuthMiddleware)
  .use(requireOrganizationMiddleware)
  .use(requireMemberMiddleware)
  .use(standardsecurityMiddleware)
  .use(readsecurityMiddleware)
  .route({
    method: "GET",
    path: "/messages",
    summary: "List messages",
    tags: ["message"],
  })
  .input(listMessagesSchema)
  .use(requireTeamAccessMiddleware, (input) =>
    input.scope.kind === "team" ? input.scope.teamId : null
  )
  .output(
    z.object({
      messages: z.array(messageListItemSchema),
      nextCursor: z.string().nullable(),
    })
  )
  .handler(async ({ context, errors, input }) => {
    const conversation = await findConversationInOrganization(
      input.scope,
      context.organization.id
    );

    if (!conversation) {
      throw errors.NOT_FOUND({ message: "Conversation not found" });
    }

    const limit = input.limit;

    // When a messageId is supplied, filter down to that single message so the
    // UI can surface a specific message (e.g. from a mention email link).
    if (input.messageId) {
      const message = await prisma.message.findFirst({
        where: {
          id: input.messageId,
          threadId: null,
          ...messageScopeWhere(input.scope),
          ...organizationScopeWhere(context.organization.id),
        },
        select: {
          id: true,
          content: true,
          imageUrl: true,
          createdAt: true,
          _count: { select: { replies: true } },
          reactions: {
            orderBy: { createdAt: "asc" },
            select: {
              emoji: true,
              userId: true,
            },
          },
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              image: true,
            },
          },
          mentions: {
            select: {
              userId: true,
            },
          },
          subscriptions: {
            where: { userId: context.user.id },
            select: { id: true },
          },
        },
      });

      if (!message) {
        return { messages: [], nextCursor: null };
      }

      const { subscriptions, ...messageFields } = message;

      return {
        messages: [
          {
            ...messageFields,
            repliesCount: message._count.replies,
            reactions: groupReactions(message.reactions, context.user.id),
            mentionedUserIds: message.mentions.map((m) => m.userId),
            subscribedByMe: subscriptions.length > 0,
          },
        ],
        nextCursor: null,
      };
    }

    const baseWhere: Prisma.MessageWhereInput = {
      threadId: null,
      ...messageScopeWhere(input.scope),
      ...organizationScopeWhere(context.organization.id),
    };
    const cursor = input.cursor ? decodeMessageCursor(input.cursor) : null;
    const where: Prisma.MessageWhereInput = cursor
      ? {
          AND: [
            baseWhere,
            {
              OR: [
                { createdAt: { lt: cursor.createdAt } },
                { createdAt: cursor.createdAt, id: { lt: cursor.id } },
              ],
            },
          ],
        }
      : baseWhere;

    const rows = await prisma.message.findMany({
      where,
      // Fetch one extra row to know whether another page exists without an
      // extra empty round trip.
      take: limit + 1,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: {
        id: true,
        content: true,
        imageUrl: true,
        createdAt: true,
        _count: { select: { replies: true } },
        reactions: {
          orderBy: { createdAt: "asc" },
          select: {
            emoji: true,
            userId: true,
          },
        },
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            image: true,
          },
        },
        mentions: {
          select: {
            userId: true,
          },
        },
        savedBy: {
          where: { userId: context.user.id },
          select: { id: true },
        },
        subscriptions: {
          where: { userId: context.user.id },
          select: { id: true },
        },
      },
    });

    const hasMore = rows.length > limit;
    const messages = hasMore ? rows.slice(0, limit) : rows;
    const nextCursor =
      hasMore && messages.length > 0
        ? encodeMessageCursor(messages[messages.length - 1])
        : null;

    return {
      messages: messages.map(
        ({
          _count,
          reactions,
          mentions,
          savedBy,
          subscriptions,
          ...message
        }) => ({
          ...message,
          repliesCount: _count.replies,
          reactions: groupReactions(reactions, context.user.id),
          mentionedUserIds: mentions.map((m) => m.userId),
          savedByMe: savedBy.length > 0,
          subscribedByMe: subscriptions.length > 0,
        })
      ),
      nextCursor,
    };
  });

export const updateMessage = base
  .use(requireAuthMiddleware)
  .use(requireOrganizationMiddleware)
  .use(requireMemberMiddleware)
  .use(standardsecurityMiddleware)
  .use(writesecurityMiddleware)
  .route({
    method: "PUT",
    path: "/messages/:messageId",
    summary: "update message",
    tags: ["message"],
  })
  .input(updateMessageSchema)
  .use(requireActiveOrganizationMiddleware, (input) => input.organizationId)
  .output(
    z.object({
      message: z.custom<Message>(),
      canEdit: z.boolean(),
    })
  )
  .handler(async ({ context, input, errors }) => {
    // Run the PII check here because the middleware layer cannot see parsed input.
    const analyzed = analyzeContent(input.content);
    if (!analyzed || (!analyzed.plainText && !input.imageUrl)) {
      throw errors.BAD_REQUEST({ message: "Message content is required" });
    }

    const sensitiveInfoDecision = await sensitiveInfoAj().protect(
      context.request,
      {
        userId: context.user.id,
        // image-only messages have no plain text; fall back to the raw content
        // so the PII check still runs on whatever text exists.
        sensitiveInfoValue: analyzed.plainText ?? input.content,
      }
    );

    if (sensitiveInfoDecision.isDenied()) {
      if (sensitiveInfoDecision.reason.isSensitiveInfo()) {
        throw errors.FORBIDDEN({
          message:
            "Sensitive information detected. Please remove PII (e.g. credit card numbers, phone numbers) and try again!",
        });
      }

      throw errors.FORBIDDEN({
        message: "Request blocked!",
      });
    }

    const message = await prisma.message.findFirst({
      where: {
        id: input.messageId,
        ...organizationScopeWhere(context.organization.id),
      },
      select: {
        id: true,
        userId: true,
        teamId: true,
        mentions: {
          select: {
            userId: true,
          },
        },
      },
    });

    if (!message) {
      throw errors.NOT_FOUND();
    }

    if (message.userId !== context.user.id) {
      throw errors.FORBIDDEN();
    }

    const mentionedUserIds = await validMentionIds({
      teamId: message.teamId ?? null,
      organizationId: context.organization.id,
      authorId: context.user.id,
      candidateIds: analyzed?.candidateMentionIds ?? [],
    });

    const previousIds = new Set(message.mentions.map((m) => m.userId));
    const nextIds = new Set(mentionedUserIds);
    const removedIds = [...previousIds].filter((id) => !nextIds.has(id));
    const newlyMentionedIds = mentionedUserIds.filter(
      (id) => !previousIds.has(id)
    );

    // Diff mentions instead of wiping and recreating every row. This keeps
    // row identity (and any future read/notification state) stable across edits.
    const updatedMessage = await prisma.message.update({
      where: {
        id: input.messageId,
      },
      data: {
        content: input.content,
        // Preserve attachment edits from the message editor instead of silently dropping them.
        imageUrl: input.imageUrl,
        mentions: {
          deleteMany: { userId: { in: removedIds } },
          createMany: {
            data: newlyMentionedIds.map((userId) => ({ userId })),
            skipDuplicates: true,
          },
        },
      },
    });

    if (newlyMentionedIds.length) {
      try {
        await inngest.send({
          id: `message-users-mentioned-${input.messageId}-${updatedMessage.updatedAt.getTime()}`,
          name: "message/users.mentioned",
          data: {
            messageId: updatedMessage.id,
            mentionedUserIds: newlyMentionedIds,
          },
        });
      } catch (error) {
        console.error("Failed to queue mention emails", error);
      }
    }

    return {
      message: updatedMessage,
      canEdit: message.userId === context.user.id,
    };
  });

export const deleteMessage = base
  .use(requireAuthMiddleware)
  .use(requireOrganizationMiddleware)
  .use(requireMemberMiddleware)
  .use(standardsecurityMiddleware)
  .use(writesecurityMiddleware)
  .route({
    method: "DELETE",
    path: "/messages/:messageId",
    summary: "Delete a message",
    tags: ["message"],
  })
  .input(
    z.object({
      organizationId: z.string().min(1),
      messageId: z.string(),
    })
  )
  .use(requireActiveOrganizationMiddleware, (input) => input.organizationId)
  .output(
    z.object({
      id: z.string(),
    })
  )
  .handler(async ({ context, input, errors }) => {
    const message = await prisma.message.findFirst({
      where: {
        id: input.messageId,
        ...organizationScopeWhere(context.organization.id),
      },
      select: {
        id: true,
        userId: true,
        teamId: true,
      },
    });

    if (!message) {
      throw errors.NOT_FOUND();
    }

    if (message.userId !== context.user.id) {
      throw errors.FORBIDDEN({
        message: "You do not have permission to delete this message.",
      });
    }

    await prisma.message.delete({
      where: { id: input.messageId },
    });

    return { id: input.messageId };
  });

export const toggleReaction = base
  .use(requireAuthMiddleware)
  .use(requireOrganizationMiddleware)
  .use(requireMemberMiddleware)
  .use(requireMessageCreatePermissionMiddleware)
  .use(standardsecurityMiddleware)
  .use(writesecurityMiddleware)
  .route({
    method: "POST",
    path: "/messages/:messageId/reactions",
    summary: "Toggle a reaction on a message",
    tags: ["message"],
  })
  .input(toggleReactionSchema)
  .use(requireActiveOrganizationMiddleware, (input) => input.organizationId)
  .output(
    z.object({
      messageId: z.string(),
      reactions: z.array(RawReactionSchema),
    })
  )
  .handler(async ({ context, input, errors }) => {
    const message = await prisma.message.findFirst({
      where: {
        id: input.messageId,
        ...organizationScopeWhere(context.organization.id),
      },
      select: {
        id: true,
        teamId: true,
      },
    });

    if (!message) {
      throw errors.NOT_FOUND();
    }

    const existing = await prisma.messageReaction.findUnique({
      where: {
        userId_messageId: {
          userId: context.user.id,
          messageId: input.messageId,
        },
      },
      select: {
        emoji: true,
      },
    });

    // A user can only react once per message. Reacting again with the same
    // emoji removes the reaction (toggle off); a different emoji swaps it.
    // deleteMany + upsert keep these writes race-safe: a concurrent request
    // can no longer trip the unique constraint between read and write.
    if (existing?.emoji === input.emoji) {
      await prisma.messageReaction.deleteMany({
        where: {
          userId: context.user.id,
          messageId: input.messageId,
        },
      });
    } else {
      await prisma.messageReaction.upsert({
        where: {
          userId_messageId: {
            userId: context.user.id,
            messageId: input.messageId,
          },
        },
        create: {
          emoji: input.emoji,
          userId: context.user.id,
          messageId: input.messageId,
        },
        update: {
          emoji: input.emoji,
        },
      });
    }

    const updated = await prisma.message.findUnique({
      where: { id: input.messageId },
      select: {
        reactions: {
          orderBy: { createdAt: "asc" },
          select: {
            emoji: true,
            userId: true,
          },
        },
      },
    });

    return {
      messageId: input.messageId,
      reactions: updated?.reactions ?? [],
    };
  });

export const listThreads = base
  .use(requireAuthMiddleware)
  .use(requireOrganizationMiddleware)
  .use(requireMemberMiddleware)
  .use(standardsecurityMiddleware)
  .use(readsecurityMiddleware)
  .route({
    method: "GET",
    path: "/messages/:threadId/threads",
    summary: "List threads",
    tags: ["message"],
  })
  .input(
    z.object({
      threadId: z.string(),
    })
  )
  .output(
    z.object({
      parent: messageListItemSchema,
      threads: z.array(messageListItemSchema),
    })
  )
  .handler(async ({ errors, input, context }) => {
    const parent = await prisma.message.findFirst({
      where: {
        id: input.threadId,
        ...organizationScopeWhere(context.organization.id),
      },
      select: {
        id: true,
        teamId: true,
        content: true,
        imageUrl: true,
        createdAt: true,
        _count: { select: { replies: true } },
        reactions: {
          orderBy: { createdAt: "asc" },
          select: {
            emoji: true,
            userId: true,
          },
        },
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            image: true,
          },
        },
        mentions: {
          select: {
            userId: true,
          },
        },
        subscriptions: {
          where: { userId: context.user.id },
          select: { id: true },
        },
        replies: {
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: THREAD_REPLY_LIMIT,
          select: {
            id: true,
            content: true,
            imageUrl: true,
            createdAt: true,
            _count: { select: { replies: true } },
            reactions: {
              orderBy: { createdAt: "asc" },
              select: {
                emoji: true,
                userId: true,
              },
            },
            user: {
              select: {
                id: true,
                name: true,
                email: true,
                image: true,
              },
            },
            mentions: {
              select: {
                userId: true,
              },
            },
            subscriptions: {
              where: { userId: context.user.id },
              select: { id: true },
            },
          },
        },
      },
    });

    if (!parent) {
      throw errors.NOT_FOUND();
    }

    // Destructure replies out so parent shape matches the output schema
    const {
      replies,
      _count,
      reactions,
      mentions,
      subscriptions,
      teamId: _teamId,
      ...parentFields
    } = parent;

    return {
      parent: {
        ...parentFields,
        repliesCount: _count.replies,
        reactions: groupReactions(reactions, context.user.id),
        mentionedUserIds: mentions.map((m) => m.userId),
        subscribedByMe: subscriptions.length > 0,
      },
      threads: [...replies]
        .reverse()
        .map(
          ({
            _count,
            reactions,
            mentions: threadMentions,
            subscriptions: threadSubscriptions,
            ...thread
          }) => ({
            ...thread,
            repliesCount: _count.replies,
            reactions: groupReactions(reactions, context.user.id),
            mentionedUserIds: threadMentions.map((m) => m.userId),
            subscribedByMe: threadSubscriptions.length > 0,
          })
        ),
    };
  });

export const saveMessage = base
  .use(requireAuthMiddleware)
  .use(requireOrganizationMiddleware)
  .use(requireMemberMiddleware)
  .use(standardsecurityMiddleware)
  .use(writesecurityMiddleware)
  .route({
    method: "POST",
    path: "/messages/save",
    summary: "save a message",
    tags: ["message"],
  })
  .input(saveMessageSchema)
  .use(requireActiveOrganizationMiddleware, (input) => input.organizationId)
  .output(z.object({ saved: z.boolean() }))
  .handler(async ({ context, input, errors }) => {
    const message = await prisma.message.findFirst({
      where: { id: input.messageId },
      select: {
        id: true,
        team: { select: { organizationId: true } },
        channel: { select: { organizationId: true } },
      },
    });

    const orgId =
      message?.team?.organizationId ?? message?.channel?.organizationId;
    if (!message || orgId !== context.organization.id) {
      throw errors.NOT_FOUND({ message: "Message not found" });
    }

    await prisma.savedMessage.upsert({
      where: {
        userId_messageId: {
          userId: context.user.id,
          messageId: input.messageId,
        },
      },
      create: {
        userId: context.user.id,
        messageId: input.messageId,
      },
      update: {},
    });

    return { saved: true };
  });

export const unsaveMessage = base
  .use(requireAuthMiddleware)
  .use(requireOrganizationMiddleware)
  .use(requireMemberMiddleware)
  .use(standardsecurityMiddleware)
  .use(writesecurityMiddleware)
  .route({
    method: "POST",
    path: "/messages/unsave",
    summary: "unsave a message",
    tags: ["message"],
  })
  .input(unsaveMessageSchema)
  .use(requireActiveOrganizationMiddleware, (input) => input.organizationId)
  .output(z.object({ saved: z.boolean() }))
  .handler(async ({ context, input }) => {
    await prisma.savedMessage.deleteMany({
      where: {
        userId: context.user.id,
        messageId: input.messageId,
      },
    });
    return { saved: false };
  });

export const subscribeMessage = base
  .use(requireAuthMiddleware)
  .use(requireOrganizationMiddleware)
  .use(requireMemberMiddleware)
  .use(standardsecurityMiddleware)
  .use(writesecurityMiddleware)
  .route({
    method: "POST",
    path: "/messages/subscribe",
    summary: "Subscribe to a message",
    tags: ["message"],
  })
  .input(subscribeMessageSchema)
  .use(requireActiveOrganizationMiddleware, (input) => input.organizationId)
  .output(z.object({ subscribed: z.boolean() }))
  .handler(async ({ context, input, errors }) => {
    const access = await findAccessibleMessage(
      input.messageId,
      context.organization.id,
      context.user.id,
      context.member.role
    );

    if (!access.message) {
      if (access.reason === "forbidden") {
        throw errors.FORBIDDEN({
          message: "You are not a member of this team",
        });
      }
      throw errors.NOT_FOUND({ message: "Message not found" });
    }

    await prisma.messageSubscription.upsert({
      where: {
        userId_messageId: {
          userId: context.user.id,
          messageId: input.messageId,
        },
      },
      create: {
        userId: context.user.id,
        messageId: input.messageId,
      },
      update: {},
    });

    return { subscribed: true };
  });

export const unsubscribeMessage = base
  .use(requireAuthMiddleware)
  .use(requireOrganizationMiddleware)
  .use(requireMemberMiddleware)
  .use(standardsecurityMiddleware)
  .use(writesecurityMiddleware)
  .route({
    method: "POST",
    path: "/messages/unsubscribe",
    summary: "Unsubscribe from a message",
    tags: ["message"],
  })
  .input(unsubscribeMessageSchema)
  .use(requireActiveOrganizationMiddleware, (input) => input.organizationId)
  .output(z.object({ subscribed: z.boolean() }))
  .handler(async ({ context, input, errors }) => {
    const access = await findAccessibleMessage(
      input.messageId,
      context.organization.id,
      context.user.id,
      context.member.role
    );

    if (!access.message) {
      if (access.reason === "forbidden") {
        throw errors.FORBIDDEN({
          message: "You are not a member of this team",
        });
      }
      throw errors.NOT_FOUND({ message: "Message not found" });
    }

    await prisma.messageSubscription.deleteMany({
      where: {
        userId: context.user.id,
        messageId: input.messageId,
      },
    });

    return { subscribed: false };
  });
