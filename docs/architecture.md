# Architecture

One binary serves pages, streams answers and runs upkeep. A second process of the same binary sends email. Everything is stored in one Postgres database.

```mermaid
flowchart LR
    B[Browser] -- pages, commands --> H[Handlers]
    B -- events --> E[Event stream]
    H --> A[Actions]
    A -- starts --> W[Answer writer]
    W -- request --> P[(Model provider)]
    W -- text and events --> D[(Postgres)]
    A --> D
    D --> E
    W -. wakes .-> E
    D --> Q[Queue worker] --> M[(Email)]
```

## An answer, step by step

1. `POST /c/{uid}/messages` stores the question, reserves money and creates an empty answer in one transaction, then starts a writer that no longer depends on the request.
2. The writer reads the provider's stream. Every 33 ms it appends the text to the message and adds an event with the next number of this chat, both in one transaction.
3. `/c/{uid}/events?after=N` sends every event after N and waits for more. A dropped connection continues from its last number. If those events are already pruned, it sends `reset` and the browser reads the page again.
4. A page carries the number of the last event it includes. The browser skips events up to that number, so text never appears twice.
5. At the end the writer settles the bill and closes the message. The `recover-answers` tick closes answers that no writer owns, which happens after a restart, and bills the text they already have.

A question sent again after a lost reply keeps its `client_id`, so it is asked and billed once.

## Questions in line and drafts

A question asked while an answer is being written goes to `queued_questions` as it was asked. When an answer ends, its writer sends the next one: the row is deleted and the message is added in one transaction, so a question is never lost and never asked twice. The `send-queued-questions` tick does the same for what a restart left behind. A server that is closing begins nothing new. The chat has one line for everybody, and each person sees only their own part of it: the journal says `queue`, and every reader gets their own questions instead of this event.

The line stands still after an answer that failed, was stopped or was cut. A question that was refused (`held`) stops the line of its author alone, until they go on.

`drafts` holds what is typed and not sent. The browser keeps it first, in `localStorage`, and sends it 1.5 s after the last letter, at least every 10 s. A version guards it: when another device was first, the server gives its text back and `lib/drafts.ts` puts the two together. The words of a question stay in the draft until the server has the question. Signing out sends what is left and wipes the browser, and so does another person who signs in.

## Branches

A message knows its parent. Editing a question or asking again adds a sibling, and `chats.head_id` points at the end of the branch on screen. Nothing is overwritten.

## Comparisons

Two or three models can answer one question at once. Their answers are siblings with the same `messages.comparison_id` and a `place` each; `comparisons.picked_id` is the one the chat goes on with, the first until the person chooses. The versions of a message leave the unchosen ones out, and a page brings them in `beside`.

- The money for all of them is weighed before the first one starts, so either all answer or none.
- Compared answers only look things up: what one of them made or sent would be made or sent several times.
- Each stops and fails alone. A model silent for `COMPARISON_PATIENCE` seconds is dropped for free, and no other model stands in for it.
- The title and the summary of the chat are made once, after the last answer.
- The questions in line wait for the choice: the next one goes to the answer the person takes.
- The small model looks for the differences only when somebody opens them. The result is kept with the numbers of the answers, so another try of one answer makes it look again.

## Long chats

When what the model reads grows over about 48,000 tokens, the small model sums up its beginning after the answer. `summaries` holds the text under the last message it covers, so another branch has its own. The person still sees every message and a line with the summary; the model gets the summary, the last messages, and a tool to read the exact old words. What does not fit the window of the model is left out with a note to it.

The model also learns what stood behind its earlier answers. `actions/traces.rs` adds a note before the next question: the steps with short results, the ids of what was made and the pages behind the answer. Such a note is the same at every later question, because providers read a history that did not change from their cache for a tenth of the price. So nothing that changes with time, like a clock or a setting, may stand in the history.

The owner can correct the summary (`handlers/summaries.rs`).

## Load

