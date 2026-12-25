---
name: verify-teamcomms
description: "Verify user-facing TeamComms behavior by launching an isolated disposable instance (Next.js web UI plus Postgres), driving it with the teamcomms-verify browser harness, capturing UI and database proof, and cleaning up. Use when asked to verify, reproduce, or prove a TeamComms feature."
---

# Verify TeamComms

TeamComms is a Next.js App Router web app with oRPC, Prisma/Postgres, and better-auth. Its primary surface is the browser UI under `/organizations`. Each verification run creates its own Postgres database and starts its own dev server on a free port, so it never touches your development database or running server.

Run every command from the repository root. All commands are subcommands of the executable helper script shipped with this skill:

```bash
.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs <command> [flags]
```

## Helpers

- `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs` drives the whole lifecycle. It reads `.env` for `DATABASE_URL`, `BETTER_AUTH_SECRET`, and optional `NEXT_PUBLIC_PARTYKIT_HOST`.
- It needs `pnpm` plus the repo's Prisma CLI, a reachable Postgres server with rights to create databases, and a Chromium-based system browser (detected in order: `TEAMCOMMS_VERIFY_BROWSER`, `/usr/bin/brave-browser`, `/usr/bin/chromium`, `/usr/bin/chromium-browser`, `/usr/bin/google-chrome`, `/usr/bin/google-chrome-stable`, `/usr/bin/microsoft-edge`).
- On the first browser command it installs `playwright-core@1.57.0` into `/tmp/teamcomms-verify/tools` if missing.
- Pass `--run-id <id>` on every command for deterministic runs. Without it the script reads `/tmp/teamcomms-verify/current`; never rely on that pointer when more than one run may exist.
- Run state lives in `/tmp/teamcomms-verify/runs/<run-id>/state.json`. Proof artifacts live in `/tmp/teamcomms-verify/runs/<run-id>/proofs/`.
- Recipe step files for the feature map live in `.cursor/skills/verify-teamcomms/recipes/`.

## Launch

```bash
.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs launch --run-id <run-id>
```

What `launch` does:

1. Drops and recreates database `teamcomms_verify_<run-id>` (sanitized, lowercase) on the Postgres server from `DATABASE_URL`, then runs `pnpm exec prisma db push` against it.
2. Seeds fixtures directly through Prisma tables: users `verify-owner` (Verify Owner) and `verify-member` (Verify Member); organizations `verify-org` (Verify Org) and `verify-org-2` (Verify Second Org); membership rows (owner in both orgs, member in Verify Org); team `verify-team` (Verify Team) with the owner as a team member; channel `verify-channel` (general); message `verify-message` (`Seeded verification message`, authored by Verify Owner in general); pending invitation `verify-invite` for `invitee@example.test`; and session `verify-session` for Verify Owner with `activeOrganizationId = verify-org`.
3. Signs the session token with `BETTER_AUTH_SECRET` into cookie `better-auth.session_token`, which the browser harness injects automatically. No OAuth flow is needed; login is OAuth-only in the real app.
4. Starts `pnpm dev --port <free-port>` detached with `DATABASE_URL` pointed at the run database and `NEXT_PUBLIC_BETTER_AUTH_URL=http://localhost:<port>`.
5. Waits until `GET /` returns 200 and authenticated `GET /organizations` returns 200 containing `Verify Org`. Only then does it print the ready JSON.

It prints JSON with `runId`, `baseUrl`, `proofsDir`, `serverLog`, detected `browser`, and fixture URLs. A repeated `--run-id` tears down the previous instance and database for that id first, giving a clean baseline. Pass `--port <n>` only if you need a fixed port.

Common fixture URLs:

- `/organizations`
- `/organizations/verify-org`
- `/organizations/verify-org?tab=settings`
- `/organizations/verify-org/team/verify-team`
- `/organizations/verify-org/team/verify-team?tab=members`
- `/organizations/verify-org/channel/verify-channel`
- `/organizations/verify-org/saved`
- `/organizations/verify-org/invitations`

`urls --run-id <run-id>` prints these again.

## Doctor

```bash
.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs doctor --run-id <run-id>
```

Read-only check that answers whether this instance is worth driving. It verifies the recorded dev-server PID is alive, unauthenticated `/` returns 200, authenticated `/organizations` returns 200 and contains the fixture org, the run database still has both fixture organizations, the session row is valid, a Chromium-based browser exists, and `playwright-core` is installed or installable. It prints a JSON check list and exits non-zero if any check fails. Run it after launch and whenever a browser command behaves unexpectedly.

## Drive

Drive the browser with the bundled harness:

```bash
.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs browser run \
  --run-id <run-id> \
  --start /organizations \
  --steps-file .cursor/skills/verify-teamcomms/recipes/organizations/create-org.txt \
  --screenshot 01-created-org.png \
  --aria 01-created-org.aria.txt
```

