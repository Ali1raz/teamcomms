# Teams

Teams let an organization owner or admin create a team, rename it, manage its members, and delete it. Teams also appear in the sidebar and have a conversation page with Messages, Members, and Settings tabs.

## Sub-features

- `team-create` creates a team from the sidebar or the Teams tab and opens the new team page.
- `team-update` renames a team from the Teams tab row menu.
- `team-settings-rename` renames a team from the team page Settings tab.
- `team-add-member` adds an organization member to a team from the team page Members tab.
- `team-remove-member` removes a member from a team from the team page Members tab.
- `team-delete` deletes a team from the Teams tab row menu.

## How to get to it (user POV)

- Choose `Create Team` in the sidebar, or open `/organizations/<organizationId>` and choose `Create team` in the Teams tab.
- On `/organizations/verify-org` in the Teams tab, use the row action `More` menu for `Edit`, `Add member`, `Manage members`, or `Delete team`. The sidebar `Actions for <team name>` menu exposes the same actions.
- On `/organizations/verify-org/team/verify-team`, switch to the `Members` tab to add or remove members, or to the `Settings` tab to rename the team.

## Driving it with teamcomms-verify

Preconditions:

- The run is launched and `doctor` reports `"ok": true`.
- Baseline fixtures include team `verify-team` (Verify Team) in `verify-org`, with Verify Owner as its only team member. Verify Member belongs to the organization but not to the team.
- Recipes that mutate or delete `Verify Team` assume a fresh run; relaunch with the same `--run-id` to reset fixtures.

- **Create team.** On `/organizations/verify-org`, choose `Create Team` in the sidebar, fill `Name` with `Verification Team`, and submit `team-form`. Run `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs browser run --run-id <run-id> --start /organizations/verify-org --steps-file .cursor/skills/verify-teamcomms/recipes/teams/create-team.txt --screenshot teams/create.png --aria teams/create.aria.txt`. A toast reads `Team Verification Team created successfully!`, the browser navigates to `/organizations/verify-org/team/<new-id>`, and the team page header shows `Verification Team`. Confirm with `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs db --run-id <run-id> --query "SELECT id, name, slug FROM team WHERE name = 'Verification Team';"` and expect one row with slug `verification-team`.
- **Update team from row menu.** On `/organizations/verify-org`, open the `More` menu for the `Verify Team` row, choose `Edit`, set `Name` to `Verify Team Updated`, and submit the dialog. Run `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs browser run --run-id <run-id> --start /organizations/verify-org --steps-file .cursor/skills/verify-teamcomms/recipes/teams/update-team.txt --screenshot teams/update.png --aria teams/update.aria.txt`. The table row and sidebar link update to `Verify Team Updated` and a toast reports the update. Confirm with `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs db --run-id <run-id> --query "SELECT name, slug FROM team WHERE id = 'verify-team';"`.
- **Rename team from Settings tab.** Open `/organizations/verify-org/team/verify-team?tab=settings`, set `Name` to `Verify Team Renamed`, and choose `Save`. Run `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs browser run --run-id <run-id> --start /organizations/verify-org/team/verify-team?tab=settings --steps-file .cursor/skills/verify-teamcomms/recipes/teams/rename-team-settings.txt --screenshot teams/settings-rename.png --aria teams/settings-rename.aria.txt`. A toast reads `Team updated`; after reload the header shows `Verify Team Renamed`.
- **Add a team member.** Open `/organizations/verify-org/team/verify-team?tab=members`, choose `Add member`, check the checkbox with id `toggle-checkbox-verify-member`, and choose `Add`. Run `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs browser run --run-id <run-id> --start /organizations/verify-org/team/verify-team?tab=members --steps-file .cursor/skills/verify-teamcomms/recipes/teams/add-team-member.txt --screenshot teams/add-member.png --aria teams/add-member.aria.txt`. A toast reads `Members added successfully!` and `Verify Member` appears in the members table. Confirm with `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs db --run-id <run-id> --query "SELECT \"teamId\", \"userId\" FROM \"teamMember\" WHERE \"teamId\" = 'verify-team' AND \"userId\" = 'verify-member';"` and expect one row.
- **Remove a team member.** After Verify Member is in the team, reopen the Members tab, choose `Remove` on the Verify Member row, and confirm `Remove Member` in the dialog. Run `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs browser run --run-id <run-id> --start /organizations/verify-org/team/verify-team?tab=members --steps-file .cursor/skills/verify-teamcomms/recipes/teams/remove-team-member.txt --screenshot teams/remove-member.png --aria teams/remove-member.aria.txt`. A toast reads `Verify Member removed from team` and the row disappears. Confirm with `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs db --run-id <run-id> --query "SELECT count(*)::int AS count FROM \"teamMember\" WHERE \"teamId\" = 'verify-team' AND \"userId\" = 'verify-member';"` and expect `0`.
- **Delete team.** On `/organizations/verify-org`, open the `More` menu for the `Verify Team` row, choose `Delete team`, and confirm `Delete Team`. Run `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs browser run --run-id <run-id> --start /organizations/verify-org --steps-file .cursor/skills/verify-teamcomms/recipes/teams/delete-team.txt --screenshot teams/delete.png --aria teams/delete.aria.txt`. A toast reads `Team Verify Team Deleted successfully!` and the row and sidebar link disappear. Confirm with `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs db --run-id <run-id> --query "SELECT count(*)::int AS count FROM team WHERE id = 'verify-team';"` and expect `0`.

## Gotchas

- The sidebar button is `Create Team` (capital T) while the Teams tab toolbar button is `Create team`; use `exact=true` or a scoped selector when both are in the DOM.
- The Teams tab is the default tab on `/organizations/verify-org`. Adding or removing team members is on the team page Members tab (`?tab=members`), not the Teams tab row menu.
- The Add Member dialog lists organization members; the Verify Member checkbox id uses the user id, so it is `toggle-checkbox-verify-member`.
- Removing a team member differs from removing an organization member. Use the team page Members tab and expect the toast `Verify Member removed from team`.
- Renaming through the Settings tab updates the server and toast immediately, but the page header uses server data; reload before asserting the new header text.
- Deleting `Verify Team` removes its conversations and membership rows. Run delete and other Verify Team mutations on fresh `--run-id` instances.
