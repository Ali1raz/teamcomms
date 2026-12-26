# Channels and messages

Channels give every organization member a shared conversation. Owners and admins can create, rename, and delete channels, and members can send, edit, delete, and thread messages in a channel.

## Sub-features

- `channel-create` creates an organization channel and opens it.
- `channel-rename` renames an existing channel from the channel actions menu.
- `channel-delete` deletes a channel and its messages.
- `message-send` sends a new message into a channel conversation.
- `message-edit` edits an existing message and persists the new content.
- `message-delete` deletes an existing message.
- `thread-reply` opens a message thread and posts a reply.

## How to get to it (user POV)

- Open `/organizations/verify-org?tab=channels` and choose `Create channel` in the Channels tab toolbar. The sidebar plus button and the empty state's `Create a channel` button open the same dialog.
- On `/organizations/verify-org?tab=channels`, use a channel row `More` menu for `Open channel`, `Rename`, or `Delete channel`. The sidebar `Actions for <channel name>` menu exposes `Rename` and `Delete channel`. On a channel page, the `Settings` tab also renames the channel.
- Open `/organizations/verify-org/channel/verify-channel`, type in the message composer under `#message-form`, and choose `Send`. Use a message's `Message actions` menu for `Edit`, `Delete`, or `Open thread`. The reply count button on a message also opens the thread panel.

## Driving it with teamcomms-verify

Preconditions:

- The run is launched and `doctor` reports `"ok": true`.
- Baseline fixtures include channel `verify-channel` (`general`) and message `verify-message` (`Seeded verification message`) authored by Verify Owner.
- Message edit, delete, and thread recipes assume the seeded message is still present. Run them on a fresh `--run-id` (or relaunch) so message ordering and content are deterministic.