- `--start <path|url>` is the first navigation. The session cookie is injected unless you pass `--anonymous`.
- Provide steps with `--steps-file <path>` (absolute or relative to repo root) or `--steps '<inline newline-separated DSL>'`. Lines starting with `#` are ignored.
- Step DSL tokens are `key=value`. Quote values containing spaces, for example `fill label="Name" value="Verification Org Created"`. Locator keys are `selector` (any Playwright selector, including `:has-text(...)`), `role` plus optional `name` and `exact=true`, `label`, `placeholder`, `testId`, `text`, and `nth=<index>`.
- Supported actions: `click`, `fill value=...`, `type text=...`, `press key=...`, `check`, `uncheck`, `selectOption option=...`, `goto path=...`, `waitFor` (visible), `waitForText text=...`, `expectText text=...`, `expectAbsentText text=...`, `expectUrl contains=...`, `reload`, `back`, `sleep ms=...`, `evaluate script=...`, `screenshot path=<proof-relative-file>`, and `aria path=<proof-relative-file>`.
- `--screenshot <file>` and `--aria <file>` capture the final page state into the proofs directory. Relative paths land under `/tmp/teamcomms-verify/runs/<run-id>/proofs/`.
- The harness runs headless Chromium with a real Chrome user agent, waits for client hydration after navigations and before interactions (so forms do not fall back to native GET submits in dev), hides Next's dev overlay (`nextjs-portal`) for stable clicks and screenshots, and records `pageErrors`, `rpcErrors`, `consoleErrors`, and a `bodyText` excerpt in its JSON output. It exits non-zero when `pageErrors` is non-empty. It ignores expected PartyKit websocket connection errors when no local partykit server is running.
- On failure it writes the failing page screenshot and ARIA snapshot under `proofs/failures/`.

Read-only database second view:

```bash
.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs db --run-id <run-id> \
  --query "SELECT id, name, slug FROM organization WHERE name = 'Verification Org Created';"
```

The command accepts read-only SQL; never use it for fixture changes when the UI path should be proven.

## Evidence

Proof artifacts for a run live at `/tmp/teamcomms-verify/runs/<run-id>/proofs/`. Capture screenshots and ARIA snapshots with the flags or steps above.

Proof standards:

- Drive the real user path. Do not call oRPC endpoints or script database writes to simulate the feature; the seeded database exists only for preconditions outside the feature. Interactions with external services already isolated at a production boundary (for example email delivery in development) are the only mockable edges.
- Capture both the action and the resulting state. An action that only shows an optimistic UI is insufficient until you see the persisted result.
- Pair UI proof with a read-only database second view for mutations: inserted organizations, teams, channels, messages, saved messages, invitations, session active org, and deletions.
- Confirm the visible result after reload or navigation where the UI might be optimistic or stale (for example invitation creation does not invalidate its table query, so reload before asserting the row).
- Record the feature ID from the feature map, run ID, and start path with any proof handoff. Proof artifacts must survive cleanup.
- If a path cannot be reached, report the exact command attempted and the unmet precondition; do not substitute another entry point and call the feature verified.

## Cleanup

```bash
.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs stop --run-id <run-id>
```

`stop` reads the recorded PID and terminates only that server's process group, drops only `teamcomms_verify_<run-id>`, removes that run's state file and the current pointer if it matches, and leaves `/tmp/teamcomms-verify/runs/<run-id>/proofs/` (and `server.log`) intact. Run cleanup after every attempt, including failed iterations. A `launch` with the same `--run-id` also tears down the old instance and database first. Never kill processes by name; never drop or modify the development database named in the repo `.env`. The shared `/tmp/teamcomms-verify/tools` Playwright install can remain between runs and is not proof.

## Feature map

Read `.cursor/skills/verify-teamcomms/features/README.md` before driving. It indexes the seeded features and their recipe files.

## Global traps

- **Arcjet bot protection runs live in `proxy.ts` and caches decisions.** Requests with a non-browser user agent (such as plain `curl`) can poison the server cache so every later request returns `403 {"code":403,"message":"Forbidden"}`. The harness sends a real Chrome user agent on every HTTP check and browser request; if you call the app manually with `fetch` or `curl`, send the same Chrome UA. If the cache is poisoned, relaunch the run.
- **PartyKit realtime is not running.** The browser console shows failed websocket connections to `localhost:8787`. The harness filters those; the UI still persists through oRPC and Postgres, but another already-open browser tab will not receive live updates (reload to observe server state).
- **Login is OAuth-only.** Do not try to sign in through `/login`; the harness seeds a better-auth session and signed cookie instead.
- **`next dev` can rewrite the Next.js agent-rules heading in `AGENTS.md`.** Do not include that incidental diff in handoff.
- **Hard-loading `/organizations/<organizationId>/saved` returns HTTP 500 in dev.** Reach the Saved page through the in-app sidebar `Saved` link after navigating to a conversation; do not use `--start /saved`, a `goto` step to `/saved`, or `reload` while on it. The in-app save, open-source, and unsave flows work.
- **Fixture state is mutable.** Recipes such as team rename/delete, channel rename/delete, invitation cancel, and message edit/delete alter seed rows. Run destructive recipes on a fresh `--run-id` or relaunch the same one to reset the database.
