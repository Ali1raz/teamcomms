import type { ReactNode } from "react";
import { AppSidebar } from "@/components/app-sidebar";
import { RightSidebar } from "@/components/thread-sidebar/right-sidebar";
import { ThreadProvider } from "@/components/thread-sidebar/thread-context";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { SIDEBAR_MEMBER_PREVIEW_COUNT } from "@/lib/app/constants";
import { orpc } from "@/lib/orpc";
import { getQueryClient, HydrateClient } from "@/lib/query/hydration";
import { RealtimeProviderWrapper } from "./_components/realtime-provider-wrapper";
import { requireOrganizationAccess } from "./access";

export default async function OrganizationLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  const queryClient = getQueryClient();

  const organizationList = await requireOrganizationAccess(
    queryClient,
    organizationId
  );
  const role =
    organizationList.organizations.find(
      (organization) => organization.id === organizationId
    )?.role ?? "member";

  await Promise.all([
    queryClient.prefetchQuery(
      orpc.team.list.queryOptions({
        input: { organizationId: organizationId },
      })
    ),
    queryClient.prefetchQuery(
      orpc.organization.members.list.queryOptions({
        input: {
          organizationId,
          page: 1,
          perPage: SIDEBAR_MEMBER_PREVIEW_COUNT + 1,
        },
      })
    ),
    queryClient.prefetchQuery(
      orpc.channel.list.queryOptions({ input: { organizationId } })
    ),
  ]);
  return (
    <SidebarProvider defaultOpenRight={false}>
      <ThreadProvider>
        <HydrateClient client={queryClient}>
          <AppSidebar organizationId={organizationId} />
        </HydrateClient>
        <RealtimeProviderWrapper>
          <SidebarInset className="flex h-dvh flex-col overflow-hidden my-0">
            {children}
          </SidebarInset>
          <RightSidebar
            role={role}
            collapsible="offcanvas"
            variant="sidebar"
            side="right"
          />
        </RealtimeProviderWrapper>
      </ThreadProvider>
    </SidebarProvider>
  );
}
