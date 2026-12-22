import { serve } from "inngest/next";
import { inngest } from "@/lib/inngest/client";
import {
  sendMentionEmails,
  sendSubscriptionReplyEmails,
} from "@/lib/inngest/functions";

export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [sendMentionEmails, sendSubscriptionReplyEmails],
});
