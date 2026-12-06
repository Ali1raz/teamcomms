import "server-only";

import { request } from "@arcjet/next";
import { createRouterClient } from "@orpc/server";
import { headers } from "next/headers";
import { router } from "@/app/router";

globalThis.$client = createRouterClient(router, {
  context: async () => ({
    headers: await headers(),
    request: await request(),
  }),
});
