import z from "zod";
import { MembershipRole } from "@/generated/prisma/enums";
import { env } from "@/lib/env";
import { isManagerRole } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { signRealtimeToken } from "@/realtime/token";
import { standardsecurityMiddleware } from "../middlewares/arcjet/standard";
import { requireAuthMiddleware } from "../middlewares/auth";
import { base } from "../middlewares/bast";
import { requireMemberMiddleware } from "../middlewares/member";
import { requireOrganizationMiddleware } from "../middlewares/organization";

const realtimeTokenInputSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("organization"), id: z.string().min(1) }),
  z.object({ kind: z.literal("team"), id: z.string().min(1) }),
  z.object({ kind: z.literal("channel"), id: z.string().min(1) }),
  z.object({ kind: z.literal("thread"), id: z.string().min(1) }),
]);

export const createRealtimeToken = base
  .use(requireAuthMiddleware)
  .use(requireOrganizationMiddleware)
  .use(requireMemberMiddleware)
  .use(standardsecurityMiddleware)
  .route({
    method: "POST",
    path: "/realtime/token",
    summary: "Mint a short-lived realtime room token",
    tags: ["Realtime"],
  })
  .input(realtimeTokenInputSchema)
  .output(z.object({ token: z.string() }))
  .handler(async ({ context, input, errors }) => {
    const organizationId = context.organization.id;

    if (input.kind === "organization" && input.id !== organizationId) {
      throw errors.FORBIDDEN();
    }

    if (input.kind === "team") {
      const team = await prisma.team.findFirst({
        where: { id: input.id, organizationId },
        select: { id: true },
      });
      if (!team) throw errors.NOT_FOUND({ message: "Team not found" });

      if (!isManagerRole(context.member.role)) {
        const membership = await prisma.teamMember.findUnique({
          where: {
            teamId_userId: { teamId: input.id, userId: context.user.id },
          },
          select: { id: true },
        });
        if (!membership) {
          throw errors.FORBIDDEN({
            message: "You are not a member of this team",
          });
        }
      }
    }

    if (input.kind === "channel") {
      const channel = await prisma.channel.findFirst({
        where: { id: input.id, organizationId },
        select: { id: true },
      });
      if (!channel) throw errors.NOT_FOUND({ message: "Channel not found" });
    }

    if (input.kind === "thread") {
      const parent = await prisma.message.findFirst({
        where: {
          id: input.id,
          threadId: null,
          OR: [{ team: { organizationId } }, { channel: { organizationId } }],
        },
        select: { id: true, teamId: true },
      });
      if (!parent) throw errors.NOT_FOUND({ message: "Thread not found" });

      if (parent.teamId && !isManagerRole(context.member.role)) {
        const membership = await prisma.teamMember.findUnique({
          where: {
            teamId_userId: {
              teamId: parent.teamId,
              userId: context.user.id,
            },
          },
          select: { id: true },
        });
        if (!membership) {
          throw errors.FORBIDDEN({
            message: "You are not a member of this team",
          });
        }
      }
    }

    const token = await signRealtimeToken(
      {
        sub: context.user.id,
        room: input.id,
        org: organizationId,
        role: z.enum(MembershipRole).parse(context.member.role),
      },
      env.INTERNAL_SECRET
    );

    return { token };
  });
