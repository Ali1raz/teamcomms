export const SORT_ORDERS = ["asc", "desc"] as const;

export const ORGANIZATIONS_PATH = "/organizations";
export const CURRENT_PATH_HEADER = "x-current-path";

export type SortOrder = (typeof SORT_ORDERS)[number];
export const SIDEBAR_MEMBER_PREVIEW_COUNT = 3;

export const DEFAULT_CHANNELS = ["general", "announcements"] as const;

export const DEFAULT_PAGE = 1;
export const DEFAULT_PER_PAGE = 10;
export const MAX_PER_PAGE = 100;
// A thread renders as one scroll area with no pagination UI, so cap the reply
// payload instead of loading a thousand-row thread in one request.
export const THREAD_REPLY_LIMIT = 50;

export const PER_PAGE_OPTIONS = [5, 10, 20, 50] as const;