One process writes one SQLite file. Measured on 2026-12-27 on a busy desktop with the fake provider (a word every 6 ms): 40 long answers at once all finished, the first word came after 2.7 s in the middle case and 5 s at worst, against 0.8 s for one answer alone. The next step up is a larger `FLUSH_EVERY`, because every piece of text is a transaction.

## Files and exports

Reading a PDF or an office file, drawing its scanned pages, making a PDF and writing Word or Excel is work on what strangers and models wrote. `support/jobs.rs` runs each such job as `chat job …`, a process of its own without secrets: 20 seconds, 256 MB, two at once, and it gives way to the server. A page has no limit of memory of its own, because its photographs need more. A file that was not read is kept and marked `no_text`. The limits come from `nice` and `prlimit`, which the image already has. macOS has no `prlimit`, so there a job has every limit but the one of memory.

## Money

- Amounts are whole nano-dollars, prices whole pico-dollars per token.
- A person has one plan for all their workspaces: a trial given once, a paid subscription, or a gift from an admin. Each holds a quota in dollars of our prices, a size for files and a number of loops, all set in the admin area. Plans do not differ in models. The size holds everything kept for the person: files, also deleted ones until they are erased, versions of documents and messages brought from another service. An address of a closed account, kept as a hash, gets no second trial.
- Our price is the cost times the markup of that kind of work: chats and loops, pictures, video, hearing, reading aloud, music, search, computers. `markups` holds them in thousandths and the admin area changes them. Every `usage_calls` row keeps the markup of its moment, so a new one never touches what is already spent. `cost_nano` and `hold_nano` are always at cost, and so are the day limit and the limits of loops; `budgets::room` turns what the plan has left into cost.
- `ai_models.featured` marks the models the admin opened, and people reach no others. The check of providers adds the rest of OpenRouter closed, so the admin opens one with a switch: only models paid by tokens alone, because an answer is billed by our list of prices, not by the bill of the reseller. From the open ones a person chooses their own in the settings: `model_picks` for the list in the chat, `model_choices` for tasks and the first model of new chats.
- There is no gateway such as Bifrost or LiteLLM between us and the providers. Checked on 2026-12-28: Bifrost passes only chat and embeddings to OpenRouter, and our pictures, video and voice go through it. Prices, limits and the choice of models live here anyway. If one is ever needed for text, connect it as an "OpenAI-compatible" provider.
- Own keys are switched off for everybody by `platform.own_keys_open`: the pages and requests answer 404, and saved keys wait unused. When they are on, an own key goes first when it fits the model. That spending is `funding = 'own_key'`, does not touch the plan, and stops at the person's own monthly limit.
- The platform's day limit applies to everything paid with our keys. The tightest limit counts.
- `PAYMENTS` names who sells plans in an installation, `paddle` or `bepaid`. `actions/payments.rs` holds what they have in common: each gateway asks its service and turns its letters into `News`, and `payments/ledger.rs` alone writes subscriptions and payments. A new gateway is a variant of `Gateway` and one file beside `paddle.rs`. A subscription stays with the gateway it was bought through (`subscriptions.source`), so both keep hearing letters after a switch.
- Prices of plans are in the currency of the gateway: dollars for Paddle, Belarusian rubles for bePaid. Quotas, costs and `payments` stay in dollars, by `platform.rate_permille`; until the admin writes that rate, bePaid sells nothing. bePaid names neither its fee nor the VAT, so both are counted from the numbers in the admin area.
- bePaid cannot change a plan, renew a cancelled one or show a page with the card (`Gateway::abilities`). A person buys the new plan at the full price, and it works at once. The one bought later always stays; the other goes to `former_subscriptions`, never becomes current again and is cancelled, every hour until the service confirms. A cancelled one works until the paid time is over, one that bePaid stopped asking money for works for the seven days of grace, and `payments::close_finished` closes it.
- The signed letters of the service (`/webhooks/paddle`, `/webhooks/bepaid`) are the only source of truth about a subscription; an older letter never undoes a newer one about the same subscription. An unpaid renewal keeps the plan for seven days with what is left of the old period, and the new volume comes with the money. A larger plan in the middle of a period is paid for the rest of it and adds that part of the volume; a smaller one returns no money and leaves the paid volume until the next payment (`subscriptions.shift_nano`). Refunds and disputes are rows of `payments` below zero.
- A computer is written down like a model: `usage_calls` of the kind `computer`, seconds at `platform.computer_hour_nano`, which is the dearest hour of a Sprite. Fly tells the real sum for whole hours only, and Spending shows it.
- Profit is what the payment service paid out minus everything: models with the fee of their provider, computers, trials, gifts and the monthly bills typed in there. A list of bills holds from its month on.
- `plans::check_prices` refuses to save a plan that loses money when its whole quota goes to the work with the smallest markup, its disk is full and VAT is inside the price. Hidden plans are gifts and are not checked.
- A request cut off by a restart was already sent, so the service pays its held cost as `house` and the person does not.
- A used-up plan does not stop a chat: the model with the job "free" answers, and its spare when it is silent (`actions/free.rs`). The page names it before sending and then sends `free: true`. The paid way is tried first and only its 402 leads there. The chat keeps the model the person chose, so it answers again after a renewal.
- A free answer costs nothing: no title, no summary, no search by meaning, no paid tools. It needs the consent of the person, because free models learn from what they get, so there are none in chats with other people.
- OpenRouter limits free requests for the whole account: 20 a minute and 1000 a day, or 50 a day until ten credits were bought. So a person gets `platform.free_answers` a day, and an answer takes at most four steps.
- Before a request the possible cost is held, and `max_tokens` is what the money left can pay for. One answer takes at most a third of it, so parallel chats fit the limit together.
- The sound of an answer is kept for 30 days in `speeches`, one file per part, model and voice, so hearing it again asks nobody and costs nothing. `forget-old-speech` removes the old ones and those of deleted answers.
- `usage_calls` has one row per provider request and `usage_entries` one row per meter with the price of that moment. Plans are counted from these rows, and deleting a chat does not remove them.
- An answer that ended before the provider reported its usage is billed by an estimate and marked `estimated`.

