import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import type { PermissionMap } from "@/lib/permissions";

export async function requirePermission(
  permissions: PermissionMap
): Promise<boolean> {
  const can = await auth.api.hasPermission({
    body: { permissions },
    headers: await headers(),
  });
  if (can.error) {
    return false;
  }
  return can.success;
}
