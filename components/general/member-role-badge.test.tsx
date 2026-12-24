import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { MembershipRole } from "@/generated/prisma/enums";
import { MemberRoleBadge } from "./member-role-badge";

for (const [role, color] of [
  [MembershipRole.owner, "text-destructive!"],
  [MembershipRole.admin, "text-primary-foreground!"],
  [MembershipRole.member, "text-secondary-foreground!"],
  [MembershipRole.guest, "text-secondary-foreground!"],
] as const) {
  test(`renders the ${role} label with its role-specific foreground`, () => {
    const markup = renderToStaticMarkup(<MemberRoleBadge role={role} />);
    const classes = /class="([^"]*)"/.exec(markup)?.[1]?.split(/\s+/) ?? [];

    assert.ok(markup.includes(`>${role}</span>`));
    assert.ok(classes.includes("capitalize"));
    assert.ok(classes.includes(color));
  });
}
