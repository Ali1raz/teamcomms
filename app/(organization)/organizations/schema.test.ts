import assert from "node:assert/strict";
import { test } from "node:test";
import { MembershipRole } from "@/generated/prisma/enums";
import { messageListItemSchema, savedMessageItemSchema } from "./schema";

const author = {
  id: "author-1",
  name: "Sam Rivera",
  email: "sam@example.com",
  image: null,
};

const createdAt = new Date("2026-01-01T12:00:00Z");
const message = {
  id: "message-1",
  content: "Hello",
  createdAt,
  imageUrl: null,
  repliesCount: 0,
  reactions: [],
};

const savedMessage = {
  id: "saved-1",
  savedAt: createdAt,
};
const conversation = { kind: "channel", id: "channel-1", name: "General" };

for (const role of [...Object.values(MembershipRole), null]) {
  test(`conversation and saved message responses retain the author role ${role}`, () => {
    const item = { ...message, user: { ...author, role } };
    const saved = { ...savedMessage, message: { ...item, conversation } };

    assert.equal(messageListItemSchema.parse(item).user.role, role);
    assert.equal(savedMessageItemSchema.parse(saved).message.user.role, role);
  });
}

for (const [label, user] of [
  ["missing", author],
  ["unrecognized", { ...author, role: "superuser" }],
] as const) {
  test(`message responses reject a ${label} author role`, () => {
    const item = { ...message, user };
    const saved = { ...savedMessage, message: { ...item, conversation } };

    assert.equal(messageListItemSchema.safeParse(item).success, false);
    assert.equal(savedMessageItemSchema.safeParse(saved).success, false);
  });
}
