import { headers } from "next/headers";
import z from "zod";
import { type Prisma } from "@/generated/prisma/client";
import { MembershipRole } from "@/generated/prisma/enums";
import {
  DEFAULT_PAGE,
  DEFAULT_PER_PAGE,
  MAX_PER_PAGE,
  SORT_ORDERS,
} from "@/lib/app/constants";
import { auth, type User } from "@/lib/auth";
import { errorMessage } from "@/lib/error-message";
import { clampPage } from "@/lib/pagination";
import { isManagerRole } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { updateTeamSchema } from "@/lib/schema";
import { createSlug } from "@/lib/utils";
import {
  MEMBER_SORT_FIELDS,
  TEAM_SORT_FIELDS,
} from "../(organization)/organizations/[organizationId]/constants";
import { createTeamSchema } from "../(organization)/organizations/schema";
import { heavyWritesecurityMiddleware } from "../middlewares/arcjet/heavy-write-middleware";
import { readsecurityMiddleware } from "../middlewares/arcjet/read";
import { standardsecurityMiddleware } from "../middlewares/arcjet/standard";
import { requireAuthMiddleware } from "../middlewares/auth";
import { base } from "../middlewares/bast";
import { requireManagerMiddleware } from "../middlewares/manager";
import { requireMemberMiddleware } from "../middlewares/member";
import {
  requireActiveOrganizationMiddleware,
  requireOrganizationMiddleware,
} from "../middlewares/organization";
import { requireTeamAccessMiddleware } from "../middlewares/team";
import { toMemberOrderBy } from "./organization";

export const createTeam = base
  .use(requireAuthMiddleware)
  .use(requireOrganizationMiddleware)
  .use(requireMemberMiddleware)
  .use(standardsecurityMiddleware)
  .use(heavyWritesecurityMiddleware)
  .route({
    method: "POST",
    path: "/team",
    summary: "create new team",
    tags: ["team"],
  })
  .input(createTeamSchema)
  .use(requireActiveOrganizationMiddleware, (input) => input.organizationId)
  .use(requireManagerMiddleware)
  .output(
    z.object({
      id: z.string(),
      name: z.string(),
      slug: z.string(),
      organizationId: z.string(),
      createdAt: z.date(),
      updatedAt: z.date().nullable().optional(),
    })
  )
  .handler(async ({ context, input, errors }) => {
    const slug = createSlug(input.name);
    let data: Awaited<ReturnType<typeof auth.api.createTeam>>;
    try {
      data = await auth.api.createTeam({
        body: {
          name: input.name,
          slug,
          organizationId: context.organization.id,
        },
        headers: await headers(),
      });
    } catch (error: unknown) {
      throw errors.BAD_REQUEST({
        message: errorMessage(error, "Failed to create team"),
      });
    }

    return { ...data, updatedAt: data.updatedAt ?? null };
  });

export const updateTeam = base
  .use(requireAuthMiddleware)
  .use(requireOrganizationMiddleware)
  .use(requireMemberMiddleware)
  .use(standardsecurityMiddleware)
  .use(heavyWritesecurityMiddleware)
  .route({
    method: "PUT",
    path: "/team/:teamId",
    summary: "update team",
    tags: ["team"],
  })
  .input(updateTeamSchema)
  .use(requireActiveOrganizationMiddleware, (input) => input.organizationId)
  .use(requireManagerMiddleware)
  .output(
    z.object({
      name: z.string(),
      organizationId: z.string(),
    })
  )
  .handler(async ({ context, input, errors }) => {
    const slug = createSlug(input.name);
    let data: Awaited<ReturnType<typeof auth.api.updateTeam>>;
    try {
      data = await auth.api.updateTeam({
        body: {
          teamId: input.teamId,
          data: {
            name: input.name,
            slug,
            organizationId: context.organization.id,
          },
        },
        headers: await headers(),
      });
    } catch (error: unknown) {
      throw errors.BAD_REQUEST({
        message: errorMessage(error, "Failed to update team"),
      });
    }

    if (!data) {
      throw errors.NOT_FOUND({ message: "Team not found" });
    }

    return { name: data.name, organizationId: data.organizationId };
  });

