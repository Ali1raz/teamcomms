import type { Metadata } from "next";
import { orpc } from "@/lib/orpc";
import { getQueryClient, HydrateClient } from "@/lib/query/hydration";
import { OrganizationHeader } from "../_components/organization-header";
import { requireOrganizationAccess } from "../access";
import { SubscribedMessageList } from "./_components/subscribed-message-list";
import {
  loadSubscribedMessageSearchParams,
  toSubscribedMessageQueryInput,
} from "./search-params";

export const metadata: Metadata = {
  title: "Subscribed messages",
  description: "Your subscribed messages in this organization",
};

export default async function SubscribedMessagesPage(
  props: PageProps<"/organizations/[organizationId]/subscribed">
) {
  const { params, searchParams } = props;
  const { organizationId } = await params;

  const filters = await loadSubscribedMessageSearchParams(searchParams);

  const queryClient = getQueryClient();
  await requireOrganizationAccess(queryClient, organizationId);

  await queryClient.prefetchQuery(
    orpc.organization.subscribedMessages.list.queryOptions({
      input: toSubscribedMessageQueryInput(organizationId, filters),
    })
  );

  return (
    <HydrateClient client={queryClient}>
      <OrganizationHeader />
      <div className="p-4 sm:px-6 w-full max-w-5xl h-full overflow-y-auto">
        <SubscribedMessageList organizationId={organizationId} />
      </div>
    </HydrateClient>
  );
}
