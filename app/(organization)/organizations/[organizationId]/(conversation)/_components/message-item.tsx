"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  BellOff,
  BellPlus,
  BellRing,
  Bookmark,
  Edit2,
  MessagesSquare,
  MoreVertical,
  Trash2,
} from "lucide-react";
import Image from "next/image";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { RenderJSONtoHTML } from "@/components/editor/render-content";
import { ExpandableContent } from "@/components/general/expandable-content";
import { MemberRoleBadge } from "@/components/general/member-role-badge";
import { UserImage } from "@/components/general/user-avatar";
import { ImageZoom } from "@/components/kibo-ui/image-zoom";
import { ReactionBar } from "@/components/reaction/reaction-bar";
import { Badge } from "@/components/reui/badge";
import { useThread } from "@/components/thread-sidebar/thread-context";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useSidebarWithSide } from "@/components/ui/sidebar";
import { MembershipRole } from "@/generated/prisma/enums";
import { useOrganizationPermission } from "@/hooks/use-organization-role";
import { orpc } from "@/lib/orpc";
import { cn, formatRelativeTime } from "@/lib/utils";
import type { MessageListItemType } from "../../../schema";
import { DeleteMessageDialog } from "./delete-message-dialog";
import { EditMessageForm } from "./edit-message-form";
import {
  SubscribeMessageDialog,
  type SubscriptionDialogAction,
} from "./subscribe-message-dialog";

export function MessageItem({
  message,
  currentUserId,
  onlineUserIds,
  organizationId,
  highlighted = false,
}: {
  message: MessageListItemType;
  currentUserId: string;
  onlineUserIds: Set<string>;
  organizationId: string;
  highlighted?: boolean;
}) {
  const canCreateMessage = useOrganizationPermission({ message: ["create"] });
  const [isEditing, setIsEditing] = useState(false);
  const [saved, setSaved] = useState(message.savedByMe ?? false);
  const [subscribed, setSubscribed] = useState(message.subscribedByMe ?? false);
  const [subscriptionDialogAction, setSubscriptionDialogAction] =
    useState<SubscriptionDialogAction | null>(null);

  useEffect(() => {
    setSaved(message.savedByMe ?? false);
  }, [message.savedByMe]);

  useEffect(() => {
    setSubscribed(message.subscribedByMe ?? false);
  }, [message.subscribedByMe]);

  const queryClient = useQueryClient();

  const saveMutation = useMutation(
    orpc.message.save.mutationOptions({
      onMutate: () => setSaved(true),
      onError: () => {
        setSaved(false);
        toast.error("Failed to save message");
      },
      onSuccess: () => {
        toast.success("Message saved");
        queryClient.invalidateQueries({
          queryKey: orpc.organization.savedMessages.list.queryKey({
            input: { organizationId },
          }),
        });
      },
    })
  );
  const unsaveMutation = useMutation(
    orpc.message.unsave.mutationOptions({
      onMutate: () => setSaved(false),
      onError: () => {
        setSaved(true);
        toast.error("Failed to unsave message");
      },
      onSuccess: () => {
        toast.success("Message unsaved");
        queryClient.invalidateQueries({
          queryKey: orpc.organization.savedMessages.list.queryKey({
            input: { organizationId },
          }),
        });
      },
    })
  );

  const subscribeMutation = useMutation(
    orpc.message.subscribe.mutationOptions({
      onMutate: () => setSubscribed(true),
      onError: () => {
        setSubscribed(false);
        toast.error("Failed to subscribe to message");
      },
      onSuccess: () => {
        toast.success("Subscribed to message");
        setSubscriptionDialogAction(null);
        queryClient.invalidateQueries({
          queryKey: orpc.organization.subscribedMessages.list.queryKey({
            input: { organizationId },
          }),
        });
      },
    })
  );

  const unsubscribeMutation = useMutation(
    orpc.message.unsubscribe.mutationOptions({
      onMutate: () => setSubscribed(false),
      onError: () => {
        setSubscribed(true);
        toast.error("Failed to unsubscribe from message");
      },
      onSuccess: () => {
        toast.success("Unsubscribed from message");
        setSubscriptionDialogAction(null);
        queryClient.invalidateQueries({
          queryKey: orpc.organization.subscribedMessages.list.queryKey({
            input: { organizationId },
          }),
        });
      },
    })
  );

  const isSubscriptionPending =
    subscribeMutation.isPending || unsubscribeMutation.isPending;

  function handleConfirmSubscription() {
    if (!subscriptionDialogAction) return;

    if (subscriptionDialogAction === "subscribe") {
      subscribeMutation.mutate({
        organizationId,
        messageId: message.id,
      });
    } else {
      unsubscribeMutation.mutate({
        organizationId,
        messageId: message.id,
      });
    }
  }

  // Access thread context and right sidebar so the replies button can open the
  // thread panel in the same way the MessagesSquare action button does.
  const { setThreadId, threadId } = useThread();
  const { setOpen, isMobile, setOpenMobile, open } =
    useSidebarWithSide("right");

  function openThread() {
    setThreadId(message.id);
    if (isMobile) {
      setOpenMobile(true);
    } else {
      setOpen(true);
    }
  }

  const prefetchThread = useCallback(() => {
    const options = orpc.message.threads.list.queryOptions({
      input: { threadId: message.id },
    });
    queryClient
      .prefetchQuery({ ...options, staleTime: 60_000 })
      .catch(() => {});
  }, [queryClient, message.id]);

  return (
    <div
      className={cn(
        "flex relative group gap-3 items-start overflow-x-hidden hover:bg-muted/30 transition-colors duration-150 p-4 border-b border-border",
        highlighted && "bg-info/6 hover:bg-info/8",
        open && message.id === threadId && "bg-info/6 hover:bg-info/8",
        message.mentionedUserIds?.includes(currentUserId) &&
          "border-l-primary border-l-3",
        saved && "border-l-warning! border-l-3"
      )}
    >
      <UserImage
        image={message.user.image}
        name={message.user.name}
        isOnline={!!message.user.id && onlineUserIds.has(message.user.id)}
        showOnline={true}
      />
      <div className="flex w-full min-w-0 flex-col gap-2 *:leading-none">
        <div className="flex gap-2 items-center">
          <p className="font-medium line-clamp-1">{message.user.name}</p>
          {message.user.role === MembershipRole.owner && (
            <MemberRoleBadge role={message.user.role} />
          )}
          <p className="text-sm text-muted-foreground line-clamp-1">
            {formatRelativeTime(message.createdAt)}
          </p>
          {subscribed && (
            <Badge
              asChild
              variant="info-light"
              className="cursor-pointer transition-colors hover:bg-info/15"
            >
              <button
                type="button"
                aria-label="Unsubscribe from message"
                onClick={() => setSubscriptionDialogAction("unsubscribe")}
              >
                <BellRing />
                Subscribed
              </button>
            </Badge>
          )}
        </div>
        {isEditing ? (
          <EditMessageForm
            message={message}
            onCancel={() => setIsEditing(false)}
            onSave={() => setIsEditing(false)}
          />
        ) : (
          <>
            <ExpandableContent>
              <RenderJSONtoHTML
                content={JSON.parse(message.content)}
                className="text-sm wrap-break-word prose dark:prose-invert leading-relaxed max-w-none w-full marker:text-primary"
              />
            </ExpandableContent>

            {message.imageUrl && (
              <ImageZoom>
                <Image
                  src={message.imageUrl}
                  alt="uploaded image"
                  width={512}
                  height={512}
                  className="max-h-75 w-auto max-w-full rounded object-cover"
                />
              </ImageZoom>
            )}

            <div className="flex items-center gap-2">
              <ReactionBar
                messageId={message.id}
                reactions={message.reactions}
                canReact={canCreateMessage}
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="gap-1"
                disabled={saveMutation.isPending || unsaveMutation.isPending}
                onClick={() => {
                  if (saved) {
                    unsaveMutation.mutate({
                      organizationId,
                      messageId: message.id,
                    });
                  } else {
                    saveMutation.mutate({
                      organizationId,
                      messageId: message.id,
                    });
                  }
                }}
                aria-label={saved ? "Unsave message" : "Save message"}
              >
                <Bookmark className={cn("size-4", saved && "fill-current")} />
              </Button>
            </div>
            <div className="flex">
              <Button
                type="button"
                variant="ghost"
                onClick={openThread}
                className="flex items-center gap-1"
                onMouseEnter={prefetchThread}
                onFocus={prefetchThread}
              >
                <MessagesSquare className="size-4" />
                {message.repliesCount || 0}{" "}
                {message.repliesCount <= 1 ? "reply" : "replies"}
              </Button>
            </div>
          </>
        )}
      </div>

      <MessageActions
        messageId={message.id}
        onEdit={() => setIsEditing(true)}
        canEdit={message.user.id === currentUserId}
        subscribed={subscribed}
        isSubscriptionPending={isSubscriptionPending}
        onToggleSubscribe={() =>
          setSubscriptionDialogAction(subscribed ? "unsubscribe" : "subscribe")
        }
      />

      <SubscribeMessageDialog
        action={subscriptionDialogAction}
        isPending={isSubscriptionPending}
        onOpenChange={(open) => {
          if (!open && isSubscriptionPending) return;
          if (!open) setSubscriptionDialogAction(null);
        }}
        onConfirm={handleConfirmSubscription}
      />
    </div>
  );
}

