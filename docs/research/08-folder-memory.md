# Память с границами: как устроены проекты у других и что делаем мы

Дата исследования: 28 декабря 2026.

**Как читать.** Факты взяты со страниц, открытых в этот день, цитаты даны на языке оригинала. «Не написано» значит, что справка об этом молчит, а не что функции нет. Большинство справок не ставит дату: там, где её нет, действует дата чтения. На живых аккаунтах я поведение не проверял. Жалобы взяты в основном с форума OpenAI, это перекос в сторону ChatGPT. «Наш вывод» означает моё мнение.

Решение пользователя, от которого всё считается: **то, что модель узнала в папке, не попадает в другие папки и в обычные чаты.** Боль: [01-user-pains.md, боль 10](01-user-pains.md), «it doesn't know how to segment itself».

## Главное

1. **Строгая граница наружу есть у ChatGPT в режиме «project-only» и у Open WebUI.** У обоих она закрывает и память, и поиск по прошлым чатам.
2. **У Claude граница с дырой.** Проекты не видят друг друга, но справка прямо говорит, что память проекта может всплыть в чатах вне проектов.
3. **Личную память внутрь пускают почти все, и везде это можно выключить.** Claude, Open WebUI, Perplexity дают переключатель у проекта. ChatGPT в строгом режиме режет в обе стороны, и на это жалуются.
4. **В общий проект личная память участников не попадает** ни у ChatGPT, ни у Perplexity в личных аккаунтах.
5. **Память проекта почти нигде нельзя прочитать.** ChatGPT на вопрос «можно ли увидеть список» отвечает «No». Показывают и дают править Open WebUI и Perplexity.
6. **Что станет с памятью чата при переносе, не объясняет почти никто.** Это место надо сделать понятным самим.

## Сравнение

| Продукт | Видно ли общую память внутри | Выходит ли наружу | Поиск по прошлым чатам | Удаление проекта | Можно ли прочитать память проекта |
|---|---|---|---|---|---|
| ChatGPT, обычный режим | Да | Да, кроме тарифов Enterprise и Edu | В обе стороны | Чаты и инструкции удаляются | Нет |
| ChatGPT, только проект | Нет | Нет | Только внутри проекта | То же | Нет |
| Claude | Да, выключается | **Да, в чаты вне проектов**; в другие проекты нет | Внутри проекта только он сам | Удаляются и чаты, и память | Не написано |
| Open WebUI, обычный режим | Да | Память нет | Ограничение не описано | Память удаляется, даже если чаты оставить | Да, вкладка в окне папки |
| Open WebUI, «Folder only» | Нет | Нет, и поиск снаружи эти чаты не видит | Только внутри папки | То же | Да |
| Perplexity Projects | Да, выключается | Не написано | Не написано | Не написано | Да, как страницы, записи можно удалять |
| Gemini, блокноты | Не написано | Не написано | Не написано | Удаляются источники и чаты | Не написано |
| Mistral Vibe, проекты | О памяти не написано | Не написано | Чаты проекта подключаются отдельной настройкой | Чаты возвращаются в общий список | Не написано |
| LibreChat, проекты | Памяти проекта нет | Не применимо | Память «is not a search over your chat history» | Чаты остаются в истории | Общая память видна и правится |
| Notion, свои агенты | Не написано | Другим агентам не передаётся | Не написано | Не применимо | Да, всем, у кого есть доступ к агенту |
| Microsoft 365 Copilot Notebooks | Отвечает по добавленным материалам, о памяти не написано | Не написано | Не написано | Навсегда | Не написано |

## По каждому

### ChatGPT Projects

