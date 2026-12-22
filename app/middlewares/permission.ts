import { requirePermission } from "@/app/data/permissions/require-permission";
import { base } from "./bast";

export const requireMessageCreatePermissionMiddleware = base.middleware(
  async ({ next, errors }) => {
    const canCreateMessage = await requirePermission({ message: ["create"] });

    if (!canCreateMessage) {
      throw errors.FORBIDDEN({
        message: "Guests have read-only access to messages",
      });
    }

    return next();
  }
);
