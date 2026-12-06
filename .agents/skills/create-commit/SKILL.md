---
name: create-commit
description: "Commit changes in this repo safely: branch off main, stage only agreed files, write a conventional message, and leave unrelated work alone. Use whenever the user asks to create a commit, commit changes, or commit this."
---

# Create Commit

Apply this repo's commit policy whenever the user asks to commit. Asking is the explicit permission to commit; everything else below still needs care.

related skills:
`create-pr`

## 1. Never commit on main

```bash
git branch --show-current
```

If it prints `main` (or `master`), create a branch before staging anything:

```bash
git switch -c <type>/<short-slug>
```

- `<type>` is the commit type: `feat`, `fix`, `docs`, `refactor`, `test`, or `chore`.
- `<short-slug>` is 2–5 kebab-case words naming the change, e.g. `feat/saved-message-filters`.
- Mixed changes: use the type of the main change and split the commits.

Never commit directly to `main`.

## 2. Stage only what the user agreed to

- The user named files, paths, or globs: stage exactly those.
- The user did not name files: ask one question first. List the files changed in this chat as the recommended set and let the user confirm or change it. Do not guess.
- Never run `git add .`, `git add -A`, or `git add --all`.
- Never stage unrelated modified files, even when they look related.

Check what will be committed:

```bash
git status --short
git diff --staged --stat
```

If a staged file is unexpected, unstage it and ask. If the staged diff is empty, stop and say so.

## 3. Keep secrets and junk out

Never stage `.env*`, credentials, keys, tokens, build output, `node_modules`, or `graphify-out/`. If a secret is already tracked in a staged file, stop and tell the user.

Scan the staged diff for leftovers that must not be committed:

```bash
git diff --staged | grep -nE "console\.log|TODO|FIXME|as any"
```

Remove debug logs, placeholder code, mock data, and `TODO` stubs before committing. A deliberate `TODO` with a reason and an owner is fine.

## 4. Write the message

Format:

```
type: short summary
```

- Types: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`.
- Summary: imperative mood ("add", not "added"), under 50 characters, no period at the end.
- Body: only when the summary cannot explain the change. Blank line after the subject, then explain **why** the change was made, not what the diff already shows.
- One logical change per commit. Split unrelated changes into separate commits.
- Reference the issue or ticket when there is one: `fix: prevent empty cart crash (#123)`.

Example:

```
fix: prevent null pointer on empty cart

Cart total crashed when the cart had zero items.
Added a guard before calculating the total.
```

Derive the message from the staged diff, not from the chat history alone.

## 5. Commit and report

```bash
git commit -m "<subject>" -m "<body>"
```

- Let the pre-commit hook (`lint-staged`) run. Never use `--no-verify` unless the user asks.
- Do not push, open a PR, amend, or force anything unless the user asks.
- After committing, report the branch name, the commit subject, and the files committed. Do not summarize the code changes unless the user asks.

If the commit fails, fix the cause (hook, conflict, wrong files) and retry. Do not hide the failure.
