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
| `GET /me` | person, workspace, plan with the used percent, models for the chat, whether the voice works, `internet`: research is possible, `own_keys_open`: people may add their own keys |
| `GET /chats` | chats, folders, `news`: the links of notices nobody has opened yet |
| `GET /chats/older?before=<ms>&folder=<id>` | the next chats of a list |

## Chats

| Request | What it does |
|---|---|
| `POST /chats` | begins a chat: `client_id`, `content`, `files`, `model_id`, `web`, `folder_id`, `skill`, `aloud`, `depth` (`usual`, `think` or `research`), `temporary` (stays out of every list and goes a day after the last message). Gives `{ "uid" }` |
| `GET /chats/{uid}` | title, model, role of the person |
| `PATCH /chats/{uid}` | `title`, `pinned`, `archived`, `folder_id` (0 takes it out), `model_id`, `connections`, `temporary` (`false` keeps the chat) |
| `DELETE /chats/{uid}`, `POST /chats/{uid}/restore` | to the trash and back, a temporary chat is gone for good |
| `GET /chats/{uid}/messages?before=<id>` | messages of the open branch, `has_more`, `cursor` |
| `POST /chats/{uid}/messages` | asks: the same fields, `replaces` with the id of an edited question, and `pointed` with what the person has open: `{ "artifact", "name", "place", "html", "words" }`, where an empty `name` means the whole artifact |
| `POST /chats/{uid}/messages/{id}/answers` | another answer to the same question |
| `PUT /chats/{uid}/messages/{id}/open` | opens another version |
| `DELETE /chats/{uid}/answer` | stops the answer |
| `PUT /chats/{uid}/messages/{id}/steps/{call}` | yes or no to an action that waits |
| `GET /chats/{uid}/messages/{id}/sources/{number}` | the text of a source |
| `GET /chats/{uid}/messages/{id}/download?format=` | the answer as a file: `pdf`, `docx` or `md` |

`client_id` is made by the app, 8 to 64 letters. Sending the same one again does not ask twice, so a request may be repeated after a lost connection.

## Live events

`GET /chats/{uid}/events?after=<cursor>` is a stream of server-sent events. Begin with `cursor` from the messages. After a break continue with the header `Last-Event-ID`.

| Event | Meaning |
|---|---|
| `chat` | a change, by its `type`: `message` (whole message), `delta` (more words), `thinking`, `step` (a tool), `draft` (a piece of an artifact being written), `head` (the open branch), `title` |
| `people` | who is in the chat and who is typing |
| `reset` | the cursor is too old, read the messages again |
| `gone` | the person has no access any more |

A message with a `summary` is where a long chat was folded: the model goes on with this text instead of the messages above it.

The types of messages and events are in `resources/js/types.ts` and `resources/js/lib/chat.ts`; the website uses the same ones.

## Cards

A step with the `tool` `show_card` and the `status` `done` holds a card in `detail.card`: an object with the field `card` that names its kind, such as `recipe` or `weather`, and the data of that kind. All kinds and their fields are in `resources/js/components/cards/types.ts`. The website shows cards under the words of the answer. An app that does not know a kind may skip it. The picture of a `video` card is at `/cards/video/{id}` on the website.

## Voice

| Request | What it does |
|---|---|
| `POST /voice` | form field `audio`, up to 5 MB. Gives `{ "text" }` |
| `POST /chats/{uid}/messages/{id}/voice` | `{ "part": 0 }`. Gives `{ "sound", "parts" }`, where `sound` is a data address. `null` means the part is still being written, ask again |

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

`PUT /timezone` (`{ "timezone": "Europe/Warsaw" }`, so tasks made in a chat run by the clock of the person), `GET /search?q=`, `GET /skills`, `GET /connections` (`logo` is the address of a picture: `/services/…` is on the website, `/connections/{uid}/logo` is here and may answer 404), `GET /loops`, `PUT /loops/{uid}/state`, `GET /inbox`, `PUT /inbox` (read all, or with `?about=/c/{uid}` only what is about one page), `PUT /inbox/{id}` (done), `POST` and `DELETE /phones` (`token`, the push token of Expo), `POST /folders` (`name`, `instructions`, `chat`; gives `{ "id" }`), `PUT` and `DELETE /folders/{id}`, `GET /folders/{id}/files`, `PUT` and `DELETE /folders/{id}/files/{uid}`.

## Only on the website for now

Making and editing tasks, inviting people and sharing links, memory, photo and video editing, connecting services, plans and own keys, and switching between workspaces. The handlers exist in `src/http/handlers`, so a phone app that needs one of them only needs a line in `src/routes/api.rs`.
