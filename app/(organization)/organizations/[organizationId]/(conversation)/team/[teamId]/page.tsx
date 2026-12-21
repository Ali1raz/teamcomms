import { Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/general/empty-state";
import { Button } from "@/components/ui/button";
import { client, orpc } from "@/lib/orpc";
import { getQueryClient, HydrateClient } from "@/lib/query/hydration";
import { requireOrganizationAccess } from "../../../access";
import { ConversationShell } from "../../_components/conversation-shell";

export async function generateMetadata(
  props: PageProps<"/organizations/[organizationId]/team/[teamId]">
): Promise<Metadata> {
  const { params } = props;
  const { teamId } = await params;
  const access = await client.team.get({ teamId }).catch(() => null);

  return {
    title: access?.isMember || access?.canManage ? access.team : "Team",
  };
}

export default async function TeamIdPage(
  props: PageProps<"/organizations/[organizationId]/team/[teamId]">
) {
  const { params } = props;
  const { organizationId, teamId } = await params;

  const queryClient = getQueryClient();
  await requireOrganizationAccess(queryClient, organizationId);

  const access = await client.team.get({ teamId }).catch(() => null);

  if (!access || (!access.isMember && !access.canManage)) {
    return (
      <EmptyState
        icon={Users}
        title="You are not a member of this team"
        description="Ask an organization owner or admin to add you to this team."
        action={
          <Button asChild>
            <Link href={`/organizations/${organizationId}`}>
              Back to organization
            </Link>
          </Button>
        }
      />
    );
  }

  await Promise.all([
    queryClient.prefetchQuery(
      orpc.user.mention.queryOptions({ input: { teamId } })
    ),
    queryClient.prefetchQuery(orpc.user.get.queryOptions()),
    queryClient.prefetchQuery(orpc.organization.list.queryOptions()),
  ]);

  return (
    <HydrateClient client={queryClient}>
      <ConversationShell
        organizationId={organizationId}
        teamId={teamId}
        conversationName={access.team}
      />
    </HydrateClient>
  );
}
