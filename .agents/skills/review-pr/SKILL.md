---
name: review-pr
description: "Review a pull request against correctness, the linked issue, security, tests, style, and dead code. Report findings with exact file:line and a suggested fix, run checks, and recommend a verdict without approving. Use whenever the user asks to review a PR or pull request."
---

# Review PR

Review the pull request the way a careful human reviewer would. Stay read-only: never edit the PR branch, never approve, never post to GitHub unless the user asks.

## 1. Load the PR

From a URL or number, or from the current branch:

```bash
gh pr view <n> --json number,title,body,baseRefName,headRefName,author,files,additions,deletions,changedFiles,commits
gh pr diff <n>
```

Read the diff, not only the final files. Open the surrounding code for context, and check what each change actually does. If the body says `Closes #123`, fetch the issue:

```bash
gh issue view <123>
```

## 2. Run checks and tests

Work on the PR head. If the current branch is not the PR head, `gh pr checkout <n>` — only when `git status --short` is clean; otherwise stop and ask.

```bash
pnpm check
```

If `package.json` has a `test` script, run it. If it does not, say so and treat the missing tests as a finding, not a pass. Do not run `pnpm build` or `pnpm typecheck` unless the user asks (repo rule); state which checks were not run.

## 3. Review in this order

1. **Correctness first.** Does the code do what it claims? Look for logic bugs, off-by-one errors, null/empty states, error paths, race conditions, and unhandled edge cases.
2. **Spec.** Compare against the linked issue or PR description. Does it solve the stated problem, nothing more and nothing less? Flag scope creep and missing acceptance criteria.
3. **Security.** No hardcoded secrets or tokens, no injection risks (SQL, shell, template, prompt), no unsafe input handling, no missing auth/authorization checks.
4. **Tests.** Do tests exist? Do they cover the edge cases above? Do they actually pass? A test that passes when the behavior breaks is a finding.
5. **Style and consistency.** Names, formatting, file layout, and patterns match the repo (see `AGENTS.md`, Biome, existing features).
6. **Dead code and leftovers.** `console.log`, debug prints, commented-out blocks, unused imports, placeholder code, `TODO` stubs, mock data, `as any`.
7. **Size and focus.** Flag a large or unfocused PR: list the unrelated changes and suggest splitting into separate PRs.
8. **Risk.** Mark anything uncertain or high-blast-radius for a human to double-check.

## 4. Write findings

Every finding needs a location, the problem, and a fix. Do not write "this is wrong" without both.

```md
### Blocking

- `path/to/file.ts:42` — <what is wrong and why it matters>
  Fix: <concrete change>

### Non-blocking

- `path/to/file.ts:88` — <improvement>
  Fix: <concrete change>

### Questions / needs human

- `path/to/file.ts:120` — <what you could not verify>
```

Then:

- **Checks**: pass/fail for each command run, plus any check not run and why.
- **Spec**: does it close the linked issue? Anything missing or extra?
- **Verdict**: `Approve` / `Request changes` / `Needs human`. Recommend it; never submit it.

## 5. Rules

- Never auto-approve. Never submit `gh pr review` or `gh pr comment` unless the user asks.
- Never invent a finding, a line number, or a test result. If unsure, put it under Questions.
- Point at the exact `file:line` and suggest the fix.
- Say plainly when the PR is clean; do not pad a review to look thorough.
- Do not summarize the whole PR back to the author. Spend the words on findings.
- don't address the user
- dont add greetings or 'i can do that if you ask' at the end.
