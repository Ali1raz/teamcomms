import { createAccessControl } from "better-auth/plugins/access";
import {
  adminAc,
  defaultRoles,
  defaultStatements,
} from "better-auth/plugins/organization/access";
import type { MembershipRole } from "@/generated/prisma/enums";

export const statement = {
  ...defaultStatements,
} as const;

export const ac = createAccessControl(statement);

export const roles = {
  member: ac.newRole({
    ...defaultRoles.member.statements,
  }),
  admin: ac.newRole({
    ...adminAc.statements,
  }),
  owner: ac.newRole({
    ...defaultRoles.owner.statements,
  }),
} satisfies Record<MembershipRole, ReturnType<typeof ac.newRole>>;

export const MANAGER_ROLES = ["owner", "admin"] as const;

export function isManagerRole(role: string | null | undefined): boolean {
  return (
    role !== null &&
    role !== undefined &&
    (MANAGER_ROLES as readonly string[]).includes(role)
  );
}

export type Statements = typeof statement;

export type PermissionMap = {
  [K in keyof Statements]?: Statements[K][number][];
};