export const listTeams = base
  .use(requireAuthMiddleware)
  .use(requireOrganizationMiddleware)
  .use(requireMemberMiddleware)
  .route({
    method: "GET",
    path: "/team",
    summary: "List all teams",
    tags: ["team"],
  })
  .input(
    z.object({
      organizationId: z.string(),
      page: z.number().int().min(1).optional(),
      perPage: z.number().int().min(1).max(MAX_PER_PAGE).optional(),
      search: z.string().optional(),
      sortBy: z.enum([...TEAM_SORT_FIELDS]).optional(),
      sortOrder: z.enum([...SORT_ORDERS]).optional(),
    })
  )
  .use(requireActiveOrganizationMiddleware, (input) => input.organizationId)
  .output(
    z.object({
      teams: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          slug: z.string(),
          createdAt: z.date(),
          updatedAt: z.date().nullable().optional(),
          totalMembers: z.number(),
          members: z.array(
            z.object({
              id: z.string(),
              name: z.string(),
              image: z.string().nullable(),
            })
          ),
        })
      ),
      total: z.number(),
      page: z.number(),
      perPage: z.number(),
      pageCount: z.number(),
    })
  )
  .handler(async ({ context, input, errors }) => {
    const search = input.search?.trim();
    const where: Prisma.TeamWhereInput = {
      organizationId: context.organization.id,
      ...(isManagerRole(context.member.role)
        ? {}
        : {
            teammembers: {
              some: {
                userId: context.user.id,
              },
            },
          }),
      ...(search ? { name: { contains: search, mode: "insensitive" } } : {}),
    };
    const sortOrder = input.sortOrder ?? "desc";
    const orderBy: Prisma.TeamOrderByWithRelationInput =
      (input.sortBy ?? "createdAt") === "name"
        ? { name: sortOrder }
        : { createdAt: sortOrder };
    const select = {
      id: true,
      name: true,
      slug: true,
      createdAt: true,
      updatedAt: true,
      _count: {
        select: { teammembers: true },
      },
      teammembers: {
        take: 3,
        orderBy: { createdAt: "asc" },
        select: {
          user: {
            select: {
              id: true,
              name: true,
              image: true,
            },
          },
        },
      },
    } as const;

    try {
      const paginate = input.page !== undefined || input.perPage !== undefined;
      const perPage = paginate
        ? (input.perPage ?? DEFAULT_PER_PAGE)
        : undefined;
      const total = paginate ? await prisma.team.count({ where }) : undefined;
      const pageCount =
        total !== undefined && perPage !== undefined
          ? Math.max(Math.ceil(total / perPage), 1)
          : 1;
      const page =
        perPage !== undefined
          ? clampPage(input.page ?? DEFAULT_PAGE, pageCount)
          : DEFAULT_PAGE;
      const rows = await prisma.team.findMany({
        where,
        orderBy,
        select,
        ...(perPage !== undefined
          ? { skip: (page - 1) * perPage, take: perPage }
          : {}),
      });

      return {
        teams: rows.map((team) => ({
          id: team.id,
          name: team.name,
          slug: team.slug,
          createdAt: team.createdAt,
          updatedAt: team.updatedAt,
          totalMembers: team._count.teammembers ?? 0,
          members: team.teammembers.map((teamMember) => ({
            id: teamMember.user.id,
            name: teamMember.user.name,
            image: teamMember.user.image ?? null,
          })),
        })),
        total: total ?? rows.length,
        page,
        perPage: perPage ?? rows.length,
        pageCount,
      };
    } catch (error: unknown) {
      throw errors.BAD_REQUEST({
        message: errorMessage(error, "Failed to list teams"),
      });
    }
  });

