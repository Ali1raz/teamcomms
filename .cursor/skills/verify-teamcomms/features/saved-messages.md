# Saved messages

Saved messages let a user bookmark a message from a conversation, find it on the Saved page with a link back to its source conversation, and remove it from the saved list.

## Sub-features

- `saved-save` bookmarks a message from its conversation message list.
- `saved-list` lists saved messages on `/organizations/<organizationId>/saved` with author, content, source conversation link, and saved timestamp.
- `saved-open-source` follows a saved message's link back to its source conversation.
- `saved-unsave` removes a saved message from the list and storage.

## How to get to it (user POV)

- In a channel or team conversation, choose the bookmark button named `Save message` on a message. When saved, its label becomes `Unsave message`.
- Open `Saved` in the sidebar. This in-app link is the working entry point to the Saved page.
- On the Saved page, choose the conversation link `Channel: <name>` or `Team: <name>` on a saved item, or choose `Unsave message` on the item.

## Driving it with teamcomms-verify

Preconditions:

- The run is launched and `doctor` reports `"ok": true`.
- Baseline fixtures include channel `verify-channel` (`general`) and message `verify-message` (`Seeded verification message`) by Verify Owner, with no saved messages row yet.
- Run the save recipe before unsave or open-source in the same run; a fresh `--run-id` has no saved messages.
- Start every recipe on `/organizations/verify-org/channel/verify-channel` and reach Saved by clicking the sidebar `Saved` link. Do not start on or hard-navigate to `/saved`.

- **Save a message.** On `/organizations/verify-org/channel/verify-channel`, choose `Save message` on the seeded message, then choose `Saved` in the sidebar. Run `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs browser run --run-id <run-id> --start /organizations/verify-org/channel/verify-channel --steps-file .cursor/skills/verify-teamcomms/recipes/saved/save-message.txt --screenshot saved/list.png --aria saved/list.aria.txt`. A toast reads `Message saved`, the message's button label becomes `Unsave message`, and the Saved page at `/organizations/verify-org/saved` lists `Seeded verification message` with a `Channel: general` link. Confirm with `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs db --run-id <run-id> --query "SELECT \"userId\", \"messageId\" FROM \"savedMessage\" WHERE \"messageId\" = 'verify-message';"` and expect one row for `verify-owner`.
- **Open source conversation.** After saving, start on `/organizations/verify-org/channel/verify-channel`, choose `Saved` in the sidebar, then choose the `Channel: general` link on the saved item. Run `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs browser run --run-id <run-id> --start /organizations/verify-org/channel/verify-channel --steps-file .cursor/skills/verify-teamcomms/recipes/saved/open-source-message.txt --screenshot saved/source.png --aria saved/source.aria.txt`. The browser navigates to `/organizations/verify-org/channel/verify-channel?messageId=verify-message` and shows `Seeded verification message`.
- **Unsave a message.** After saving, start on `/organizations/verify-org/channel/verify-channel`, choose `Saved` in the sidebar, then choose `Unsave message`. Run `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs browser run --run-id <run-id> --start /organizations/verify-org/channel/verify-channel --steps-file .cursor/skills/verify-teamcomms/recipes/saved/unsave-message.txt --screenshot saved/empty.png --aria saved/empty.aria.txt`. A toast reads `Message unsaved` and the list shows `No saved messages yet.`. Confirm with `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs db --run-id <run-id> --query "SELECT count(*)::int AS count FROM \"savedMessage\" WHERE \"messageId\" = 'verify-message';"` and expect `0`.

## Gotchas

- Hard-loading or reloading `/organizations/<organizationId>/saved` returns HTTP 500 in dev. Reach the Saved page through the in-app `Saved` sidebar link (client-side navigation) and do not use harness `--start /saved`, a `goto` step to `/saved`, or `reload` while on it. The in-app entry, source link, and unsave flows are reachable and verified; the direct URL is not.
- The Saved page does not render a search input even though its URL parser accepts a `search` parameter. Do not look for a search box; the seeded saved list and unsave flow are the verified UI paths.
- Saved messages are per user. The seeded session belongs to Verify Owner; a different user would see their own saved list.
- The unsave button is icon-only with aria-label `Unsave message`; use the role/name locator rather than a CSS icon selector.
- After unsaving, the optimistic list update hides the item before the server settles. Wait for the `Message unsaved` toast and confirm the database row is gone.
- A fresh run starts with no saved messages. Run save before open-source or unsave, or seed a saved row through the UI first.
