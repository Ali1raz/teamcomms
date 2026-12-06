import { Hash } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/general/empty-state";
import { Button } from "@/components/ui/button";
import { client, orpc } from "@/lib/orpc";
import { getQueryClient, HydrateClient } from "@/lib/query/hydration";
import { requireOrganizationAccess } from "../../../access";
import { ConversationShell } from "../../_components/conversation-shell";

export async function generateMetadata(
  props: PageProps<"/organizations/[organizationId]/channel/[channelId]">
): Promise<Metadata> {
  const { channelId } = await props.params;
  try {
    const { channel } = await client.channel.get({ channelId });
    return { title: channel.name };
  } catch {
    return { title: "Channel" };
  }
}

export default async function Page(
  props: PageProps<"/organizations/[organizationId]/channel/[channelId]">
) {
  const { organizationId, channelId } = await props.params;

  const queryClient = getQueryClient();
  await requireOrganizationAccess(queryClient, organizationId);

  const channel = await client.channel
    .get({ channelId })
    .then((result) => result.channel)
    .catch(() => null);

  // A deleted channel or a channel from another organization must not render an
  // empty conversation shell as if it existed.
  if (!channel) {
    return (
      <EmptyState
        icon={Hash}
        title="Channel not found"
        description="This channel may have been deleted or you may not have access to it."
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
    queryClient.prefetchQuery(orpc.user.mention.queryOptions({ input: {} })),
    queryClient.prefetchQuery(orpc.user.get.queryOptions()),
    queryClient.prefetchQuery(orpc.organization.list.queryOptions()),
  ]);

  return (
    <HydrateClient client={queryClient}>
      <ConversationShell
        organizationId={organizationId}
        channelId={channelId}
        conversationName={channel.name}
      />
    </HydrateClient>
  );
}
