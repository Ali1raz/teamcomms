"use client";

import { useInfiniteQuery, useSuspenseQuery } from "@tanstack/react-query";
import { Ban, ChevronDownIcon, ChevronsDownIcon, X } from "lucide-react";
import { useParams } from "next/navigation";
import { useQueryState } from "nuqs";
import { parseAsString } from "nuqs/server";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { EmptyState } from "@/components/general/empty-state";
import { Button } from "@/components/ui/button";
import { Marker, MarkerContent } from "@/components/ui/marker";
import { Skeleton } from "@/components/ui/skeleton";
import { usePresence } from "@/hooks/use-presence";
import type { ConversationScope } from "@/lib/conversation";
import { conversationKey, conversationRoomId } from "@/lib/conversation";
import { orpc } from "@/lib/orpc";
import { formatLocalDate } from "@/lib/utils";
import { MessageItem } from "./message-item";

export function MessageList({ scope }: { scope: ConversationScope }) {
  const [hasInitialScrolled, setHasInitialScrolled] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const [isAtBottom, setIsAtBottom] = useState(false);
  const [newMessages, setNewMessages] = useState<boolean>(false);
  const [scrollToBottomPending, setScrollToBottomPending] = useState(false);
  const [localDate, setLocalDate] = useState(() => new Date());
  const lastItemRef = useRef<string | undefined>(undefined);
  // Distance from the bottom captured before an older page loads. Applied after
  // the new page is committed so the viewport stays on the same message.
  const scrollAnchorRef = useRef<number | null>(null);
  const { organizationId } = useParams<{
    organizationId: string;
  }>();

  const roomId = conversationRoomId(scope);

  const [messageId, setMessageId] = useQueryState(
    "messageId",
    parseAsString.withDefault("")
  );
  const [, setThreadIdUrl] = useQueryState(
    "threadId",
    parseAsString.withDefault("")
  );

  const infiniteOptions = orpc.message.list.infiniteOptions({
    input: (pageParams: string | undefined) => ({
      scope,
      cursor: pageParams,
      limit: 30,
      ...(messageId ? { messageId } : {}),
    }),
    queryKey: messageId
      ? [...conversationKey(scope), "messageId", messageId]
      : conversationKey(scope),
    initialPageParam: undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    select: (data) => ({
      pages: [...data.pages]
        .map((i) => ({
          ...i,
          messages: [...i.messages].reverse(),
        }))
        .reverse(),
      pageParams: [...data.pageParams].reverse(),
    }),
  });

  const {
    data,
    fetchNextPage,
    hasNextPage,
    isFetching,
    isLoading,
    error,
    refetch,
  } = useInfiniteQuery({
    ...infiniteOptions,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  const { data: user } = useSuspenseQuery(orpc.user.get.queryOptions());

  const isNearBottom = useCallback(
    (el: HTMLDivElement) =>
      el.scrollHeight - el.scrollTop - el.clientHeight <= 80,
    []
  );

  const handleScroll = () => {
    const el = ref.current;

    if (!el) return;

    if (el.scrollTop <= 80 && hasNextPage && !isFetching) {
      scrollAnchorRef.current = el.scrollHeight - el.scrollTop;
      void fetchNextPage();
    }
    const atBottom = isNearBottom(el);
    setIsAtBottom(atBottom);
    // Clear the new-messages flag as soon as the user reaches the bottom,
    // so the button doesn't ghost-reappear on the next scroll tick.
    if (atBottom) setNewMessages(false);
  };

  const messages = useMemo(() => {
    return data?.pages.flatMap((page) => page.messages) ?? [];
  }, [data]);

  // Runs after React commits the newly fetched page, so scrollHeight already
  // includes the older messages and the scroll adjustment is not a no-op.
  // biome-ignore lint/correctness/useExhaustiveDependencies: pages.length is the commit signal for the newly fetched page.
  useLayoutEffect(() => {
    const anchor = scrollAnchorRef.current;
    const el = ref.current;
    if (anchor === null || !el) return;

    scrollAnchorRef.current = null;
    el.scrollTop = el.scrollHeight - anchor;
  }, [data?.pages.length]);

  useEffect(() => {
    if (error) scrollAnchorRef.current = null;
  }, [error]);

  useEffect(() => {
    // Refresh calendar labels at the viewer's next local midnight, including
    // across daylight-saving transitions.
    let timeoutId: number;

    const scheduleMidnightRefresh = () => {
      const now = new Date();
      const nextMidnight = new Date(now);
      nextMidnight.setHours(24, 0, 0, 0);

      timeoutId = window.setTimeout(() => {
        setLocalDate(new Date());
        scheduleMidnightRefresh();
      }, nextMidnight.getTime() - now.getTime());
    };

    scheduleMidnightRefresh();
    return () => window.clearTimeout(timeoutId);
  }, []);

  const messageGroups = useMemo(() => {
    const calendarKey = (date: Date) =>
      `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;

    const todayKey = calendarKey(localDate);
    const yesterday = new Date(localDate);
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayKey = calendarKey(yesterday);

    const groups: Array<{
      key: string;
      label: string;
      messages: typeof messages;
    }> = [];

    for (const message of messages) {
      const messageDate = new Date(message.createdAt);
      const key = calendarKey(messageDate);

      let label = formatLocalDate(message.createdAt);
      if (key === todayKey) {
        label = "Today";
      } else if (key === yesterdayKey) {
        label = "Yesterday";
      }

      const previousGroup = groups.at(-1);
      if (previousGroup?.key === key) {
        previousGroup.messages.push(message);
      } else {
        groups.push({ key, label, messages: [message] });
      }
    }

    return groups;
  }, [messages, localDate]);

  // A new conversation owns a fresh scroll state.
  // biome-ignore lint/correctness/useExhaustiveDependencies: roomId intentionally triggers a reset, it is not read in the effect.
  useEffect(() => {
    setHasInitialScrolled(false);
    setIsAtBottom(false);
    setNewMessages(false);
    lastItemRef.current = undefined;
  }, [roomId]);

  useEffect(() => {
    if (messages.length && !hasInitialScrolled) {
      const el = ref.current;
      if (el) {
        bottomRef.current?.scrollIntoView({ block: "end" });
        setHasInitialScrolled(true);
        setIsAtBottom(true);
      }
    }
  }, [messages.length, hasInitialScrolled]);

  // keep view pinned to bottom on late content load (images):
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const scrolltoBottomIfNeeded = () => {
      if (isAtBottom || !hasInitialScrolled) {
        requestAnimationFrame(() => {
          bottomRef.current?.scrollIntoView({ block: "end" });
        });
      }
    };

    const onImageLoad = (e: Event) => {
      if (e.target instanceof HTMLImageElement) {
        scrolltoBottomIfNeeded();
      }
    };

    el.addEventListener("load", onImageLoad, true);

    const resizeObserver = new ResizeObserver(() => {
      scrolltoBottomIfNeeded();
    });
    resizeObserver.observe(el);

    const mutationObserver = new MutationObserver(() => {
      scrolltoBottomIfNeeded();
    });
    mutationObserver.observe(el, {
      childList: true,
      subtree: true,
    });

    return () => {
      mutationObserver.disconnect();
      el.removeEventListener("load", onImageLoad, true);
      resizeObserver.disconnect();
    };
  }, [isAtBottom, hasInitialScrolled]);

  useEffect(() => {
    if (!messages.length) return;
    const lastId = messages[messages.length - 1].id;
    const prevItemId = lastItemRef.current;

    const el = ref.current;
    if (prevItemId && lastId !== prevItemId) {
      if (el && isNearBottom(el)) {
        requestAnimationFrame(() => {
          el.scrollTop = el.scrollHeight;
        });

        setNewMessages(false);
        setIsAtBottom(true);
      } else {
        setNewMessages(true);
      }
    }
    lastItemRef.current = lastId;
  }, [messages, isNearBottom]);

  const scrollToBottom = () => {
    const el = ref.current;

    if (el) {
      bottomRef.current?.scrollIntoView({ block: "end" });
      setNewMessages(false);
      setIsAtBottom(true);
    }
  };

  // When the message filter is cleared, the list refetches all messages. Scroll
  // to the bottom once the reloaded messages arrive so the latest messages are
  // visible (they appear at the bottom).
  useEffect(() => {
    if (scrollToBottomPending && messages.length) {
      setScrollToBottomPending(false);
      bottomRef.current?.scrollIntoView({ block: "end" });
      setIsAtBottom(true);
      setNewMessages(false);
    }
  }, [scrollToBottomPending, messages.length]);

  const { onlineusers } = usePresence({ room: organizationId });

  const onlineUserIds = useMemo(
    () => new Set(onlineusers.map((u) => u.id)),
    [onlineusers]
  );

  // A failed "load older" must not throw away the pages already on screen.
  if (error && !data) {
    return (
      <div className="flex h-full items-center justify-center p-4" role="alert">
        <EmptyState
          icon={Ban}
          title="Could not load messages"
          description={error.message}
          action={
            <Button type="button" variant="outline" onClick={() => refetch()}>
              Retry
            </Button>
          }
        />
      </div>
    );
  }

  if (messageId && (!messages || messages.length === 0) && !isFetching) {
    return (
      <div className="flex h-full items-center justify-center p-4">
        <EmptyState
          icon={Ban}
          iconClassName="size-8 sm:size-14"
          title="Message not found"
          description="The message you're looking for could not be found."
        />
      </div>
    );
  }

  if ((!messages || messages?.length === 0) && !isFetching) {
    return (
      <div className="flex h-full items-center justify-center p-4">
        <EmptyState
          icon={Ban}
          iconClassName="size-8 sm:size-14"
          title="No messages"
          description={"Start the conversation by sending a new message!"}
        />
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="flex flex-col gap-6 w-full h-full">
        {[...Array(3)].map((_, i) => (
          <div
            key={`skeleton-${i}`}
            className="flex px-4 items-start gap-2 w-full"
          >
            <Skeleton className="rounded-full size-10" />
            <div className="flex flex-col gap-2 w-full">
              <div className="flex mb-4 items-center gap-4">
                <Skeleton className="w-28 h-4" />
                <Skeleton className="w-34 h-4" />
              </div>
              <Skeleton className="w-5/6 h-4" />
              <Skeleton className="w-3/4 h-4" />
              <Skeleton className="w-4/5 h-4" />
              <Skeleton className="w-4/5 h-4" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="relative h-full">
      <div ref={ref} onScroll={handleScroll} className="h-full overflow-y-auto">
        {error && data && (
          <div className="flex justify-center p-3" role="alert">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => refetch()}
            >
              Couldn&apos;t load older messages. Retry
            </Button>
          </div>
        )}
        {messageGroups.map((group) => (
          <div key={group.key}>
            <Marker className="px-4 sticky top-0 z-10 flex justify-center my-3">
              <MarkerContent className="bg-accent/80 text-accent-foreground border-border rounded-full px-2">
                {group.label}
              </MarkerContent>
            </Marker>

            {group.messages.map((msg) => (
              <MessageItem
                key={msg.id}
                message={msg}
                currentUserId={user.id}
                onlineUserIds={onlineUserIds}
                organizationId={organizationId}
                highlighted={messageId === msg.id}
              />
            ))}
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      <div className="flex gap-2 absolute bottom-4 right-4 z-20">
        {messageId && (
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setMessageId("");
              setThreadIdUrl("");
              setScrollToBottomPending(true);
            }}
            aria-label="Clear message filter"
          >
            <X className="size-4" />
            Clear Message Filter
          </Button>
        )}
        {!isAtBottom && (
          <Button
            type="button"
            size="icon-sm"
            aria-label="Scroll to latest messages"
            onClick={scrollToBottom}
          >
            <ChevronDownIcon className="size-4" />
          </Button>
        )}

        {newMessages && !isAtBottom && (
          <Button type="button" size="sm" onClick={scrollToBottom}>
            <ChevronsDownIcon className="size-4" /> New messages
          </Button>
        )}
      </div>
    </div>
  );
}
