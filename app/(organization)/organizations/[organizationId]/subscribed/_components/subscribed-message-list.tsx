"use client";

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { BellOff, BellRing, Loader2, RefreshCcw } from "lucide-react";
import { Route } from "next";
import Link from "next/link";
import { useTransition } from "react";
import { toast } from "sonner";
import { RenderJSONtoHTML } from "@/components/editor/render-content";
import { UserImage } from "@/components/general/user-avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { orpc } from "@/lib/orpc";
import { formatRelativeTime } from "@/lib/utils";
import type { SubscribedMessageItemType } from "../../../schema";
import {
  toSubscribedMessageQueryInput,
  useSubscribedMessageFilters,
} from "../search-params";
import { SubscribedMessageFilters } from "./subscribed-message-filters";

export function SubscribedMessageList({
  organizationId,
}: {
  organizationId: string;
}) {
  const queryClient = useQueryClient();
  const [, startTransition] = useTransition();
  const [filters, setFilters] = useSubscribedMessageFilters({
    startTransition,
  });

  const { data, isFetching, isError, error, refetch } = useQuery({
    ...orpc.organization.subscribedMessages.list.queryOptions({
      input: toSubscribedMessageQueryInput(organizationId, filters),
    }),
    placeholderData: keepPreviousData,
  });

  const unsubscribeMutation = useMutation(
    orpc.message.unsubscribe.mutationOptions({
      onMutate: async (variables) => {
        const queryKey = orpc.organization.subscribedMessages.list.queryKey({
          input: toSubscribedMessageQueryInput(organizationId, filters),
        });
        await queryClient.cancelQueries({ queryKey });
        const previous = queryClient.getQueryData(queryKey);
        queryClient.setQueryData(queryKey, (old: typeof data) =>
          old
            ? {
                ...old,
                messages: old.messages.filter(
                  (message: SubscribedMessageItemType) =>
                    message.message.id !== variables.messageId
                ),
                total: Math.max((old.total ?? 1) - 1, 0),
              }
            : old
        );
        return { previous, queryKey };
      },
      onError: (_err, _vars, context) => {
        if (context?.previous) {
          queryClient.setQueryData(context.queryKey, context.previous);
        }
        toast.error("Failed to unsubscribe from message");
      },
      onSettled: () => {
        queryClient.invalidateQueries({
          queryKey: orpc.organization.subscribedMessages.list.queryKey({
            input: { organizationId },
          }),
        });
      },
      onSuccess: () => {
        toast.success("Unsubscribed from message");
      },
    })
  );

  const messages = data?.messages ?? [];
  const pageCount = data?.pageCount ?? 1;
  const page = data?.page ?? 1;
  const isFiltered = Boolean(filters.search);

  return (
    <div className="flex w-full flex-col gap-4">
      <SubscribedMessageFilters />

      {isError ? (
        <div className="flex flex-col items-center gap-3 py-6" role="alert">
          <p className="text-sm text-muted-foreground">
            {error?.message ?? "Failed to load subscribed messages"}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => refetch()}
          >
            <RefreshCcw className="size-4" aria-hidden="true" /> Retry
          </Button>
        </div>
      ) : isFetching && messages.length === 0 ? (
        <div
          className="flex flex-col gap-3"
          role="status"
          aria-live="polite"
          aria-label="Loading subscribed messages"
        >
          {Array.from({ length: 3 }).map((_, index) => (
            <Skeleton key={index} className="h-24 w-full" />
          ))}
        </div>
      ) : messages.length === 0 ? (
        <div className="flex flex-col items-center gap-3 py-6 text-center">
          <BellRing
            className="size-8 text-muted-foreground"
            aria-hidden="true"
          />
          <p className="text-sm text-muted-foreground">
            {isFiltered
              ? "No subscribed messages match your search."
              : "No subscribed messages yet."}
          </p>
          {isFiltered ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setFilters({ search: null, page: 1 })}
            >
              Clear search
            </Button>
          ) : (
            <Button variant="outline" size="sm" asChild>
              <Link href={`/organizations/${organizationId}` as Route}>
                Browse conversations
              </Link>
            </Button>
          )}
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {messages.map((item) => {
            const conversation = item.message.conversation;
            const href = `/organizations/${organizationId}/${conversation.kind === "team" ? "team" : "channel"}/${conversation.id}?messageId=${item.message.id}`;
            const isUnsubscribing =
              unsubscribeMutation.isPending &&
              unsubscribeMutation.variables?.messageId === item.message.id;

            return (
              <li key={item.id}>
                <Card className="relative">
                  <CardContent className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <UserImage
                          image={item.message.user.image}
                          name={item.message.user.name}
                          className="size-8"
                        />
                        <div className="flex min-w-0 flex-col">
                          <span className="truncate text-sm font-medium">
                            {item.message.user.name}
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {formatRelativeTime(item.message.createdAt)}
                          </span>
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="relative z-10 shrink-0"
                        onClick={() =>
                          unsubscribeMutation.mutate({
                            organizationId,
                            messageId: item.message.id,
                          })
                        }
                        disabled={isUnsubscribing}
                        aria-label="Unsubscribe from message"
                      >
                        {isUnsubscribing ? (
                          <Loader2
                            className="size-4 animate-spin"
                            aria-hidden="true"
                          />
                        ) : (
                          <BellOff className="size-4" aria-hidden="true" />
                        )}
                      </Button>
                    </div>
                    <div className="text-sm">
                      <RenderJSONtoHTML
                        content={JSON.parse(item.message.content)}
                        className="text-sm wrap-break-word prose dark:prose-invert leading-relaxed max-w-none w-full marker:text-primary"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <Link
                        href={href as Route}
                        className="truncate hover:underline after:absolute after:inset-0 after:content-['']"
                      >
                        {conversation.kind === "team" ? "Team" : "Channel"}:{" "}
                        {conversation.name}
                      </Link>
                      <span className="shrink-0">
                        Subscribed {formatRelativeTime(item.subscribedAt)}
                      </span>
                    </div>
                  </CardContent>
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      {!isError && pageCount > 1 && (
        <div className="flex items-center justify-between">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page <= 1 || isFetching}
            onClick={() => setFilters({ page: page - 1 })}
          >
            Previous
          </Button>
          <span className="text-sm text-muted-foreground">
            Page {page} of {pageCount}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page >= pageCount || isFetching}
            onClick={() => setFilters({ page: page + 1 })}
          >
            Next
          </Button>
        </div>
      )}
    </div>
  );
}
