"use client";

import { useSuspenseQuery } from "@tanstack/react-query";
import { useParams } from "next/navigation";
import type { MembershipRole } from "@/generated/prisma/enums";
import { authClient } from "@/lib/auth-client";
import { orpc } from "@/lib/orpc";
import type { PermissionMap } from "@/lib/permissions";

export function useOrganizationRole(): MembershipRole {
  const { organizationId } = useParams<{ organizationId: string }>();
  const { data } = useSuspenseQuery(orpc.organization.list.queryOptions());

  return (
    data.organizations.find((item) => item.id === organizationId)?.role ??
    "member"
  );
}

export function useOrganizationPermission(permissions: PermissionMap): boolean {
  const role = useOrganizationRole();

  return authClient.organization.checkRolePermission({ role, permissions });
}
