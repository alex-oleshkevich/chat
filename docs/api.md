# API for apps

Base address: `https://chat.aresa.me/api/v1`. Everything is JSON, except files, sound and the event stream.

## Signing in

The app signs a person in with the Clerk SDK of its platform and sends the token of the session with every request:

```
Authorization: Bearer <token from getToken()>
```

The token lives for a minute, so take a fresh one before each request. A token made for the website is refused here. The first request of a new person makes their account. `401` means: sign in again.

Errors look like `{ "message": "…" }` in the person's language. `402` means the plan is used up, `422` that something in the request is wrong, `429` that there were too many requests.

## First screen

| Request | Gives |
|---|---|
| `GET /me` | person, workspace, plan with the used percent, `over` (nothing more can be paid from it) and `free` (`model`, `agreed`, `left` today: a free model may go on instead, `null` when there is none), models for the chat (`shown` stands in the short list of the person, `main` is the one new chats start with, `answer_percent` is the part of the plan an ordinary answer takes, `null` when their own key pays), whether the voice works, `internet`: research is possible, `own_keys_open`: people may add their own keys |
| `PUT /picker/{model id}` | `{ "shown": true }` puts a model into the short list, `false` takes it out |
| `PUT /consent` | `{ "free": true }`: free models may keep what the person writes and learn from it. Ask the person first |
| `PUT /choices/chat` | `{ "model_id": 5 }` makes a model the main one, `null` leaves none |
| `GET /chats` | chats (`under` is the uid of the chat a fork stands under, `null` when it stands alone), folders, `news`: the links of notices nobody has opened yet |
| `GET /chats/older?before=<ms>&folder=<id>` | the next chats of a list |

## Chats

