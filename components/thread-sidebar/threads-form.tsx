"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createLocalStorage } from "@ui-sdk/core";
import { useParams } from "next/navigation";
import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { MessageComposer } from "@/app/(organization)/organizations/[organizationId]/(conversation)/_components/message-composer";
import {
  type CreateMessageType,
  createMessageSchema,
} from "@/app/(organization)/organizations/schema";
import { useConversationErrorRecovery } from "@/hooks/use-conversation-error-recovery";
import { useMentionUsers } from "@/hooks/use-mention-users";
import { useOrganizationRole } from "@/hooks/use-organization-role";
import type { ConversationScope } from "@/lib/conversation";
import { conversationKey } from "@/lib/conversation";
import { type client, orpc } from "@/lib/orpc";
import type { InfiniteMessages } from "@/lib/types";
import { useRealtimeConversation } from "../conversation-realtime-provider";
import { useRealtimeThread } from "../realtime-thread-provider";
import { Button } from "../ui/button";
import { Field, FieldError, FieldGroup } from "../ui/field";

type ThreadsData = Awaited<ReturnType<typeof client.message.threads.list>>;
type ThreadItem = ThreadsData["threads"][number];

interface ThreadsFormProps {
  scope: ConversationScope;
  threadId: string;
  editingThread: ThreadItem | null;
  onCancelEdit: () => void;
}

