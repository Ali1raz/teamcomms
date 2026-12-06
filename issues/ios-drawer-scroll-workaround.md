# iOS drawer scroll workaround

## Problem

`layouts/glass/slots/sidebar.tsx` hides the scrollbar on the mobile drawer with
`[scrollbar-width:none]` because scrolling was "interrupted on iOS" for an
unknown reason. The comment that excused the workaround is gone; the workaround
stays.

## Why it matters

The scrollbar is a usability affordance. Hiding it masks an unresolved layout
bug and makes long navigation lists harder to scroll.

## Location

- `layouts/glass/slots/sidebar.tsx` — `Drawer.Popup` className

## Fix

Reproduce the iOS interruption on a real device, find the cause (likely the
negative margin/bleed interaction with the drawer viewport), and remove the
scrollbar hiding. If the cause cannot be found, replace it with a supported
overlay-scrollbar approach and record the constraint in an ADR.
