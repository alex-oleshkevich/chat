---
name: admin-style
description: The look of the admin area (resources/js/pages/Admin and admin-layout.tsx) - its tables, figures, charts, forms and warnings for the people who run the service. Use before adding or changing any admin page, together with designing-screens.
---

# The Look of the Admin Area

A working place for the few who run the service: dense, exact, no decoration. It has the tokens, text and controls of `web-style`, so read that and `designing-screens` first. Here is only what differs.

## What differs from the website

| | Website | Admin |
|---|---|---|
| Layout | `AppLayout` with `Bar` | `AdminLayout` with `AdminHead` |
| Name of the page | 15 in the bar | `text-xl font-semibold`, scrolls with the page |
| Width | a narrow column | up to `max-w-6xl`, forms `max-w-3xl` |
| Main form of content | text and cards | tables and figures |
| Money | percent of the plan, a sum only for a price or for the person's own keys | always, exact, `money()` |
| Models and providers | plain words on what they are good for | their real names and prices |

Never show a page or a part of the admin area to a customer, and never reuse a customer page here with a flag.

## Page

1. `Head` and `AdminHead` with the name, and beside it the one action of the page (`Button size="sm"`).
2. What needs attention now, if anything does: `role="alert"`, `rounded-2xl bg-destructive-soft px-5 py-4 text-destructive`, an icon and a list of what is wrong and where. Nothing when all is well, not "all is well".
3. Figures, then the chart, then tables.
4. Sections are divided by `gap-12` or `mt-10`, with `SectionHead`. No cards around them.

## Figures

A row of `dl` in one frame: `grid grid-cols-2 overflow-hidden rounded-2xl border lg:grid-cols-4`. A figure is a name of 13 in grey, a value of 26 semibold `tabular-nums`, and one grey line that gives it a meaning, such as the change to last month. At most four in a row. A number without something to compare it with says so.

## Tables

- `components/ui/table.tsx`. Rows are divided by lines, heads are grey and not bold. No stripes and no frame.
- The first column is the name with `font-medium`, and a grey line of 13 under it. It has `ps-0`, the last column `pe-0`.
- Money and counts stand at the end with `text-end tabular-nums`.
- The whole row opens the thing: one `Link` with `after:absolute after:inset-0` in a row with `relative`.
- A state is a `Pill` beside the name, only when it is not the usual one: Blocked, Hidden, Failed.
- Search and sorting stand over the table, on the right of its name, and live in the address. A long list has Previous and Next.
- On a phone the table scrolls to the side by itself. The page never does.

## Charts

Bars of `bg-brand` from 0, `rounded-t-[4px]`, the highest value and 0 at the side, the exact value under the mouse and for a screen reader in `sr-only`. Several kinds take `--series-1` to `--series-6` in order, with a legend. One measure at a time, chosen with `Segments`. No pies.

## Changing things

- A switch works at once. A number is an outline button with the value on it that opens `LimitDialog`.
- What changes money, access or a plan of a person says for whom and since when, and asks with `Confirm`.
- A key or a password is never shown again after it was saved. Show the last letters.
- An error of a provider is shown in its own words, with the name of the provider.

## Before it is done

1. `npm run types:check` and `npm run check`.
2. Look at it with no data, with one row and with a long name and a large sum, 1440 and 390 wide, light and dark, in Russian.
3. `pages/Admin/Overview.tsx` is the example of figures and a chart, `pages/Admin/Accounts.tsx` of a table with search.