export const getTeam = base
  .use(requireAuthMiddleware)
  .use(requireOrganizationMiddleware)
  .use(requireMemberMiddleware)
  .use(readsecurityMiddleware)
  .use(standardsecurityMiddleware)
  .route({
    method: "GET",
    path: "/team/:teamId",
    summary: "Get a team",
    tags: ["team"],
  })
  .input(
    z.object({
      teamId: z.string(),
    })
  )
  .output(
    z.object({
      team: z.string(),
      currentUser: z.custom<User>(),
      isMember: z.boolean(),
      canManage: z.boolean(),
    })
  )
  .handler(async ({ input, context, errors }) => {
    const team = await prisma.team.findFirst({
      where: { id: input.teamId, organizationId: context.organization.id },
      select: {
        name: true,
        teammembers: {
          where: { userId: context.user.id },
          select: { id: true },
        },
      },
    });

    if (!team) {
      throw errors.NOT_FOUND({ message: "Team not found" });
    }
    return {
      team: team.name,
      currentUser: context.user,
      isMember: team.teammembers.length > 0,
      canManage: isManagerRole(context.member.role),
    };
  });

export const deleteTeam = base
  .use(requireAuthMiddleware)
  .use(requireOrganizationMiddleware)
  .use(requireMemberMiddleware)
  .use(standardsecurityMiddleware)
  .route({
    method: "DELETE",
    path: "/team/:teamId",
    summary: "Delete a team",
    tags: ["team"],
  })
  .input(
    z.object({
      organizationId: z.string().min(1),
      teamId: z.string(),
    })
  )
  .use(requireActiveOrganizationMiddleware, (input) => input.organizationId)
  .use(requireManagerMiddleware)
  .output(
    z.object({
      organizationId: z.string(),
    })
  )
  .handler(async ({ input, context, errors }) => {
    try {
      await auth.api.removeTeam({
        body: {
          teamId: input.teamId,
          organizationId: context.organization.id,
        },
        headers: await headers(),
      });
    } catch (error: unknown) {
      throw errors.BAD_REQUEST({
        message: errorMessage(error, "Failed to delete team"),
      });
    }

    return {
      organizationId: context.organization.id,
    };
  });

export const addMembersToTeam = base
  .use(requireAuthMiddleware)
  .use(requireOrganizationMiddleware)
  .use(requireMemberMiddleware)
  .use(standardsecurityMiddleware)
  .route({
    method: "POST",
    path: "/team/:teamId/add-members",
    summary: "Add members to a team",
    tags: ["team"],
  })
  .input(
    z.object({
      organizationId: z.string().min(1),
      teamId: z.string(),
      memberIds: z.array(z.string()),
    })
  )
  .use(requireActiveOrganizationMiddleware, (input) => input.organizationId)
  .use(requireManagerMiddleware)
  .output(z.void())
  .handler(async ({ input, errors }) => {
    try {
      await Promise.all(
        input.memberIds.map(async (userId) => {
          return auth.api.addTeamMember({
            body: { teamId: input.teamId, userId },
            headers: await headers(),
          });
        })
      );
    } catch (error: unknown) {
      throw errors.BAD_REQUEST({
        message: errorMessage(error, "Failed to add members to team"),
      });
    }
  });

export const removeMemberFromTeam = base
  .use(requireAuthMiddleware)
  .use(requireOrganizationMiddleware)
  .use(requireMemberMiddleware)
  .use(standardsecurityMiddleware)
  .route({
    method: "POST",
    path: "/team/:teamId/remove-member",
    summary: "Remove member from a team",
    tags: ["team"],
  })
  .input(
    z.object({
      organizationId: z.string().min(1),
      teamId: z.string(),
      memberId: z.string(),
    })
  )
  .use(requireActiveOrganizationMiddleware, (input) => input.organizationId)
  .use(requireManagerMiddleware)
  .output(z.void())
  .handler(async ({ input, errors }) => {
    try {
      await auth.api.removeTeamMember({
        body: { teamId: input.teamId, userId: input.memberId },
        headers: await headers(),
      });
    } catch (error: unknown) {
      throw errors.BAD_REQUEST({
        message: errorMessage(error, "Failed to remove member from team"),
      });
    }
  });