## Who sees what

Every chat is looked up through the signed-in person and their current workspace; a foreign chat is 404, not 403. Customers sign in through Clerk: the browser gets a short token there, `POST /login` checks its signature and opens our own session. A webhook ends that session when Clerk ends its one. The phone app opens pages of the site through `GET /enter?to=/path` with its own Clerk token, which opens the same kind of session. Admins live in another table with their own password, session and pages under `/admin`; customer pages carry no prices and do not mention it.

A guest at `/t/{token}` can go on with the chat in a copy of their own. `actions/guests.rs` builds the page of a guest and the copy from the same `Shown`, so the copy cannot hold more than the page showed: no hidden files, steps, prompts, summaries or notes. A new field of a message stays inside until somebody puts it into `Shown`.

- The files of the copy are new files of the guest, paid from their space. An id of the owner would open the file of the owner. The owner cannot open the copy, and closing the link does not take it away.
- The words in it are of another person. The chat is `strange`, its messages and files are `taken`: they do not feed the memory or the search by meaning, and an address written in them does not count as one the person gave (`Desk::may_open`). A chat started from the copy keeps all this.

## What went wrong

`ratings` holds whether an answer was good, one mark per person and answer. `crashes` holds pages that broke in a browser: the page, the kind of the error without its message, the place in our code, and never the person or the chat. The first page of the admin area shows both.

## The border of a folder

What a model learns in a folder stays there. `actions/folders.rs` holds the rules, and `docs/research/08-folder-memory.md` the reasons.

