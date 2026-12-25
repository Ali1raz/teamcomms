import { type Options, useQueryStates } from "nuqs";
import {
  createLoader,
  type inferParserType,
  parseAsString,
  parseAsStringEnum,
} from "nuqs/server";
import { SORT_ORDERS } from "@/lib/app/constants";
import { normalizePage } from "@/lib/pagination";
import { paginationParsers } from "@/lib/search-params/pagination";
import { SUBSCRIBED_MESSAGE_SORT_FIELDS } from "./constants";

export const subscribedMessageParsers = {
  ...paginationParsers,
  search: parseAsString.withDefault(""),
  sortBy: parseAsStringEnum([...SUBSCRIBED_MESSAGE_SORT_FIELDS]).withDefault(
    "subscribedAt"
  ),
  sortOrder: parseAsStringEnum([...SORT_ORDERS]).withDefault("desc"),
};

export type SubscribedMessageSearchParams = inferParserType<
  typeof subscribedMessageParsers
>;

export const loadSubscribedMessageSearchParams = createLoader(
  subscribedMessageParsers
);

export function useSubscribedMessageFilters(options: Options = {}) {
  return useQueryStates(subscribedMessageParsers, {
    shallow: false,
    ...options,
  });
}

export function toSubscribedMessageQueryInput(
  organizationId: string,
  params: SubscribedMessageSearchParams
) {
  return {
    organizationId,
    page: normalizePage(params.page),
    perPage: params.perPage,
    search: params.search || undefined,
    sortBy: params.sortBy,
    sortOrder: params.sortOrder,
  };
}

export function hasActiveSubscribedMessageFilters(
  params: SubscribedMessageSearchParams
) {
  return Boolean(params.search);
}
