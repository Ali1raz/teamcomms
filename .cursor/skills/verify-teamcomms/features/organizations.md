# Organizations

Organizations let a signed-in user create a new workspace, switch which organization is active, and update organization details from the settings tab.

## Sub-features

- `org-create` creates an organization from `/organizations` and makes it the active organization.
- `org-switch` switches the active organization to another membership and redirects to its page.
- `org-settings` updates an organization's name and description as an owner or admin.

## How to get to it (user POV)

- Visit `/organizations` and choose `Create Organization`. The same dialog is also reachable from the organization switcher menu after signing in.
- On `/organizations`, open the organization combobox, pick another organization, and choose `Switch`.
- Open the organization page and choose the `Settings` tab, or visit `/organizations/<organizationId>?tab=settings` as an owner or admin.

## Driving it with teamcomms-verify

Preconditions:

- The run is launched and `doctor` reports `"ok": true`.
- Baseline fixtures exist: `verify-org` (Verify Org, active) and `verify-org-2` (Verify Second Org), both owned by Verify Owner.
- All commands assume `--run-id <run-id>` and start from the baseline state.

- **Create organization.** On `/organizations`, choose `Create Organization`, fill the `Name` field with `Verification Org Created`, and submit the form. Run `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs browser run --run-id <run-id> --start /organizations --steps-file .cursor/skills/verify-teamcomms/recipes/organizations/create-org.txt --screenshot organizations/create.png --aria organizations/create.aria.txt`. A toast reads `Verification Org Created organization created successfully`, the new organization becomes the active card, and the combobox shows `Verification Org Created`. Confirm persistence with `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs db --run-id <run-id> --query "SELECT id, name, slug FROM organization WHERE name = 'Verification Org Created';"` and expect one row with slug `verification-org-created`.
- **Switch organization.** On `/organizations`, open the combobox, choose `Verify Second Org`, and choose `Switch`. Run `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs browser run --run-id <run-id> --start /organizations --steps-file .cursor/skills/verify-teamcomms/recipes/organizations/switch-org.txt --screenshot organizations/switch.png --aria organizations/switch.aria.txt`. The URL changes to `/organizations/verify-org-2` and the organization page heading reads `Verify Second Org`. Confirm the session second view with `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs db --run-id <run-id> --query "SELECT id, \"activeOrganizationId\" FROM session WHERE id = 'verify-session';"` and expect `verify-org-2`.
- **Update organization settings.** Open `/organizations/verify-org?tab=settings`, change `Name` to `Verify Org Renamed` and `Description` to `Updated by verification`, then choose `Update Organization`. Run `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs browser run --run-id <run-id> --start /organizations/verify-org?tab=settings --steps-file .cursor/skills/verify-teamcomms/recipes/organizations/update-org.txt --screenshot organizations/settings.png --aria organizations/settings.aria.txt`. A toast reads `"Verify Org Renamed" updated successfully`; after reload the page header shows `Verify Org Renamed` and the new description. Confirm with `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs db --run-id <run-id> --query "SELECT name, description FROM organization WHERE id = 'verify-org';"` and expect `Verify Org Renamed` and `Updated by verification`.

## Gotchas

- The `/organizations` page renders `OrganizationSwitcherCard` (a combobox plus `Switch` button), not the unused card list. Use combobox/option/button roles, not organization cards.
- Creating an organization changes the session's active organization to the newly created one; later recipes that assume `verify-org` is active need a fresh run or an explicit switch.
- `create-organization-form` is the stable submit hook; both the page header trigger and the dialog submit button share the label `Create Organization`.
- Navigating directly to an organization URL that is not the session's active organization shows a `Switch to <org>` prompt instead of the page. After creating or switching organizations, switch back or start a fresh run before driving another organization's recipes.
- The `Settings` tab is rendered only for owner and admin roles.
- Updating the organization name changes headings and the sidebar switcher label; wait for the toast or reload before asserting text.
- Leaving an organization is destructive and can remove the only owner membership. Do not include it in a shared-state journey; use a disposable run if you need to explore it.
