# TeamComms verification map

This directory is the maintained source for verifying the user-facing behavior of TeamComms. Read the index before driving the app, then use the matching feature file as the recipe.

## Baseline preconditions

- Launch TeamComms with `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs launch --run-id <run-id>`.
- Every launch creates a disposable Postgres database `teamcomms_verify_<run-id>` and its own `pnpm dev` server on a free port. Never drive the shared development database or a server this run did not start.
- The seed contains users `verify-owner` and `verify-member`; organizations `verify-org` (Verify Org) and `verify-org-2` (Verify Second Org); team `verify-team` (Verify Team); channel `verify-channel` (general); message `verify-message` (`Seeded verification message`); pending invitation `verify-invite` (`invitee@example.test`); and an owner session with active organization `verify-org`.
- Run `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs doctor --run-id <run-id>` and require `"ok": true` before driving.
- Authentication is pre-seeded as a signed better-auth session cookie. Login in the app is OAuth-only and is not part of these journeys.
- Start every recipe from the baseline state unless its preconditions say otherwise. A fresh `launch` with the same `--run-id` resets the database.

## Driving conventions

- All browser commands use `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs browser run --run-id <run-id>`. Step files live under `.cursor/skills/verify-teamcomms/recipes/`.
- Prefer accessible roles and names. Existing pages do not always expose accessible names on icon-only buttons; use a scoped Playwright selector such as `tr:has-text("Verify Team") button:has-text("More")` when needed.
- Treat every command as literal. Keep quoted names and flags unchanged.
- After a mutation, confirm with a read-only second view:

```bash
.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs db --run-id <run-id> --query "SELECT ..."
```

- Run `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs stop --run-id <run-id>` after every attempt, including failures. Cleanup drops the database and stops only the recorded server process group; it keeps proof artifacts under `/tmp/teamcomms-verify/runs/<run-id>/proofs/`.
- Never leave the dev server running or kill processes by name.

## Proof and skip reporting

- Capture the user action and the resulting state, not only the final screen. Use `--screenshot` and `--aria` on `browser run`, or `screenshot`/`aria` steps mid-recipe.
- UI proof includes an ARIA snapshot and a screenshot that shows the TeamComms shell or page identity.
- Mutation proof includes a read-only database row or deletion check alongside the visible result.
- Record the feature ID, run ID, start path, and recipe file with every artifact.
- Report an unreachable path with the attempted command and the unmet precondition. Do not report a skipped entry point as verified through a different path.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing the user-visible behavior. It then uses exactly four H2 sections in this order:

1. `Sub-features` lists short IDs with one line for each behavior.
2. `How to get to it (user POV)` lists the user entry points.
3. `Driving it with teamcomms-verify` starts with `Preconditions:` and pairs each user action with an exact command and observable result.
4. `Gotchas` lists traps that can waste or invalidate a verification run.

Keep implementation details out of the map. Name only user paths, stable handles, required state, commands, and observable proof.

## Features

- [Organizations](./organizations.md) covers creating, switching, and updating organizations.
- [Teams](./teams.md) covers creating, updating, adding and removing members, settings rename, and deleting teams.
- [Channels and messages](./channel-messages.md) covers channel creation/rename/delete, sending and threading messages, editing, saving, and deleting messages.
- [Saved messages](./saved-messages.md) covers saving a message, opening its source conversation, and unsaving it.
- [Invitations](./invitations.md) covers inviting members, filtering invitations, and canceling pending invitations.