function MessageActions({
  messageId,
  onEdit,
  canEdit,
  subscribed,
  isSubscriptionPending,
  onToggleSubscribe,
}: {
  messageId: string;
  onEdit: () => void;
  canEdit: boolean;
  subscribed: boolean;
  isSubscriptionPending: boolean;
  onToggleSubscribe: () => void;
}) {
  const { setThreadId } = useThread();
  const { setOpen, isMobile, setOpenMobile } = useSidebarWithSide("right");
  const [dropdownopen, setDropdownOpen] = useState(false);

  return (
    <DropdownMenu open={dropdownopen} onOpenChange={setDropdownOpen}>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon-sm">
          <MoreVertical />
          <span className="sr-only">Message actions</span>
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end">
        <DropdownMenuItem
          onSelect={(event) => {
            event.preventDefault();
            setThreadId(messageId);
            if (isMobile) {
              setOpenMobile(true);
            } else {
              setOpen(true);
            }
            setDropdownOpen(false);
          }}
        >
          <MessagesSquare />
          Open thread
        </DropdownMenuItem>

        <DropdownMenuItem
          disabled={isSubscriptionPending}
          onSelect={(event) => {
            event.preventDefault();
            onToggleSubscribe();
            setDropdownOpen(false);
          }}
        >
          {subscribed ? <BellOff /> : <BellPlus />}
          {subscribed ? "Unsubscribe" : "Subscribe"}
        </DropdownMenuItem>

        {canEdit && (
          <>
            <DropdownMenuItem
              onSelect={(event) => {
                event.preventDefault();
                onEdit();
                setDropdownOpen(false);
              }}
            >
              <Edit2 />
              Edit
            </DropdownMenuItem>

            <DeleteMessageDialog messageId={messageId}>
              <DropdownMenuItem
                onSelect={(event) => {
                  event.preventDefault();
                }}
                variant="destructive"
              >
                <Trash2 />
                Delete
              </DropdownMenuItem>
            </DeleteMessageDialog>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
