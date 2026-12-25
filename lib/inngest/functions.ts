import { SendEmail } from "@/app/action";
import { provisionDefaultChannels } from "@/lib/channel-provisioning";
import { analyzeContent } from "@/lib/mentions";
import { isManagerRole } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { env } from "../env";
import { inngest } from "./client";

export const sendMentionEmails = inngest.createFunction(
  {
    id: "message-send-mention-emails",
    triggers: [{ event: "message/users.mentioned" }],
    retries: 4,
  },
  async ({ event, step }) => {
    const { messageId, mentionedUserIds } = event.data;

    const loaded = await step.run("load-mention-context", async () => {
      const message = await prisma.message.findUnique({
        where: { id: messageId },
        select: {
          content: true,
          threadId: true,
          teamId: true,
          channelId: true,
          user: { select: { name: true } },
          team: { select: { name: true, organizationId: true } },
          channel: { select: { name: true, organizationId: true } },
        },
      });
      if (!message) return null;

      // Derive the organization from the message itself so events queued by an
      // edit (which don't carry it) still resolve the right scope.
      const organizationId =
        message.team?.organizationId ?? message.channel?.organizationId;
      if (!organizationId) return null;

      // Re-check the DB so a mention removed by a quick edit isn't emailed,
      // and so recipients who lost team/org membership don't get the mail.
      const recipients = await prisma.user.findMany({
        where: {
          id: { in: mentionedUserIds },
          mentions: { some: { messageId } },
          ...(message.teamId
            ? { teammembers: { some: { teamId: message.teamId } } }
            : { members: { some: { organizationId } } }),
        },
        select: { id: true, email: true },
      });

      const isThread = Boolean(message.threadId);
      const conversationId = message.teamId ?? message.channelId ?? "";
      const conversationKind = message.teamId ? "team" : "channel";

      return {
        authorName: message.user.name,
        conversationName:
          message.team?.name ?? message.channel?.name ?? "a conversation",
        snippet: analyzeContent(message.content)?.plainText.slice(0, 140) ?? "",
        organizationId,
        recipients,
        isThread,
        conversationId,
        conversationKind,
        parentId: isThread ? message.threadId : null,
      };
    });

    if (!loaded || !loaded.recipients.length) {
      return { skipped: true, reason: "no-recipients" };
    }

    for (const recipient of loaded.recipients) {
      // Per-recipient step ids stay stable across retries and unique per user,
      // so one failed send retries without re-sending to everyone else.
      await step.run(`send-mention-email-${recipient.id}`, async () => {
        const result = await SendEmail({
          to: recipient.email,
          subject: `${loaded.authorName} mentioned you in ${loaded.conversationName}`,
          meta: {
            description:
              loaded.snippet.trim() || "You were mentioned in a message.",
            link: `${env.NEXT_PUBLIC_BETTER_AUTH_URL}/organizations/${loaded.organizationId}/${loaded.conversationKind}/${loaded.conversationId}?messageId=${loaded.isThread ? loaded.parentId : messageId}${loaded.isThread ? `&threadId=${messageId}` : ""}`,
          },
        });
        // SendEmail returns { success: false } instead of throwing, so throw here or Inngest never retries.
        if (!result.success) throw new Error("Mention email failed");
      });
    }

    return { sent: loaded.recipients.length };
  }
);

