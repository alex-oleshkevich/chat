---
name: web-style
description: The look of the website people use (resources/js, without pages/Admin) - its colors, text sizes, layout, controls, dialogs and dark theme. Use before adding or changing anything a customer or a guest sees on the website, together with designing-screens.
---

# The Look of the Website

A white sheet on a grey canvas, black buttons, very little blue. Read `designing-screens` first, it decides what may stand on a screen. This file decides how it looks. The admin area has its own: `admin-style`.

The tokens are in `resources/css/app.css` and the controls in `resources/js/components/ui`. Look there and at `components/*.tsx` before writing a class.

## Colors

Only tokens, never a value or a color of Tailwind such as `gray-200`. Then the dark theme needs nothing.

| Class | For |
|---|---|
| `bg-canvas` | behind the page: the menu, a quiet panel beside a form |
| `bg-background` | the page |
| `bg-card shadow-lift` | what can be pressed or typed in: fields, outline buttons |
| `bg-popover shadow-float` | what lies over the page |
| `bg-accent` | the open row, the track of a choice, code in a line |
| `bg-hover` | under the mouse, on the canvas |
| `text-muted-foreground` | what is said beside the main words |
| `bg-primary` | the one main button |
| `text-brand`, `bg-brand`, `bg-brand-soft` | links in an answer, Send, a switch that is on, news |
| `destructive`, `attn`, `good` with `-soft` | failure, a decision that waits, success |

An edge is a shadow (`shadow-hairline`, `shadow-lift`), a border only divides rows (`divide-y`, `border-b`). Charts take `--series-1` to `--series-6` in this order.

## Text

Geist, `text-sm` (14) for everything by default.

| Classes | For |
|---|---|
| `text-[15px] font-semibold tracking-tight` | the name of the page in `Bar` (`Title`) |
| `text-2xl font-semibold tracking-tight` | the one large heading inside a page: a task, a plan, the result of a payment |
| `text-base font-semibold tracking-tight` | the name of a section (`SectionHead`) |
| `font-medium` | a row, a chosen thing |
| `text-[13px] text-muted-foreground` | the second line |
| `text-xs` | dates and counts in lists |
| `.prose-chat` | answers, 15.5 with a line of 1.65 |

Numbers that change or stand in a column have `tabular-nums`. No capitals for style, no weight over 600.

## Layout

- `AppLayout`: the menu of `w-66` on the canvas, the page as a white sheet with corners of 16. Under `md` the menu is a drawer and the sheet takes the whole screen.
- A page begins with `Bar` (56 high): `Title`, then at most two or three actions on the right.
- Settings and other groups of pages use `Sectioned`. A column of text or fields is `max-w-2xl`.
- An editor takes the whole screen, and its first button is the way out (`EDITORS` in `app-layout.tsx`).
- `px-4` on a phone, `md:px-6` and more on a wide screen. 32 between sections, 12 under their names.

## Controls

- `Button`: `default` once per view, `outline` for the rest, `ghost` in rows and bars, `destructive` for deleting. `brand` only for Send and the landing page.
- `IconButton` always has a `label`. Rarer actions go into `DropdownMenu`.
- Two to five choices are `Segments`, more are `Select`, models are `ModelPicker`. On or off at once is `Switch`, and it needs no Save.
- Kinds of content in a window are `Tabs`.
- `Dialog` has corners of 20 and is `sm:max-w-md`, with long texts `sm:max-w-2xl`. Deleting asks with `Confirm`, or does not ask and offers Undo.
- `Pill` for a state in a row, `Meter` for a share, `Empty` for an empty page, `Spinner` in the button that was pressed.
- A message is `toast` of `sonner`, at the top.
- Corners: `rounded-lg` buttons and fields, `rounded-[10px]` rows, `rounded-2xl` panels, `rounded-3xl` dialogs.
- Icons are `lucide-react`, `size-4`, grey beside words.

## Touch, keyboard and reading aloud

- Everything to press has `pointer-coarse:h-11` or `size-11`. The controls of `ui/` have it already.
- Nothing appears only under the mouse. On a touch screen it is always there.
- `start`, `end`, `ps`, `me` and not `left`, `right`, `pl`, `mr`: the page also reads from the right. Text of people has `dir="auto"`.
- Focus is visible and is never removed.
- Movement is short (100 to 200 ms) and only shows where something came from.

## Before it is done

1. `npm run types:check` and `npm run check`.
2. Look at it 1440 and 390 wide, light and dark, in Russian, empty and failed.
3. `components/folder-dialog.tsx` is the example of a window, `pages/Settings/Memory.tsx` of a page with fields, `pages/Library.tsx` of a list.
