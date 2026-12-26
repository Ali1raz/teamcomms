# Invitations

Invitations let an organization owner or admin invite a new member by email, review and filter invitations, and cancel a pending invitation before it is accepted.

## Sub-features

- `invite-create` invites an email address to the active organization with a selected role and optional team.
- `invite-list-filter` lists invitations and filters them by search text, status, and role.
- `invite-cancel` cancels a pending invitation and reflects the canceled status.

## How to get to it (user POV)

- On any organization page as an owner or admin, choose `Invite` in the organization header (or `Invite` in the mobile sidebar), fill `Email`, choose `Role` and optional `Team`, and choose `Invite Member`.
- Visit `/organizations/<organizationId>/invitations` directly, or open the header `Invite` split menu and choose `See All invitations`. On the Invitations page, choose `Invite new Member`, use the `Search invitations` input, or filter by status and role.
- On `/organizations/verify-org/invitations`, open a row's action menu and choose `Cancel invitation`, then confirm `Yes, cancel invitation`.

## Driving it with teamcomms-verify

Preconditions:

- The run is launched and `doctor` reports `"ok": true`.
- The run is signed in as Verify Owner (owner of `verify-org`), and the baseline includes pending invitation `verify-invite` for `invitee@example.test`.
- Development email delivery is mocked by `SendEmail` logging `[DEV EMAIL]` to the server log; no real email is sent in development.

- **Invite a member.** Open `/organizations/verify-org/invitations`, choose `Invite new Member`, fill `Email` with `newinvite@example.test` (default role member), and submit `invite-form`. Run `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs browser run --run-id <run-id> --start /organizations/verify-org/invitations --steps-file .cursor/skills/verify-teamcomms/recipes/invitations/invite-member.txt --screenshot invitations/invite.png --aria invitations/invite.aria.txt`. A toast reads `Invitation sent successfully!` and after reload the table lists `newinvite@example.test`. Confirm with `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs db --run-id <run-id> --query "SELECT email, role, status FROM invitation WHERE email = 'newinvite@example.test';"` and expect one pending row with role `member`.
- **Filter invitations.** On `/organizations/verify-org/invitations`, type `invitee` into `Search invitations` and then search for `zzz-none`. Run `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs browser run --run-id <run-id> --start /organizations/verify-org/invitations --steps-file .cursor/skills/verify-teamcomms/recipes/invitations/filter-invitations.txt --screenshot invitations/filter.png --aria invitations/filter.aria.txt`. The first query keeps `invitee@example.test` visible; the second shows `No invitations match your filters.` with a `Clear filters` button.
- **Cancel invitation.** On `/organizations/verify-org/invitations`, open the `invitee@example.test` row action menu, choose `Cancel invitation`, and confirm `Yes, cancel invitation`. Run `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs browser run --run-id <run-id> --start /organizations/verify-org/invitations --steps-file .cursor/skills/verify-teamcomms/recipes/invitations/cancel-invitation.txt --screenshot invitations/cancel.png --aria invitations/cancel.aria.txt`. A toast reads `Invitation canceled successfully!` and the row status shows `canceled`. Confirm with `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs db --run-id <run-id> --query "SELECT email, status FROM invitation WHERE id = 'verify-invite';"` and expect `canceled`.

## Gotchas

- The Invite dialog does not invalidate the invitations list query on success. Wait for the `Invitation sent successfully!` toast, then reload before asserting the new row appears.
- The Invitations page is restricted to owner and admin roles; the seeded Verify Owner satisfies it.
- The header `Invite` button and the page `Invite new Member` button open the same dialog. Use `Invite new Member` on the Invitations page to avoid matching both.
- Invitations are scoped to the active organization in the session and form. Switching organizations changes where an invite lands.
- Canceling is only available for `pending` invitations; an already canceled or accepted row disables the menu item.
- Development sends no real email, so the proof is the invitation table plus the database row.
