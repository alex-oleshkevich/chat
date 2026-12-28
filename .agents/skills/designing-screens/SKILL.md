---
name: designing-screens
description: Keeps the screens, dialogs and mockups of this app free of needless text and clutter. Use before adding or changing anything a person sees, such as a page, dialog, form, message, label or hint, and before drawing a mockup.
---

# Designing Screens

A screen holds only what a person needs to choose or press. Everything else hides the main action.

How it looks is in `web-style` for the website, `admin-style` for the admin area and `mobile-style` for the app.

## Text

- No explanation under a clear name. If a name needs one, find a better name.
- Say nothing twice: not what the title, the tab or the row beside it already says.
- One number, not two. Leave out secondary numbers, estimates and limits.
- The only field under a title needs no visible label. Give it an `aria-label`, and a placeholder while it is empty.
- A message says what happened in two or three words and offers Undo when it can: "Chat moved."
- A confirmation says only what is lost and what stays.
- Do not explain on the screen how a feature works inside. That belongs in `docs/`.

## Dialogs

- Several kinds of content go on tabs (`components/ui/tabs.tsx`), not one under another.
- A dialog with long texts is wide: `sm:max-w-2xl`.
- All tabs have one height, so the window does not jump.
- Fields on a hidden tab must still be sent: use `keepMounted` or keep them in state. An error opens the tab it is on.
- Creating asks only for what is needed to begin. The rest is in the settings of the thing.

`components/folder-dialog.tsx` is the example.

## Before showing it

1. Take away every text and number in turn. If a person can still choose and press, leave it out.
2. Remove the translations nobody uses any more from every file in `lang/`.
3. Look at it in the browser, on a wide screen and on a phone, and in Russian, where words are longer.
4. Show the person a picture, for a mockup too. Never draw it with characters.
