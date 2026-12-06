# Swallowed localStorage errors

## Problem

Draft persistence and optimistic-cache storage calls wrap `localStorage` in
`try/catch` blocks with an empty handler. The `// ignore storage errors`
comments that excused this are gone, but the behavior remains.

## Why it matters

A quota error, disabled storage, or privacy-mode failure is invisible. Drafts
silently stop persisting and users lose typed messages with no signal.

## Locations

- `hooks/use-draft.ts:49`
- `hooks/use-draft.ts:74`
- `hooks/use-draft.ts:82`
- `hooks/use-draft.ts:91`
- `app/(organization)/organizations/[organizationId]/(conversation)/_components/message-input.tsx:135`
- `components/thread-sidebar/threads-form.tsx:158`
- `components/thread-sidebar/threads-form.tsx:267`

## Fix

Route storage failures through one helper that reports the failure once
(for example a toast on write failure and a dev-only warning), instead of an
empty `catch`. Keep the UI working when storage is unavailable.
