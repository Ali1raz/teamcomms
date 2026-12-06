---
name: create-pr
description: "Open a focused pull request in this repo: self-review the diff, run checks, write a conventional title and structured body, push the branch, and create it with gh. Use whenever the user asks to create a PR or pull request."
---

# Create PR

Apply this repo's PR rules whenever the user asks to create a pull request.

related skills:
`create-commit`

## 1. Pre-flight

- Confirm the work is committed: `git status --short` should show nothing that belongs in the PR. If it does, use the `create-commit` skill first.
- Never open a PR from `main`. If the current branch is `main`, stop and ask the user to switch branches.
- Check the base branch is `main`.

## 2. Self-review before asking anyone else

Review the whole diff against the base, not just the last commit:

```bash
git log --oneline main..HEAD
git diff --stat main..HEAD
git diff main..HEAD
```

Check for:

- Debug leftovers: `console.log`, commented-out code, `TODO`/`FIXME` stubs, mock data, `as any`.
- Secrets, `.env*`, keys, build output, `node_modules`, `graphify-out/`.
- Files unrelated to the feature or fix.
- A diff that mixes several unrelated changes: split it into separate PRs instead of shipping one blob.

Fix what you find before continuing. If a fix needs a new commit, follow the `create-commit` skill.

## 3. Run checks

```bash
pnpm check
```

Do not run `pnpm build` or `pnpm typecheck` unless the user asked. If CI needs them, say in the reply which checks were not run.

## 4. Title

Same style as the commit subject:

```
type: short summary
```

- Types: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`.
- Imperative mood, under 50 characters, no period.
- One feature or fix per PR.

## 5. Body

Use this shape, dropping sections that do not apply:

```md
## What

Added dark mode toggle in settings

## Why

Closes #123 — users requested it

## How to test

1. Go to Settings
2. Toggle dark mode
3. Verify theme switches

Closes #123
```

- **What**: what changed, in plain words.
- **Why**: the problem it solves; link the issue with `Closes #123` only when a real issue exists.
- **How to test**: numbered steps a reviewer can follow.
- **Screenshots**: required for UI changes. If none exist yet, write "No screenshot yet" and say what changed on screen. Never invent one.
- Never invent an issue number, test step, or screenshot.

## 6. Push and create

```bash
git push -u origin <branch>
gh pr create --base main --title "<type: short summary>" --body "<body>"
```

- Let hooks and checks run; never use `--no-verify` unless the user asks.
- Do not amend, force-push, or rebase unless the user asks.

## 7. Report

Reply with the PR URL, the title, the base and head branches, and any check that was not run. Do not summarize the code changes unless the user asks.