- **Create channel.** Open `/organizations/verify-org?tab=channels`, choose `Create channel` in the tab toolbar, fill `Name` with `verification-channel`, and submit `create-channel-form`. Run `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs browser run --run-id <run-id> --start /organizations/verify-org?tab=channels --steps-file .cursor/skills/verify-teamcomms/recipes/channels/create-channel.txt --screenshot channels/create.png --aria channels/create.aria.txt`. A toast reads `Channel #verification-channel created` and the URL changes to a `/organizations/verify-org/channel/<new-id>` page whose header shows `# verification-channel`. Confirm with `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs db --run-id <run-id> --query "SELECT id, name, slug FROM channel WHERE slug = 'verification-channel';"` and expect one row.
- **Rename channel.** On `/organizations/verify-org?tab=channels`, open the sidebar `Actions for general` menu, choose `Rename`, set `Name` to `general-renamed`, and submit `rename-channel-form`. Run `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs browser run --run-id <run-id> --start /organizations/verify-org?tab=channels --steps-file .cursor/skills/verify-teamcomms/recipes/channels/rename-channel.txt --screenshot channels/rename.png --aria channels/rename.aria.txt`. A toast reads `Channel renamed to #general-renamed`, the sidebar link and Channels table row update, and the dialog closes. Confirm with `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs db --run-id <run-id> --query "SELECT name, slug FROM channel WHERE id = 'verify-channel';"` and expect `general-renamed`.
- **Delete channel.** After `create-channel`, on any organization page open the sidebar `Actions for verification-channel` menu, choose `Delete channel`, and confirm `Delete channel` in the alert dialog. Run `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs browser run --run-id <run-id> --start /organizations/verify-org --steps-file .cursor/skills/verify-teamcomms/recipes/channels/delete-channel.txt --screenshot channels/delete.png --aria channels/delete.aria.txt`. A toast reads `Channel deleted` and the sidebar entry disappears. Confirm with `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs db --run-id <run-id> --query "SELECT count(*)::int AS count FROM channel WHERE slug = 'verification-channel';"` and expect `0`.
- **Send message.** Open `/organizations/verify-org/channel/verify-channel`, type `Hello verification world` in the message editor, and choose `Send`. Run `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs browser run --run-id <run-id> --start /organizations/verify-org/channel/verify-channel --steps-file .cursor/skills/verify-teamcomms/recipes/channels/send-message.txt --screenshot channels/send.png --aria channels/send.aria.txt`. A toast reads `Message sent successfully` and `Hello verification world` appears in the message list. Confirm with `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs db --run-id <run-id> --query "SELECT id, \"userId\", \"channelId\", content::text FROM message WHERE content::text LIKE '%Hello verification world%';"` and expect one row with `verify-owner` and `verify-channel`.
- **Edit message.** Open the general channel, open the `Message actions` menu on the seeded message, choose `Edit`, replace the content with `Edited verification message`, and choose `Update`. Run `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs browser run --run-id <run-id> --start /organizations/verify-org/channel/verify-channel --steps-file .cursor/skills/verify-teamcomms/recipes/channels/edit-message.txt --screenshot channels/edit.png --aria channels/edit.aria.txt`. A toast reads `Message updated successfully` and the list shows `Edited verification message`. Confirm with `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs db --run-id <run-id> --query "SELECT content::text FROM message WHERE id = 'verify-message';"` and expect the JSON content to contain `Edited verification message`.
- **Delete message.** Open the general channel, open the `Message actions` menu on the seeded message, choose `Delete`, and confirm `Delete` in the dialog. Run `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs browser run --run-id <run-id> --start /organizations/verify-org/channel/verify-channel --steps-file .cursor/skills/verify-teamcomms/recipes/channels/delete-message.txt --screenshot channels/delete-message.png --aria channels/delete-message.aria.txt`. A toast reads `Message deleted` and `Seeded verification message` disappears. Confirm with `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs db --run-id <run-id> --query "SELECT count(*)::int AS count FROM message WHERE id = 'verify-message';"` and expect `0`.
- **Thread reply.** Open the general channel, open `Message actions` on the seeded message, choose `Open thread`, type `Thread reply from verification` in the thread composer, and choose `Send`. Run `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs browser run --run-id <run-id> --start /organizations/verify-org/channel/verify-channel --steps-file .cursor/skills/verify-teamcomms/recipes/channels/thread-reply.txt --screenshot channels/thread.png --aria channels/thread.aria.txt`. The `Replies` panel opens, a toast reads `Reply sent successfully`, and the reply text appears in the panel. Confirm with `.cursor/skills/verify-teamcomms/scripts/teamcomms-verify.mjs db --run-id <run-id> --query "SELECT id, \"threadId\", content::text FROM message WHERE \"threadId\" = 'verify-message';"` and expect one row.

## Gotchas

- The sidebar contains an icon button named `Create channel` and the Channels tab toolbar has another `Create channel`; the recipe scopes the toolbar button with `[role="tabpanel"] button:has-text("Create channel")`.
- In the `Rename channel` dialog, a plain `label="Name"` locator also matches the dialog itself because its title contains `name`. Use `label="Name" exact=true` or the form's `#name` input.
- The message composer and edit form are TipTap contenteditable editors, not inputs. Use `type selector='#message-form .ProseMirror'` for new messages and `press` `Control+A`, `Backspace`, then `type` inside `#update-message-form .ProseMirror` for edits. A `.tiptap` selector matches both the outer wrapper and the editable ProseMirror node and fails Playwright strict mode.
- Message actions are per message. Use `nth=0` only when the seeded message is the first message in a fresh baseline; run edit/delete/thread recipes from fresh `--run-id` runs if other messages were created.
- Lead with the send/edit/delete toast, then wait for the rendered text or absence of text; do not assert the composer input alone.
- Deleting a channel also deletes its messages and navigates away if the channel is currently open. Use a disposable run for `verify-channel` deletion.
- The realtime websocket is not running locally; a second tab will not live-update, so reload or open a new browser session for independent confirmation.
