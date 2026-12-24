import assert from "node:assert/strict";
import { test } from "node:test";
import { MembershipRole } from "@/generated/prisma/enums";
import { messageAuthorSelect, toMessageAuthor } from "./message-author";

const author = {
  id: "author-1",
  name: "Sam Rivera",
  email: "sam@example.com",
  image: "https://example.com/sam.png",
};

test("selects the role from the organization the message belongs to", () => {
  const first = messageAuthorSelect("org-1");
  const second = messageAuthorSelect("org-2");

  assert.deepEqual(first.members.where, { organizationId: "org-1" });
  assert.deepEqual(second.members.where, { organizationId: "org-2" });
  assert.deepEqual(first.members.select, { role: true });
  assert.equal(first.members.take, 1);
});

for (const role of Object.values(MembershipRole)) {
  test(`exposes an author's ${role} role without exposing membership records`, () => {
    const result = toMessageAuthor({ ...author, members: [{ role }] });

    assert.deepEqual(result, { ...author, role });
  });
}

test("keeps an author visible after they leave the organization", () => {
  const formerMember = { ...author, image: null };

  assert.deepEqual(toMessageAuthor({ ...formerMember, members: [] }), {
    ...formerMember,
    role: null,
  });
});