- A folder has its own memory, `folders.memory`. "Remember this" in its chats writes there and nowhere else. The memory for all chats is also seen inside unless `sees_common` is off.
- A model finds past chats and files only on its own side: `Shelf::Inside` in a folder, `Shelf::Common` outside of any. The person's own search is `Shelf::Everything`.
- The address of a file or an artifact does not open the border. Tools take both through `Desk::file` and `Desk::artifact`, never straight from the library.
- `apart` marks chats, files and artifacts that came from a folder which is gone or which they were taken out of. Other chats do not look into them until the person moves the chat by hand.
- A task ordered in a folder works in that folder. A guest of a shared chat neither sees the memory of its folder nor carries anything into their own.

A new tool that reads something of the person has to ask the same question: from which side of the border does it look?

`search_folder` finds by meaning and by the very words, because a number of a bill or a surname has no meaning. The words are looked for only in the files that have already passed the border.

## Editors

Editors take the whole screen, and their first button leads out. `components/studio.tsx` is their frame: tools to the left, settings to the right, versions or the track below. A page is edited over its chat (`/c/{chat}?artifact={uid}`), so the chat stands beside it and keeps its state; without a wide screen the same view is a page of its own, `/a/{uid}`.

A question asked there carries `pointed`: the open artifact and the selected element, words or lines. The server checks access and keeps it with the message, and the model gets it after the words of the question. What was changed by hand is saved as a version before the question goes, because the model reads the saved version.

## News

`notices` holds what happened without the person looking: a loop brought news, somebody wrote, a decision is needed. The bell in the menu is there only while such a notice is open. Opening the page a notice leads to reads it; one that needs a decision stays until the decision is made.

A person hears that an answer is ready when they waited for half a minute or longer, nothing more of theirs is on its way in this chat, and the chat is on none of their screens. `Live` knows the open pages by their event streams, and a page says when it is hidden (`PUT /c/{uid}/attention`).

## Tasks by schedule

`loops` are the tasks in the settings, `loop_runs` what they did. `loops.chat_id` is a hidden chat without messages: the pattern that gives every run its folder, its border and `strange`.

- Two failed runs in a row turn a task off, but a failure of the service (the provider, its limit or key, the daily limit, a fault of ours) is not counted. A provider that sends nothing for `LOOP_PATIENCE` seconds ends the run.
- The clock starts tasks only while fewer than `LOOPS_AT_ONCE` runs work. The others keep their time and start when a place is free. A run that waits for a decision of its person takes no place.
- Every run writes in a chat of its own (`loop_runs.chat_id`), which is hidden (`kind = 'loop'`) until there is something to read. A result, or a question the run cannot go on without, turns it into an ordinary chat (`loops::reveal`), and the notice leads there. A run that brought nothing new or failed takes its chat to the trash.
- Of the results of one task only the newest stays in the list of chats. The older ones go to the archive, unread ones too, unless the person wrote in them, pinned or shared them. The history of the task leads to all of them.
- A run started by hand is shown at once and always brings the whole result: only a hidden one is told the previous result and may answer `NOTHING_NEW`. Starting a task that already works by schedule leads to that run.
- The first question of such a chat holds only the title of the task, and pages show the time and the way to the task there. Its words are in `messages.prompt`, which only models read, so search, exports, guests and links never show them.
- What a task may cost in a month counts only the answers of its runs, not what the person asked under them.
- With "only if something changed", a run whose last result came only from pages reads these pages first (`pages_are_the_same`). When none has changed, it ends without asking a model.

## Installed app

The site can be installed: `/manifest.webmanifest` describes it and `public/sw.js` is its worker. The worker takes pages from the server first and saves the last look of chats, loops, the library and the archive. Without the internet, or while the server restarts, it shows the saved copy, and `props.saved_at` tells the page to say so. Signing out deletes the copies. Built files are saved by name and never asked for twice. `POST /share` never reaches the server: the worker keeps what another app shared, and the new chat takes it. `node scripts/icons.mjs` draws the icons.

## 120 Hz

The main thread has 8.3 ms per frame. Finished Markdown blocks are kept and only the last one is parsed again, code is coloured in a worker, events are applied once per frame, and the rest of the page does not render while an answer grows. `tests/browser/frames.mjs` measures it.
