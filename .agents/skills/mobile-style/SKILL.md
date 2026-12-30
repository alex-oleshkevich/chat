---
name: mobile-style
description: The look of the Android app for phones and tablets in android/ - its colors, text sizes, rows, sheets, headers, touch sizes and tablet layout. Use before adding or changing anything a person sees in the app, together with designing-screens.
---

# The Look of the App

Calm and native: a grey canvas, white cards with large corners, one blue for the main action of a chat. Read `designing-screens` first, it decides what may stand on a screen. This file decides how it looks.

The app is native: Kotlin and Jetpack Compose. Everything is built from `ui/Parts.kt` and `ui/Theme.kt` under `android/app/src/main/java/me/aresa/chat/`. Look there before writing a style. No screen has its own colors, fonts or buttons.

## Colors

Take them from `colors`, never as a value. Both themes come with it.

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

Blue is for one thing on a screen. A main button of a form or a sheet is `primary` (black), not blue. Charts use `colors.series`.

## Text

Always `Txt`, or `Heading` for the name of a page or a part of it, never `Text` with a font of its own.

| `Size` | Points | For |
|---|---|---|
| `DISPLAY` | 30 | the name of a tab, the greeting. `Weight.BOLD` |
| `TITLE` | 20 | the title of a sheet or an empty page. `Weight.BOLD` |
| `BODY` | 16 | rows, answers, fields |
| `SMALL` | 14 | the second line of a row, section names, messages |
| `TINY` | 12.5 | the model under an answer, counts, pills |

Geist 400, 500 and 600, JetBrains Mono for code. Weight 500 marks a chosen or new row. Sizes are in `sp` and grow with the setting of the phone, so a row has a least height and never a fixed one.

## Parts

- **Tab**: `PageTitle`, large, on the left, one action on its right.
- **Inside page**: `Header` with the raised round Back, the name in the middle, at most one raised button on the right. More actions go into a sheet behind `R.drawable.ellipsis`.
- **List of actions or choices**: `Card` with `ListRow`. An icon of 19 on the left, `Rule(48.dp)` between rows with icons. `Tick` marks the choice, `Onward` a row that opens a list, `Toggle` something to turn on.
- **Deleting** is a row with `color = colors.bad` in a card of its own, the last one.
- **`Sheet`**: every menu, choice and small form. Never a menu that drops down and never a system alert. The main button is in `footer`. A sheet does not open over another sheet: the content changes, or the first one closes.
- **Several kinds of content in a sheet**: `Segments`, and all parts have one height. A list that is searched keeps its height too.
- **Search**: `SearchField`, the found words in `marked()`.
- **A value on a scale**: `Slider`.
- **Button**: `Kind.PRIMARY` once per screen, `PLAIN` for the rest, `DANGER` for deleting. `small` inside a page.
- **IconButton**: 44 on its own, `small` (36 with room around it) in the row under a message. `raised` only when it floats over the page.
- **Empty**: `Nothing` with an icon, a few words and one action.
- **Waiting**: `Waiting` for a page, `busy` on the button that was pressed.
- **Message**: `Toaster.show`, with `Undo` when it can be undone. An error goes through `attempt`.

Icons are Lucide, the same ones the website uses for the same thing. Each is a vector in `res/drawable` under its Lucide name.

## Sizes

- Corners: 28 sheet, 27 composer, 24 button, 20 card and bubble, 14 field and search, 12 row of a list. A round button is half its side.
- Rows are 52 high in cards, 46 in the list of chats. Nothing to press is under 44 with the room around it.
- 16 from the edge of the screen, 12 between cards in a sheet, 22 between messages.
- `Modifier.floating` is the only shadow, for what lies over the page: the composer, raised buttons, the tab bar, the player. What floats over a conversation stands above the foot of the screen, never at a fixed distance, because the queue and the player make the foot higher.
- Edges are hairlines, `Rule`. No borders around cards on the canvas.

## Tablet

`isWide` is true from 840. The list then stands on the left, sources on the right, a conversation is at most 760 wide and a sheet at most 560. Only answers given together go up to 1120, side by side where each has 260. Raised buttons lose their circle in the wide header.

## Words

- Through `t()` with a phrase the website already has. A new one goes into every file of `lang/`.
- Every icon button and every field has a `label`.
- What the app cannot do itself opens as a page of the website with `go()`. Do not explain that on the screen. The app gives such a page its header and Back, on a tablet too, and the website leaves its own out (`isInsideApp`). Every way out of it goes through `Nav.guard`, so an editor of the website can ask about work that is not saved.

## Before it is done

1. `./gradlew :app:testDebugUnitTest :app:lintDebug` in `android/`.
2. Look at it 412 wide and 1180 wide, light and dark, in Russian, with the keyboard open, empty, waiting and failed.
3. Read `ui/FolderSheet.kt`, `ui/Composer.kt` and `ui/ChatList.kt` when in doubt. They are the examples.
