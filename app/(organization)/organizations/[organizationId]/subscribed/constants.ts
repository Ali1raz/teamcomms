export const SUBSCRIBED_MESSAGE_SORT_FIELDS = [
  "subscribedAt",
  "createdAt",
] as const;

export type SubscribedMessageSortField =
  (typeof SUBSCRIBED_MESSAGE_SORT_FIELDS)[number];