export function ThreadsForm({
  scope,
  threadId,
  editingThread,
  onCancelEdit,
}: ThreadsFormProps) {
  const { organizationId } = useParams<{ organizationId: string }>();
  const queryClient = useQueryClient();

  const { send } = useRealtimeConversation();
  const recoverFromDeletedChannel = useConversationErrorRecovery(scope);

  const { send: sendThread } = useRealtimeThread();

  const threadsQueryOptions = orpc.message.threads.list.queryOptions({
    input: { threadId },
  });

  const messageListKey = conversationKey(scope);

  const { users, currentUser } = useMentionUsers(scope);
  const currentUserRole = useOrganizationRole();

  const form = useForm<CreateMessageType>({
    resolver: zodResolver(createMessageSchema),
    defaultValues: {
      organizationId,
      content: editingThread?.content ?? "",
      scope,
      imageUrl: editingThread?.imageUrl ?? undefined,
      threadId,
    },
    mode: "onChange",
  });

  useEffect(() => {
    form.reset({
      organizationId,
      content: editingThread?.content ?? "",
      scope,
      imageUrl: editingThread?.imageUrl ?? undefined,
      threadId,
    });
    // Keep the composer inputs synced with whichever reply is currently focused.
  }, [editingThread, scope, threadId, organizationId, form]);

  const createThreadMutation = useMutation(
    orpc.message.create.mutationOptions({
      onMutate: async (variables) => {
        await queryClient.cancelQueries({
          queryKey: threadsQueryOptions.queryKey,
        });
        await queryClient.cancelQueries({ queryKey: messageListKey });

        const prevData = queryClient.getQueryData<ThreadsData>(
          threadsQueryOptions.queryKey
        );
        const prevMessageListData =
          queryClient.getQueryData<InfiniteMessages>(messageListKey);

        // Build a temporary reply that matches ThreadItem exactly so it renders
        // immediately without waiting for the server round-trip.
        const optimisticThread: ThreadItem = {
          id: `optimistic-${crypto.randomUUID()}`,
          content: variables.content,
          imageUrl: variables.imageUrl ?? null,
          createdAt: new Date(),
          repliesCount: 0,
          reactions: [],
          // Reuse the real session user so the optimistic reply matches the current author.
          user: {
            id: currentUser.id,
            name: currentUser.name,
            email: currentUser.email,
            image:
              currentUser.image ??
              `https://avatar.vercel.sh/${currentUser.name ?? "U"}`,
            role: currentUserRole,
          },
        };

        // Append the optimistic reply at the end — server orders threads by
        // createdAt ASC so newest always goes last.
        if (prevData) {
          queryClient.setQueryData<ThreadsData>(threadsQueryOptions.queryKey, {
            ...prevData,
            threads: [...prevData.threads, optimisticThread],
          });
        }

        // Optimistically increment the reply count on the parent message so the
        // message list shows the updated count immediately without a refetch.
        if (prevMessageListData) {
          queryClient.setQueryData<InfiniteMessages>(messageListKey, {
            ...prevMessageListData,
            pages: prevMessageListData.pages.map((page) => ({
              ...page,
              messages: page.messages.map((message) =>
                message.id === threadId
                  ? {
                      ...message,
                      repliesCount: message.repliesCount + 1,
                    }
                  : message
              ),
            })),
          });
        }

        // Return both snapshots so onError can restore them.
        return { prevData, prevMessageListData };
      },
      onSuccess: (data) => {
        form.reset({
          organizationId,
          content: "",
          scope,
          imageUrl: undefined,
          threadId,
        });
        try {
          createLocalStorage(
            `draft:reply:${organizationId}:${threadId}`
          ).remove();
        } catch {
          // ignore storage errors
        }
        queryClient.invalidateQueries({
          queryKey: threadsQueryOptions.queryKey,
        });
        queryClient.invalidateQueries({ queryKey: messageListKey });

        sendThread({
          type: "reply:created",
          payload: {
            reply: {
              ...data,
              user: {
                id: currentUser.id,
                name: currentUser.name,
                image: currentUser.image ?? null,
                email: currentUser.email,
                role: currentUserRole,
              },
            },
          },
        });

        send({
          type: "message:reply:increment",
          payload: { messageId: threadId, delta: 1 },
        });
        toast.success("Reply sent successfully");
      },
      onError: (error, _variables, context) => {
        // Roll back the thread list to its pre-optimistic snapshot.
        if (context?.prevData) {
          queryClient.setQueryData(
            threadsQueryOptions.queryKey,
            context.prevData
          );
        }
        // Roll back the optimistic reply count increment in the message list.
        if (context?.prevMessageListData) {
          queryClient.setQueryData(messageListKey, context.prevMessageListData);
        }
        if (recoverFromDeletedChannel(error)) return;
        toast.error("Something bad happened, please try again!", {
          description: error instanceof Error ? error.message : null,
        });
      },
    })
  );

  const updateThreadMutation = useMutation(
    orpc.message.update.mutationOptions({
      onMutate: async (variables) => {
        await queryClient.cancelQueries({
          queryKey: threadsQueryOptions.queryKey,
        });

        const prevData = queryClient.getQueryData<ThreadsData>(
          threadsQueryOptions.queryKey
        );

        // Keep the reply list in place and just swap the edited content/image in the cache.
        queryClient.setQueryData<ThreadsData>(
          threadsQueryOptions.queryKey,
          (old) => {
            if (!old) return old;
            return {
              ...old,
              threads: old.threads.map((thread) =>
                thread.id === variables.messageId
                  ? {
                      ...thread,
                      content: variables.content,
                      imageUrl:
                        variables.imageUrl === undefined
                          ? thread.imageUrl
                          : variables.imageUrl,
                    }
                  : thread
              ),
            };
          }
        );

        return { prevData };
      },
      onSuccess: (data) => {
        sendThread({
          type: "reply:updated",
          payload: {
            reply: {
              id: data.message.id,
              content: data.message.content,
              imageUrl: data.message.imageUrl,
              createdAt: data.message.createdAt,
              user: {
                id: currentUser.id,
                name: currentUser.name,
                email: currentUser.email,
                image: currentUser.image ?? null,
                role: currentUserRole,
              },
            },
          },
        });

        toast.success("Reply updated successfully");
        try {
          createLocalStorage(
            `draft:reply:${organizationId}:${threadId}`
          ).remove();
        } catch {
          // ignore storage errors
        }
        onCancelEdit();
        form.reset({
          organizationId,
          content: "",
          scope,
          imageUrl: undefined,
          threadId,
        });
        queryClient.invalidateQueries({
          queryKey: threadsQueryOptions.queryKey,
        });
      },
      onError: (error, _variables, context) => {
        if (context?.prevData) {
          queryClient.setQueryData(
            threadsQueryOptions.queryKey,
            context.prevData
          );
        }
        toast.error("Failed to update reply", {
          description: error.message || null,
        });
      },
    })
  );

  function onSubmit(values: CreateMessageType) {
    if (editingThread) {
      updateThreadMutation.mutate({
        organizationId,
        messageId: editingThread.id,
        content: values.content,
        imageUrl: values.imageUrl ?? null,
      });
      return;
    }

    createThreadMutation.mutate({
      ...values,
      scope,
      threadId,
      imageUrl: values.imageUrl ?? undefined,
    });
  }

  const isSubmitting = editingThread
    ? updateThreadMutation.isPending
    : createThreadMutation.isPending;

  return (
    <form id="thread-form">
      <FieldGroup>
        {editingThread && (
          <div className="flex items-center justify-between rounded-md border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            <span>Editing reply</span>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => {
                onCancelEdit();
                form.reset({
                  organizationId,
                  content: "",
                  scope,
                  imageUrl: undefined,
                  threadId,
                });
              }}
            >
              Cancel edit
            </Button>
          </div>
        )}

        <Controller
          control={form.control}
          name="imageUrl"
          render={({ field: imageField }) => (
            <Controller
              control={form.control}
              name="content"
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <MessageComposer
                    key={editingThread ? `edit-${editingThread.id}` : "create"}
                    field={field}
                    members={users}
                    imageUrl={imageField.value}
                    onImageChange={(url) => imageField.onChange(url)}
                    onClearImage={() => imageField.onChange(null)}
                    onSubmit={form.handleSubmit(onSubmit)}
                    isSubmitting={isSubmitting}
                    submitLabel={editingThread ? "Update" : "Send"}
                    draftKey={
                      editingThread
                        ? undefined
                        : `draft:reply:${organizationId}:${threadId}`
                    }
                  />
                  {fieldState.invalid && (
                    <FieldError errors={[fieldState.error]} />
                  )}
                </Field>
              )}
            />
          )}
        />
      </FieldGroup>
    </form>
  );
}