export const listTeamMembers = base
  .use(requireAuthMiddleware)
  .use(requireOrganizationMiddleware)
  .use(requireMemberMiddleware)
  .use(standardsecurityMiddleware)
  .route({
    method: "GET",
    path: "/team/:teamId/members",
    summary: "List members of a team",
    tags: ["team"],
  })
  .input(
    z.object({
      teamId: z.string(),
      page: z.number().int().min(1).optional(),
      perPage: z.number().int().min(1).max(MAX_PER_PAGE).optional(),
      search: z.string().optional(),
      role: z.enum([...Object.values(MembershipRole)]).optional(),
      sortBy: z.enum([...MEMBER_SORT_FIELDS]).optional(),
      sortOrder: z.enum([...SORT_ORDERS]).optional(),
    })
  )
  .use(requireTeamAccessMiddleware, (input) => input.teamId)
  .output(
    z.object({
      members: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          email: z.string(),
          image: z.string().nullable(),
          role: z.enum([...Object.values(MembershipRole)]),
        })
      ),
      total: z.number(),
      page: z.number(),
      perPage: z.number(),
      pageCount: z.number(),
      canManage: z.boolean(),
    })
  )
  .handler(async ({ context, input, errors }) => {
    const team = await prisma.team.findFirst({
      where: { id: input.teamId, organizationId: context.organization.id },
      select: { id: true },
    });

    if (!team) {
      throw errors.NOT_FOUND({ message: "Team not found" });
    }

    const search = input.search?.trim();
    const sortBy = input.sortBy ?? "name";
    const sortOrder = input.sortOrder ?? "desc";

    const paginate = input.page !== undefined || input.perPage !== undefined;
    const perPage = paginate ? (input.perPage ?? DEFAULT_PER_PAGE) : undefined;

    // Start from the organization membership so sorting and pagination can run
    // in the database instead of loading every team member into memory.
    const where: Prisma.MemberWhereInput = {
      organizationId: context.organization.id,
      ...(input.role ? { role: input.role } : {}),
      user: {
        teammembers: { some: { teamId: input.teamId } },
        ...(search
          ? {
              OR: [
                { name: { contains: search, mode: "insensitive" } },
                { email: { contains: search, mode: "insensitive" } },
              ],
            }
          : {}),
      },
    };

    const orderBy = toMemberOrderBy(sortBy, sortOrder);
    const select = {
      role: true,
      user: {
        select: { id: true, name: true, email: true, image: true },
      },
    } as const;

    const toMembers = (
      rows: {
        role: MembershipRole;
        user: {
          id: string;
          name: string;
          email: string;
          image: string | null;
        };
      }[]
    ) =>
      rows.map((member) => ({
        id: member.user.id,
        name: member.user.name,
        email: member.user.email,
        image: member.user.image ?? null,
        role: member.role,
      }));

    try {
      if (!paginate || perPage === undefined) {
        const rows = await prisma.member.findMany({ where, orderBy, select });

        return {
          members: toMembers(rows),
          total: rows.length,
          page: DEFAULT_PAGE,
          perPage: rows.length || 1,
          pageCount: 1,
          canManage: isManagerRole(context.member.role),
        };
      }

      const total = await prisma.member.count({ where });
      const pageCount = Math.max(Math.ceil(total / perPage), 1);
      const page = clampPage(input.page ?? DEFAULT_PAGE, pageCount);

      const rows = await prisma.member.findMany({
        where,
        orderBy,
        skip: (page - 1) * perPage,
        take: perPage,
        select,
      });

      return {
        members: toMembers(rows),
        total,
        page,
        perPage,
        pageCount,
        canManage: isManagerRole(context.member.role),
      };
    } catch (error) {
      throw errors.BAD_REQUEST({
        message: errorMessage(error, "Failed to list team members"),
      });
    }
  });