export const sendSubscriptionReplyEmails = inngest.createFunction(
  {
    id: "message-send-subscription-reply-emails",
    triggers: [{ event: "message/reply.created" }],
    retries: 4,
    idempotency: "event.data.messageId",
  },
  async ({ event, step }) => {
    const { messageId } = event.data;

    const loaded = await step.run("load-reply-context", async () => {
      const reply = await prisma.message.findUnique({
        where: { id: messageId },
        select: {
          id: true,
          content: true,
          imageUrl: true,
          threadId: true,
          userId: true,
          teamId: true,
          channelId: true,
          user: { select: { name: true } },
          team: { select: { name: true, organizationId: true } },
          channel: { select: { name: true, organizationId: true } },
          mentions: { select: { userId: true } },
        },
      });
      if (!reply?.threadId) return null;

      const organizationId =
        reply.team?.organizationId ?? reply.channel?.organizationId;
      if (!organizationId) return null;

      const subscriptions = await prisma.messageSubscription.findMany({
        where: { messageId: reply.threadId },
        select: { userId: true },
      });
      const mentionedIds = new Set(reply.mentions.map((m) => m.userId));
      const recipientIds = subscriptions
        .map((subscription) => subscription.userId)
        .filter(
          (userId) => userId !== reply.userId && !mentionedIds.has(userId)
        );

      const plainText = analyzeContent(reply.content)?.plainText.trim() ?? "";
      const snippet =
        plainText.slice(0, 140) || (reply.imageUrl ? "Sent an image" : "");

      return {
        replyId: reply.id,
        parentMessageId: reply.threadId,
        organizationId,
        teamId: reply.teamId,
        conversationKind: reply.teamId
          ? ("team" as const)
          : ("channel" as const),
        conversationId: reply.teamId ?? reply.channelId ?? "",
        conversationName:
          reply.team?.name ?? reply.channel?.name ?? "a conversation",
        authorName: reply.user.name,
        snippet,
        recipientIds,
      };
    });

    if (!loaded || !loaded.recipientIds.length) {
      return { skipped: true, reason: "no-recipients" };
    }

    for (const recipientId of loaded.recipientIds) {
      // Per-recipient step ids stay stable across retries and unique per user,
      // so one failed send retries without re-sending to everyone else.
      await step.run(`send-subscription-email-${recipientId}`, async () => {
        const [subscription, recipient] = await Promise.all([
          prisma.messageSubscription.findUnique({
            where: {
              userId_messageId: {
                userId: recipientId,
                messageId: loaded.parentMessageId,
              },
            },
            select: { id: true },
          }),
          prisma.user.findUnique({
            where: { id: recipientId },
            select: {
              email: true,
              members: {
                where: { organizationId: loaded.organizationId },
                select: { role: true },
              },
              teammembers: {
                where: { teamId: loaded.teamId ?? "" },
                select: { id: true },
              },
              mentions: {
                where: { messageId: loaded.replyId },
                select: { id: true },
              },
            },
          }),
        ]);

        if (!subscription || !recipient) {
          return { skipped: true, reason: "no-longer-subscribed" };
        }

        const membership = recipient.members[0];
        if (!membership) {
          return { skipped: true, reason: "no-organization-access" };
        }

        if (
          loaded.teamId &&
          !isManagerRole(membership.role) &&
          recipient.teammembers.length === 0
        ) {
          return { skipped: true, reason: "no-team-access" };
        }

        if (recipient.mentions.length > 0) {
          return { skipped: true, reason: "mentioned" };
        }

        const description = [
          `${loaded.authorName} replied to a message you subscribed to in ${loaded.conversationName}.`,
          loaded.snippet ? `"${loaded.snippet}"` : "",
          "You are receiving this email because you subscribed to this message.",
        ]
          .filter(Boolean)
          .join("\n\n");

        const result = await SendEmail({
          to: recipient.email,
          subject: `${loaded.authorName} replied in ${loaded.conversationName}`,
          meta: {
            description,
            link: `${env.NEXT_PUBLIC_BETTER_AUTH_URL}/organizations/${loaded.organizationId}/${loaded.conversationKind}/${loaded.conversationId}?messageId=${loaded.parentMessageId}&threadId=${loaded.replyId}`,
            linkLabel: "View reply",
            secondaryLink: `${env.NEXT_PUBLIC_BETTER_AUTH_URL}/organizations/${loaded.organizationId}/subscribed`,
            secondaryLinkLabel: "Unsubscribe",
          },
        });
        // SendEmail returns { success: false } instead of throwing, so throw here or Inngest never retries.
        if (!result.success) {
          throw new Error("Subscription reply email failed");
        }

        return { sent: true };
      });
    }

    return { sent: loaded.recipientIds.length };
  }
);
