import type { Prisma } from "@/generated/prisma/client";

export function messageAuthorSelect(organizationId: string) {
  return {
    id: true,
    name: true,
    email: true,
    image: true,
    members: {
      where: { organizationId },
      select: { role: true },
      take: 1,
    },
  } satisfies Prisma.UserSelect;
}

export type MessageAuthorRow = Prisma.UserGetPayload<{
  select: ReturnType<typeof messageAuthorSelect>;
}>;

export function toMessageAuthor({ members, ...author }: MessageAuthorRow) {
  return {
    ...author,
    role: members[0]?.role ?? null,
  };
}
