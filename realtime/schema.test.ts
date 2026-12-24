import assert from "node:assert/strict";
import { test } from "node:test";
import { MembershipRole } from "@/generated/prisma/enums";
import {
  RealtimeConversationEventSchema,
  RealtimeReplyEventSchema,
} from "./schema";

const author = {
  id: "author-1",
  name: "Sam Rivera",
  email: "sam@example.com",
  image: null,
};
const timestamp = "2026-01-01T12:00:00Z";
const message = {
  id: "message-1",
  content: "Hello",
  createdAt: timestamp,
  updatedAt: timestamp,
  teamId: null,
  channelId: "channel-1",
  threadId: null,
};
const reply = {
  id: "reply-1",
  content: "Hello back",
  createdAt: timestamp,
  imageUrl: null,
};
const invalidAuthors = [
  ["missing", author],
  ["unrecognized", { ...author, role: "superuser" }],
] as const;

for (const type of ["message:created", "message:updated"] as const) {
  for (const role of [...Object.values(MembershipRole), null]) {
    test(`${type} preserves the author role ${role}`, () => {
      const event = RealtimeConversationEventSchema.parse({
        type,
        payload: { message: { ...message, user: { ...author, role } } },
      });

      assert.ok("message" in event.payload);
      assert.equal(event.payload.message.user.role, role);
    });
  }

  for (const [label, user] of invalidAuthors) {
    test(`${type} rejects a ${label} author role`, () => {
      const event = RealtimeConversationEventSchema.safeParse({
        type,
        payload: { message: { ...message, user } },
      });

      assert.equal(event.success, false);
    });
  }
}

for (const type of ["reply:created", "reply:updated"] as const) {
  for (const role of [...Object.values(MembershipRole), null]) {
    test(`${type} preserves the author role ${role}`, () => {
      const event = RealtimeReplyEventSchema.parse({
        type,
        payload: { reply: { ...reply, user: { ...author, role } } },
      });

      assert.ok("reply" in event.payload);
      assert.equal(event.payload.reply.user.role, role);
    });
  }

  for (const [label, user] of invalidAuthors) {
    test(`${type} rejects a ${label} author role`, () => {
      const event = RealtimeReplyEventSchema.safeParse({
        type,
        payload: { reply: { ...reply, user } },
      });

      assert.equal(event.success, false);
    });
  }
}
