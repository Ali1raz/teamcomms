---
name: delete-comment
description: "Audit comments in a scope, delete tautology/stale/excuse comments, file local issues for protected hacks, record cross-cutting decisions as ADRs, and refresh the comment ratchet. Use for /delete-comment."
disable-model-invocation: true
---

# Delete Comment

Repeat the comment cleanup described in `bugs.md`. Default scope is the current
diff; the caller can pass files, a directory, or "whole app code".

## 1. Gather

List every comment in scope: leading `//`, block `/* */`, trailing `//`, and JSX
`{/* */}`. Skip generated files, `components/ui`, `components/reui`, docs
layouts, and `*.d.ts`.

## 2. Categorize each comment

- **Tautology**: repeats what the code already shows.
- **Stale**: references code or behavior that no longer exists, including
  commented-out code and suppressions for linters the repo no longer runs.
- **Excuse**: lets a hacky implementation stand ("ignore errors", "unknown
  reason, simplest workaround").
- **Decision record**: records a non-obvious why (decision, constraint, race,
  workaround).

## 3. Act

- Tautology / stale: delete the comment.
- Excuse: delete the comment, then write `issues/<slug>.md` with the problem,
  why it matters, exact locations, and the proposed fix.
- Decision record: keep it next to the code. If it affects several files or
  future work, also record it in `docs/adr/NNNN-short-title.md` (Status,
  Context, Decision, Consequences).
- Never delete `biome-ignore` suppressions, `@defaultValue` API docs, license
  headers, attribution, or a constraint the team cannot change.
- Never rewrite code in this pass. Only comments and docs.

## 4. Ratchet

```bash
pnpm comments:update
pnpm check:comments
```

The baseline only goes down for deletions. Adding a comment requires a
deliberate `pnpm comments:update`, and the comment must be a why-comment.

## 5. Report

- Counts per category.
- Comment lines removed and remaining.
- Issues filed and ADRs created.
- Estimated lines shed if every remaining comment were deleted.

Run `pnpm exec biome format --write <changed files>` after bulk deletions.
