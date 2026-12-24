"use client";

import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronsUpDown,
  PlusIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { CreateOrganizationDialog } from "@/app/(organization)/organizations/_components/create-organization-dialog";
import { MemberRoleBadge } from "@/components/general/member-role-badge";
import { OrganizationAvatar } from "@/components/general/organization-avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { authClient } from "@/lib/auth-client";
import { orpc } from "@/lib/orpc";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";

export function OrganizationSwitcher() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const { isMobile } = useSidebar();

  const {
    data: { organizations, currentOrganization },
  } = useSuspenseQuery(orpc.organization.list.queryOptions());

  const [activeId, setActiveId] = useState<string | null>(
    currentOrganization?.id ?? null
  );

  // Always derive from state so UI updates immediately
  const activeMembership = organizations.find((org) => org.id === activeId);
  const activeOrganization = activeMembership ?? currentOrganization;

  const handleChange = async (id: string) => {
    if (id === activeId) return;

    const { data, error } = await authClient.organization.setActive({
      organizationId: id,
    });

    if (error) {
      toast.error(error.message ?? "Something went wrong");
      return;
    }

    setActiveId(data.id);
    queryClient.invalidateQueries({
      queryKey: orpc.user.get.queryKey(),
    });
    toast.success("Switched organization successfully, Redirecting...");
    void queryClient.invalidateQueries(orpc.organization.list.queryOptions());
    router.push(`/organizations/${data.id}`);
  };

  if (!activeOrganization) return null;

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton size="lg" className="mt-2">
              <OrganizationAvatar
                organization={activeOrganization}
                className="size-8 rounded-md"
              />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-medium">
                  {activeOrganization.name}
                </span>
                {activeMembership ? (
                  <span className="truncate text-xs capitalize text-muted-foreground">
                    {activeMembership.role}
                  </span>
                ) : null}
              </div>
              <ChevronsUpDown className="shrink-0" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>

          <DropdownMenuContent
            className="w-72 rounded-lg"
            align="start"
            side={isMobile ? "bottom" : "right"}
            sideOffset={8}
          >
            <DropdownMenuLabel className="text-xs text-muted-foreground">
              Your Organizations
            </DropdownMenuLabel>

            {organizations.map((org) => {
              const isActive = org.id === activeId;
              const itemContent = (
                <>
                  <OrganizationAvatar
                    organization={org}
                    className="size-6 rounded-md"
                  />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium">{org.name}</span>
                    <div className="flex items-center gap-2">
                      <MemberRoleBadge role={org.role} />
                      {isActive && (
                        <Badge
                          variant="secondary"
                          className="text-secondary-foreground!"
                        >
                          <Check /> Active
                        </Badge>
                      )}
                    </div>
                  </div>
                  <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-muted-foreground group-focus:text-accent-foreground">
                    {isActive ? "Details" : "Switch"}
                    {isActive ? (
                      <ArrowUpRight className="size-3.5" />
                    ) : (
                      <ArrowRight className="size-3.5" />
                    )}
                  </span>
                </>
              );

              if (isActive) {
                return (
                  <DropdownMenuItem
                    key={org.id}
                    asChild
                    className="flex items-center gap-2 justify-between p-2 group bg-accent"
                  >
                    <Link href={`/organizations/${org.id}`}>{itemContent}</Link>
                  </DropdownMenuItem>
                );
              }

              return (
                <DropdownMenuItem
                  key={org.id}
                  onClick={() => handleChange(org.id)}
                  className="flex items-center gap-2 justify-between p-2 group"
                >
                  {itemContent}
                </DropdownMenuItem>
              );
            })}

            <DropdownMenuSeparator />
            <DropdownMenuItem className="my-4" asChild>
              <CreateOrganizationDialog>
                <Button
                  variant="ghost"
                  onClick={(e) => e.stopPropagation()}
                  className="w-full"
                >
                  <PlusIcon className="size-4" /> Create Organization
                </Button>
              </CreateOrganizationDialog>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