| Request | What it does |
|---|---|
| `POST /chats` | begins a chat: `client_id`, `content`, `files`, `model_id`, `web`, `folder_id`, `skill`, `aloud`, `depth` (`usual`, `think` or `research`), `temporary` (stays out of every list and goes a day after the last message), `compare` with the ids of two or three models that answer together, and `free` (the person knows that a free model answers when the plan is used up; without it that is `402`, and chats with other people never go on for free). Gives `{ "uid" }` |
| `GET /chats/{uid}` | title, model, role of the person, `task` (the uid of the task by schedule whose result this is), `origin` and `forks`, see [New chats from an answer](#new-chats-from-an-answer) |
| `PATCH /chats/{uid}` | `title`, `pinned`, `archived`, `folder_id` (0 takes it out), `model_id`, `connections`, `temporary` (`false` keeps the chat), `compare` (empty switches the comparison off) |
| `DELETE /chats/{uid}`, `POST /chats/{uid}/restore` | to the trash and back, a temporary chat is gone for good |
| `GET /chats/{uid}/messages?before=<id>&until=<id>` | messages of the open branch, `beside` with the other answers of its comparisons, `has_more`, `cursor`. With `until` it gives everything back to that message at once |
| `GET /chats/{uid}/search?q=<words>` | the places of the open branch with these words: `id`, `text`, `created_at`. The words in `text` stand between `\u0002` and `\u0003`. Without `q` it gives every question |
| `POST /chats/{uid}/messages` | asks: the same fields, `replaces` with the id of an edited question, and `pointed` with what the person has open: `{ "artifact", "name", "place", "html", "words" }`, where an empty `name` means the whole artifact |
| `POST /chats/{uid}/messages/{id}/answers` | another answer to the same question: `model_id`, `free`. Without a `model_id` a compared answer is written again in its place |
| `PUT /chats/{uid}/messages/{id}/open` | opens another version |
| `DELETE /chats/{uid}/answer` | stops the answer. `?id=` stops one of several |
| `PUT /chats/{uid}/comparisons/{id}` | the person chose `answer_id`, and the chat goes on with it |
| `POST /chats/{uid}/comparisons/{id}/differences` | where the answers differ: `answers` with their ids and `rows` of `{ "about", "said": [{ "words", "quote" }], "odd" }`, where `odd` is the number of the answer that stands alone, or 0 |
| `PUT /chats/{uid}/messages/{id}/rating` | `good` and, for a bad answer, a `reason`: `wrong`, `missed` or `long`. `DELETE` takes it back. The message carries it as `rating` |
| `PUT /chats/{uid}/messages/{id}/summary` | `text`: the owner corrects what the model knows of the beginning of a long chat |
| `PUT /chats/{uid}/messages/{id}/steps/{call}` | yes or no to an action that waits |
| `GET /chats/{uid}/messages/{id}/sources/{number}` | the text of a source |
| `GET /chats/{uid}/messages/{id}/download?format=` | the answer as a file: `pdf`, `docx` or `md`, with the sources it names at the end |

### Several models at once

A question with `compare` is answered by two or three models together. It takes the sum of their `answer_percent` from the plan, so show that before it is sent: `< 1` for less than one percent, and nothing when it is `null`.

A compared answer has `comparison`: `{ "id", "place", "picked_id", "decided" }`. Until the person decides, the chat goes on with `picked_id`, which is the first answer. When `free` is sent and the plan is used up, one free model answers instead of all of them.

### New chats from an answer

The owner of a chat can go on from any answer that is not being written in a new chat. A temporary chat is refused with `422`, and `409` means that the answer is not ready yet.

| Request | What it does |
|---|---|
| `POST /chats/{uid}/messages/{id}/forks` | copies the messages up to this one into a new chat |

It needs a `client_id` and gives `{ "uid" }`. The same `client_id` gives the same chat, so keep it until the reply has come and send it again after a lost connection: no second chat is made.

The new chat has `origin`: `{ "uid", "title", "message_id", "copied_until" }`, `null` in other chats. `uid`, `title` and `message_id` lead to the answer it came from and are `null` when the old chat is gone. `copied_until` is the last copied message. It is `null` in an old chat that began without them. The old chat has `forks`: a list of `{ "message_id", "uid", "title" }` with the chats this person started from its answers. In `GET /chats` such a chat is `forked`.

### Deep research

A question with `"depth": "research"` starts a long search: one model searches, the model of the chat writes the report. One person has one research at a time, and it never waits in line.

| Request | What it does |
|---|---|
| `GET /research/offer?chat=<uid>&letters=<length>&files=<uid,uid>&model_id=<writes>&researcher_id=<searches>` | what the window before the start shows: `sizes` (`short`, `usual`, `detailed`) with three `shares` in thousandths of the plan, three `minutes`, the number of `parts` and a `refusal` when the money is short; the `size` to begin with; `model_id` and `models` that can search; `busy` when nothing can start now |
| `POST /research/plan` | `{ "chat", "content", "temporary" }`. Gives `{ "parts", "assumptions" }` to change before the start. Not required |
| `POST /chats/{uid}/messages/{id}/report` | ends the search and asks for the report now |

The question, or another answer to it, carries what was chosen: `"research": { "size", "money", "time", "model_id", "share", "plan" }`. `money` and `time` are `less`, `usual` or `more`, and `share` is the number the person saw. It is a ceiling: the research never takes more. `409` with a message means that the price has grown meanwhile, so show the window again.

Another answer to a research also takes `client_id`, so pressing twice begins once, and `continues` with the id of an earlier report to go on from what it had found.

An answer to such a question has `research`: `state` (`searching`, `writing`, `done`, `stopped`, `failed`), `size`, `incomplete` when the search ended early, `part` that was finished last and the number of `parts`. A link in the report may be opened only when its address is among the `sources`; show any other as plain text, a bare address and a link inside a diagram too.

### Questions in line

While an answer is being written, further questions wait on the server and go out one by one, with every app closed.

| Request | What it does |
|---|---|
| `GET /chats/{uid}/queue` | the questions of this person that wait here |
| `POST /chats/{uid}/queue` | adds one: the same fields as a question, except `replaces`. When nothing is being answered it goes out at once. `?paused=true` keeps it until the person goes on |
| `PUT /chats/{uid}/queue` | goes on after a pause. `model_id`, `web` and `free`, when given, are used for all that wait |
| `DELETE /chats/{uid}/queue/{client_id}` | takes one out. `404` means it has gone to the chat already, so to edit a question take it out first and then add it again |

`GET`, `POST` and `PUT` give the line:

```
{ "questions": […], "paused": false, "reason": null, "status": null, "others": 0 }
```

A question has the fields it was asked with, `files` and `skill` as cards, and `created_at`. The line is `paused` after an answer that failed, was stopped or was cut, until another one ends well or the person goes on. After several models answered together it is paused until the person chooses an answer. It is also paused when a question was refused: then `reason` says why in the person's language and `status` is the code, `402` for a used up plan. `others` counts the questions of other people in a shared chat; their words are never shown.

### Drafts

What is typed and not sent is the same on every device.

| Request | What it does |
|---|---|
| `GET /drafts/{place}` | `{ "content", "version" }`. The place is the `uid` of a chat, or `new:<folder id>` for a chat that is not begun, `new:0` without a folder. A temporary chat has no draft here |
| `PUT /drafts/{place}` | `{ "content", "version" }` with the version the words were written over. An empty text removes the draft, and the spaces around a text are dropped |

`PUT` always gives the draft as it stands. When its `content` is not what was sent, spaces around it aside, another device was first and nothing was saved: put the two texts together and send the result with the new `version`. Send it a second or two after the last letter and not on every one.

`GET /drafts/{place}/questions/{client_id}` gives `{ "taken" }`: whether a question sent from this place has arrived. An app that was closed while it was sending asks this before it shows the words again.

`client_id` is made by the app, 8 to 64 letters. Sending the same one again does not ask twice, so a request may be repeated after a lost connection.

## Live events

`GET /chats/{uid}/events?after=<cursor>` is a stream of server-sent events. Begin with `cursor` from the messages. After a break continue with the header `Last-Event-ID`.

| Event | Meaning |
|---|---|
| `chat` | a change, by its `type`: `message` (whole message), `delta` (more words), `thinking`, `step` (a tool), `draft` (a piece of an artifact being written), `head` (the open branch), `title` |
| `people` | who is in the chat and who is typing |
| `queue` | the line of this person, in the form above. It comes first after connecting and then on every change |
| `reset` | the cursor is too old, read the messages again |
| `gone` | the person has no access any more |

A message with a `summary` is where a long chat was folded: the model goes on with this text instead of the messages above it.

A person is called back by a notice when an answer took half a minute or longer and the chat is on none of their screens. An open stream counts as a screen. An app that goes to the background closes the stream, or adds `&tab=<name>` to its address and sends `PUT /chats/{uid}/attention` with `{ "tab": "<name>", "away": true }`, and `false` when it is back.

The types of messages and events are in `resources/js/types.ts` and `resources/js/lib/chat.ts`; the website uses the same ones.

## Cards

A step with the `tool` `show_card` and the `status` `done` holds a card in `detail.card`: an object with the field `card` that names its kind, such as `recipe` or `weather`, and the data of that kind. All kinds and their fields are in `resources/js/components/cards/types.ts`. The website shows cards under the words of the answer. An app that does not know a kind may skip it. The picture of a `video` card is at `/cards/video/{id}` on the website.

## Voice

| Request | What it does |
|---|---|
| `POST /voice` | form field `audio`, up to 5 MB. Gives `{ "text" }` |
| `POST /chats/{uid}/messages/{id}/voice` | `{ "part": 0 }`. Gives `{ "sound", "parts", "letters" }`, where `sound` is a data address and `letters` says how long every part is. A part that was heard is kept for 30 days and costs nothing again. `null` means the part is still being written, ask again |

## Files and artifacts

| Request | What it does |
|---|---|
| `POST /files` | form field `file`, up to 50 MB. Gives the card with its `uid` |
| `GET /files/{uid}` | the file; `?small=true` for a small picture, `?download=true` to save |
| `GET /library?q=&kind=&starred=&page=` | everything made and uploaded |
| `GET /artifacts/{uid}` | the artifact, its versions and comments |
| `GET /artifacts/{uid}/raw`, `/download?format=` | the page itself, or a file |
| `PATCH /artifacts/{uid}`, `POST /artifacts/{uid}/versions`, `DELETE /artifacts/{uid}` | change it |

## The rest

`PUT /timezone` (`{ "timezone": "Europe/Warsaw" }`, so tasks made in a chat run by the clock of the person), `GET /search?q=`, `GET /skills`, `GET /connections` (`logo` is the address of a picture: `/services/…` is on the website, `/connections/{uid}/logo` is here and may answer 404), `GET /loops`, `PUT /loops/{uid}/state`, `GET /inbox`, `PUT /inbox` (read all, or with `?about=/c/{uid}` only what is about one page), `PUT /inbox/{id}` (done), `GET` and `PUT /wishes` (which notices come to the devices: `answer`, `ask`, `loop`, `money`, `team`, then `show_text`, `quiet_from`, `quiet_to`, `timezone`), `POST` and `DELETE /phones` (`token`, the registration token of Firebase), `POST /folders` (`name`, `instructions`, `chat`; gives `{ "id" }`), `PUT` and `DELETE /folders/{id}`, `GET /folders/{id}/memory`, `GET /folders/{id}/files`, `PUT` and `DELETE /folders/{id}/files/{uid}`.

The memory of a folder is `{ "text", "sees_common", "updated_at" }`, where `sees_common` lets its chats also know the memory for all chats. To change it, send `memory`, `sees_common` and `memory_at` (the `updated_at` you have read) with `PUT /folders/{id}`. Without `memory_at` the memory stays as it is. If a chat has added a line since then, the answer is 422 with an error in `memory`.

## Only on the website for now

Making and editing tasks, inviting people and sharing links, memory, photo and video editing, connecting services, plans and own keys, and switching between workspaces. The handlers exist in `src/http/handlers`, so a phone app that needs one of them only needs a line in `src/routes/api.rs`.
