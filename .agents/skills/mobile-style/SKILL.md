---
name: mobile-style
description: The look of the phone and tablet app in mobile/ - its colors, text sizes, rows, sheets, headers, touch sizes and tablet layout. Use before adding or changing anything a person sees in the app, together with designing-screens.
---

# The Look of the App

Calm and native: a grey canvas, white cards with large corners, one blue for the main action of a chat. Read `designing-screens` first, it decides what may stand on a screen. This file decides how it looks.

Everything is built from `mobile/src/components/ui.tsx` and `mobile/src/lib/theme.ts`. Look there before writing a style. No screen has its own colors, fonts or buttons.

## Colors

Take them from `useColors()`, never as a value. Both themes come with it.

| Name | For |
|---|---|
| `canvas` | behind lists, tabs and sheets |
| `background` | behind a conversation |
| `card` | cards, fields, the composer, raised buttons |
| `fill` | a pressed or chosen row, the bubble of a question, a plain button |
| `text`, `muted` | words, and what is said beside them |
| `line`, `edge` | hairlines, the empty part of a bar |
| `primary` | the main button, a toast, Stop |
| `brand` | Send, voice, links, a tick, a switch that is on, news |
| `bad`, `attn`, `good` with `…Soft` | failure, a decision that waits, success. Soft is the back, the plain one is the text |

Blue is for one thing on a screen. A main button of a form or a sheet is `primary` (black), not blue. Charts use `useSeries()`.

## Text

Always `Txt`, never `Text` with a font of its own.

| `size` | Points | For |
|---|---|---|
| `display` | 30 | the name of a tab, the greeting. `weight="bold"` |
| `title` | 20 | the title of a sheet or an empty page. `weight="bold"` |
| `body` | 16 | rows, answers, fields |
| `small` | 14 | the second line of a row, section names, messages |
| `tiny` | 12.5 | the model under an answer, counts, pills |

Geist 400, 500 and 600, JetBrains Mono for code. Weight 500 marks a chosen or new row. Fields have 16 points or more, or an iPhone zooms in.

## Parts

- **Tab**: `PageTitle`, large, on the left, one action on its right.
- **Inside page**: `Header` with the raised round Back, the name in the middle, at most one raised button on the right. More actions go into a sheet behind `EllipsisIcon`.
- **List of actions or choices**: `Card` with `Row`. An icon of 19 on the left, `Line inset={48}` between rows with icons. A tick (`CheckIcon`, `brand`) marks the choice, `ChevronRightIcon` (`muted`) a row that opens a list, `Toggle` something to turn on.
- **Deleting** is a row with `tone="bad"` in a card of its own, the last one.
- **Sheet**: every menu, choice and small form. Never a menu that drops down and never a system alert. The main button is in `footer`. A sheet does not open over another sheet: the content changes, or the first one closes.
- **Several kinds of content in a sheet**: `Segments`, and all parts have one height. A list that is searched keeps its height too.
- **Search**: `SearchField`, the found words in `Marked`.
- **A value on a scale**: `Slider`.
- **Button**: `primary` once per screen, `plain` for the rest, `danger` for deleting. `small` inside a page.
- **IconButton**: 44 on its own, `small` (36 with room around it) in the row under a message. `raised` only when it floats over the page.
- **Empty**: `Nothing` with an icon, a few words and one action.
- **Waiting**: `Waiting` for a page, `busy` on the button that was pressed.
- **Message**: `toast`, with `Undo` when it can be undone. An error goes through `attempt`.

Icons are `lucide-react-native`, the same ones the website uses for the same thing.

## Sizes

- Corners: 28 sheet, 27 composer, 24 button, 20 card and bubble, 14 field and search, 12 row of a list. A round button is half its side.
- Rows are 52 high in cards, 46 in the list of chats. Nothing to press is under 44 with `hitSlop`.
- 16 from the edge of the screen, 12 between cards in a sheet, 22 between messages.
- `float` is the only shadow, for what lies over the page: the composer, raised buttons, the tab bar, the player. What floats over a conversation stands above the foot of the screen, never at a fixed distance, because the queue and the player make the foot higher.
- Edges are `StyleSheet.hairlineWidth`. No borders around cards on the canvas.

## Tablet

`useWide()` is true from 840. The list then stands on the left, sources on the right, a conversation is at most 760 wide and a sheet at most 560. Raised buttons lose their circle in the wide header.

## Words

- Through `t()` with a phrase the website already has. A new one goes into every file of `lang/`.
- Every icon button has a `label`, every field an `accessibilityLabel`.
- What the app cannot do itself opens as a page of the website with `go()`. Do not explain that on the screen.

## Before it is done

1. `npm run types:check` and `npm test` in `mobile/`.
2. Look at it 412 wide and 1180 wide, light and dark, in Russian, with the keyboard open, empty, waiting and failed.
3. Read `components/folder-sheet.tsx`, `components/composer.tsx` and `components/chat-list.tsx` when in doubt. They are the examples.