Источники: [справка о проектах](https://help.openai.com/en/articles/10169521-projects-in-chatgpt) (обновлена примерно 19.12.2026), [справка о памяти](https://help.openai.com/en/articles/8590148-memory-faq) (примерно 26.12.2026), [запуск, 22.08.2025](https://www.simonwillison.net/2025/Aug/22/project-memory).

- **Только проект.** «Your previously saved memories are not referenced in project chats.» «Chats outside the project cannot reference conversations from the project.»
- **Обычный режим.** Сохранённая память видна. На личных тарифах и Business чаты проекта и остальные чаты видят друг друга; на Enterprise и Edu чаты остаются внутри проекта.
- **Смена режима.** При запуске режим выбирали только при создании. Сейчас его можно менять, но «Changes may take a few hours to take effect». Значит, сведения уже где-то собраны и их приходится вычищать.
- **Перенос чата.** Чат получает инструкции и файлы нового проекта. Что будет с уже запомненным, не написано.
- **Удаление.** «Deleting a project permanently removes its chats and instructions». Файлы из библиотеки остаются.
- **Общий проект.** Всегда «только проект», память участников недоступна. После закрытия доступа режим не возвращается.
- **Управление.** «Can I see a list of my project memories?» «No.»

### Claude Projects

Источники: [проекты](https://support.claude.com/en/articles/9519177), [поиск и память](https://support.claude.com/en/articles/11817273) (обе «Updated this week»), [запуск памяти, 11.09.2025](https://claude.com/blog/memory).

- При запуске обещали отдельную память каждого проекта. Сейчас проект пользуется своей памятью «alongside your memory from chats outside of projects», «but not memory from other projects».
- **Наружу выходит:** «if you have memory turned on, Claude can reference it in chats outside of projects too». Чтобы отделить проект, надо выключить «Use account memory» на его странице. Нам такое не подходит: строгая граница не должна требовать настройки.
- **Поиск.** Внутри проекта «searches are limited to within each specific project». Личная память при этом видна: граница поиска у́же границы памяти.
- **Удаление.** «Project memory is deleted when the project is deleted.» Удаление отдельного чата память не убирает.
- **Перенос чата, общие проекты.** О памяти не написано.

### Open WebUI

Источники: [память](https://docs.openwebui.com/features/memory.md), [папки](https://docs.openwebui.com/features/folders.md). Версия и дата не указаны. Самый близкий к нашей задаче образец.

- «A memory saved in a chat that sits in a folder belongs to that folder.» О чатах снаружи: «chats outside it never see them».
- Переключатель у папки: Default (память папки и общая) или Folder only («the folder's chats use only the folder's memories»). В режиме Folder only закрывается и поиск, причём с обеих сторон.
- Память видна и правится в окне папки, рядом с её настройками.
- «Deleting a folder deletes its memories and those of its subfolders, also when you keep its chats.»
- В общей папке память видят все, кто может её открыть; личная остаётся личной.

### Perplexity Projects (бывшие Spaces)

Источники: [проекты](https://www.perplexity.ai/help-center/en/articles/10352961-what-are-spaces), [память](https://www.perplexity.ai/help-center/en/articles/10968016-memory), [новость о Brain, 30.07.2026](https://alphasignal.ai/news/perplexity-rebuilds-projects-with-brain-memory-to-beat-stateless-ai-agents) (вторичный источник).

- У проекта своя память Brain, её видно в настройках, записи можно удалять. Владелец решает переключателем «Use personal memory», видна ли личная.
- «Once a Project has other members, it can't use members' personal memory.» Это личные аккаунты; на Enterprise решает организация.
- Видно ли снаружи узнанное в проекте, не написано.

### Gemini, блокноты

Источники: [справка](https://support.google.com/gemini/answer/16972047?hl=en), [запуск](https://blog.google/innovation-and-ai/products/gemini-app/notebooks-gemini-notebooklm/).

- Блокнот помнит источники, инструкции и разговоры. Как он связан с общей памятью, не написано.
- Выключатель памяти блокнота один на всё: история. Удаление блокнота удаляет и добавленные в него чаты.
- Просят именно границу: «Currently, the memory feature is “all or nothing.”», нужна личная папка «completely isolated». [Форум Google, 08.07.2026](https://discuss.ai.google.dev/t/feature-request-chat-folders-and-granular-memory-isolation/174032).

### Остальные

- **LibreChat.** [Проекты](https://www.librechat.ai/docs/features/projects) дают инструкции и файлы, своей памяти у них нет. [Память](https://www.librechat.ai/docs/features/memory) умеет «This agent only» для отдельного агента. Границу для проектов добавляет [сторонний модуль](https://glama.ai/mcp/servers/g8h8o1euwf), и там видна цена небрежности: два человека с одноимёнными проектами делят одну память.
- **Notion.** Память [своих агентов](https://www.notion.com/help/custom-agents) остаётся у одного агента: «The agent doesn't share Memories with other Custom Agents». По умолчанию выключена. [Личная память](https://www.notion.com/help/view-your-notion-agent-memories) видна только хозяину.
- **Mistral Vibe.** [Проекты](https://docs.mistral.ai/vibe/work/web/projects): при удалении «The chats inside aren't deleted», они возвращаются в общую историю.
- **Microsoft.** [Notebooks](https://support.microsoft.com/en-us/microsoft-365-copilot/how-microsoft-365-copilot-notebooks-works) (ноябрь 2026) отвечает по добавленным материалам. Блокноты [превращаются в Projects и Workspaces](https://office-watch.com/2026/copilot-notebooks-workspaces-projects/) (10.11.2026).
- **Grok.** Справку открыть не удалось, выводов нет.

## На что жалуются

**Протекает наружу или между проектами** (чаще всего):

- «Please give users a reliable way to isolate conversations and projects from one another.» [03.08.2026](https://community.openai.com/t/allow-project-isolation-without-disabling-saved-memory/1388947)
- «information from other conversations starts appearing in threads where it does not belong.» [08.11.2026](https://community.openai.com/t/cross-thread-context-leakage-and-loss-of-conversation-continuity-when-using-multiple-workchats/1414081)
- «Where memories created in projects are isolated to those projects only and other projects are unaware of those memories.» [11.04.2025](https://community.openai.com/t/scoped-memory-for-projects/1229806)

**Отрезано слишком много:**

- Режим «только проект» «completely cuts off useful global context, like my professional role or overall writing style.» [03.06.2026](https://community.openai.com/t/chatgpt-user-controlled-memory-routing-global-project-session-per-project-instructions/1382589)
- «Either projects are isolated too strongly, or they risk sharing more context than I want them to.» [24.08.2026](https://community.openai.com/t/selective-and-shared-memory-across-chatgpt-projects/1392338)

**Граница не там, где её ждут:**

- Чат одного проекта через подключённый Google Drive находит документы другого. [26.09.2026](https://community.openai.com/t/project-only-memory-vs-google-drive-gmail-connector-scope-is-per-project-connected-app-isolation-available/1400837)
- После смены режима старые чаты «became inaccessible». [30.08.2026](https://community.openai.com/t/switching-an-existing-project-to-project-only-memory-seems-to-break-memory-and-indexing-of-older-chats/1393627)

Жалоб на то, что личная память мешает **внутри** проекта, в прочитанных темах форума OpenAI нет. Просьба о полностью отдельной личной папке есть на форуме Google.

## Решение

### Видит ли папка общую память

| Вариант | За | Против |
|---|---|---|
| Полная изоляция в обе стороны | Просто объяснить, ничего лишнего в ответах | Имя, профессию и вкусы придётся повторять в каждой папке. Именно на это жалуются в ChatGPT |
| Общая видна внутри, наружу ничего | Не надо повторяться, обещание «наружу ничего» выполнено | Кому-то нужна папка совсем без личного |
| Переключатель у папки | Подходит обоим | Ещё одна настройка |

**Выбор: переключатель у папки, по умолчанию общая память видна.** Наружу из папки ничего не выходит при любом его положении. Почему:

1. Боль и решение пользователя про выход наружу. Направление внутрь сведения из папки не раскрывает.
2. Так сделали Claude, Open WebUI и Perplexity, а жалобы на строгий режим ChatGPT подтверждают, что полный разрыв мешает.
3. Общая память у нас короткая, видимая и написана по просьбе человека. Скрытого слоя, который мог бы удивить, нет.
4. Кому нужна папка совсем без личного (работа на клиента, показ экрана), выключит её одним движением.

«Как вам отвечать» действует в папке всегда: это пожелания к ответам, а не сведения, и раздел обещает работать во всех чатах.

### Остальные правила

- **«Запомни» в чате папки пишет только в память папки.** Записать оттуда в общую модель не может: это был бы выход наружу. Человек сам добавит строку на странице «Инструкции и память».
- **Поиск модели по прошлым чатам** внутри папки идёт только по этой папке, снаружи папок не видит ни их чатов, ни их файлов. Переключатель на это не влияет, как у Claude.
- **Поиск самого человека** показывает всё: он ищет своё.
- **Перенос чата делает человек своей рукой, и чат уходит вместе со сказанным в нём.** Память папки остаётся в папке. Когда чат уходит из папки, об этом говорит сообщение с кнопкой «Отменить».
- **Удаление папки.** Правила и память удаляются. Чаты и файлы остаются, но выходом наружу это не становится: остальные чаты в них не заглядывают, пока человек сам не перенесёт чат в другую папку. Удалять чаты вместе с папкой, как ChatGPT и Claude, не стали: сейчас мы обещаем, что они останутся.
- **Задача, заказанная в чате папки, живёт в этой папке:** с её правилами, памятью и границей.
- **Импорт.** Старые чаты из ChatGPT ложатся в свою папку, поэтому и для них действует граница: модель ищет в них только внутри этой папки. Нужный чат можно вынести.
- **Общий чат.** Память папки в него не попадает, как и личная. Гость не может ни запомнить что-то из чужой папки в свою память, ни найти этот чат из своих.
- **Память видна и правится в окне папки**, рядом с правилами. Обычный текст, без скрытого слоя.

## Что граница не закрывает

- **Подключённые сервисы** общие для всех чатов. Если модель в папке записала что-то в Notion или на Диск, другой чат может прочитать это там. Та же жалоба есть у ChatGPT. Подключения выбираются у каждого чата, отдельный список у папки можно добавить позже.
- **То, что человек перенёс сам:** скопировал текст, приложил файл, сделал навык из чата, перенёс чат.
- **Провайдер модели** получает чаты всех папок. Граница про ответы, а не про хранение у провайдера.
