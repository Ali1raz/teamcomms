# 0001. Comment policy

- Status: Accepted
- Date: 2026-12-06

## Context

The codebase accumulated comments that repeat the code, point at code that no
longer exists, or excuse a workaround. The repository also uses comments to
record non-obvious decisions, which the team wants to keep near the code.

## Decision

- A comment is allowed only when it records a non-obvious **why**: a decision,
  constraint, race condition, or workaround that the code cannot show.
- Tautology (restates the code), stale comments (reference removed code), and
  excuse comments (normalize a hack) are deleted.
- A hack that an excuse comment protected becomes a file in `issues/` with the
  location and the proposed fix.
- Decisions that affect several files or future work are recorded in
  `docs/adr/`.
- `pnpm check:comments` enforces a ratchet: a file may not gain comments above
  the baseline in `comment-baseline.json`. Adding a comment requires a
  deliberate baseline update via `pnpm comments:update`.

## Consequences

- Existing why-comments stay where they are useful.
- New comments are deliberate and reviewed.
- The baseline only goes down over time; deleting comments never needs an
  update.
