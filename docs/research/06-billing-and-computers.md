# 06. Учёт расхода сейчас, биллинг потом; виртуальный компьютер — позже

Дата среза: 25.12.2026. Источники открыты в этот день, если не указано другое.

**Как читать.** «(сниппет)» — факт виден только в поисковой выдаче, страницу я не открывал. «(пересказ)» — страница прочитана через инструмент-пересказчик, а не построчно. «Вывод» и «Рекомендация» — моё мнение, а не факт из источника. Цены меняются каждые несколько недель: в код их не вшивать.

## Главное за минуту

1. **Записывать надо сырые количества и цену на момент вызова, а не «кредиты».** Из количеств потом получится любой тариф. Из кредитов обратно количества не восстановить.
2. **Две разные роли с первого дня: кто платит (`account`) и кто нажал (`actor`).** Без этого позже не сделать общие сессии, задачи по расписанию и рабочие пространства.
3. **Ответ модели не должен зависеть от вкладки браузера.** Если сервер сам дочитывает поток, он получает точный расход. Закрытая вкладка — не отмена.
4. **Лимит = резерв до вызова + расчёт после.** Проверка «ещё не превысил?» без резерва пропускает параллельные запросы.
5. **Отменённый поток — главный источник расхождений.** OpenAI и Anthropic не присылают итоговый расход при отмене. Такие вызовы помечаем как оценку и сверяем со счётом провайдера.
6. **В v1 нет тарифов, кредитов, оплаты и счетов.** Есть журнал, лимиты от администратора, экран расхода и дневная сверка.
7. **Виртуальный компьютер сейчас не строим и не делаем под него абстракций.** Но 9 решений (раздел B.7) надо принять сразу: они дешёвые сейчас и дорогие потом.
8. **Лицензионный риск.** Сам Claude Code нельзя запускать для пользователей за счёт платформы: условия Anthropic прямо это запрещают. Codex, OpenCode, Goose и pi имеют открытые лицензии.

---

# Часть A. Учёт расхода

## A.1. Что возвращают провайдеры

### Сводка

| | OpenRouter | OpenAI | Anthropic |
|---|---|---|---|
| Деньги в ответе | **Да**: `usage.cost` в USD (1 кредит = $1) | Нет, только количества | Нет, только количества |
| Когда в потоке | В последнем событии, включено всегда; `stream_options.include_usage` устарел и ни на что не влияет | Responses: в `response.completed`; Chat Completions: последний чанк, и только при `include_usage: true` | Вход — сразу в `message_start`; выход — в `message_delta`, числа **накопительные** |
| Чтение кэша | `cached_tokens`, внутри входа | `cached_tokens`, внутри входа | `cache_read_input_tokens`, **отдельно** от `input_tokens` |
| Запись в кэш | `cache_write_tokens` | `cache_write_tokens` + разбивка 30 мин / 12 ч | `cache_creation` с разбивкой 5 мин / 1 ч |
| Размышления | `reasoning_tokens`, внутри выхода | `reasoning_tokens`, внутри выхода | `output_tokens_details`, внутри выхода; для счёта важен `output_tokens` |
| Поиск в сети | В `usage` + входит в `cost` | Число вызовов считать по элементам ответа | `server_tool_use.web_search_requests` |
| Узнать позже | `GET /generation?id=` — по одному вызову | Costs API — по дням | Usage & Cost API — агрегаты |

Источники: [OpenRouter Usage Accounting](https://openrouter.ai/docs/use-cases/usage-accounting.md), [OpenRouter Get Generation](https://openrouter.ai/docs/api/api-reference/generations/get-generation.md), [OpenAI SDK, `ResponseUsage`](https://github.com/openai/openai-node/blob/master/src/resources/responses/responses.ts), [OpenAI SDK, Chat Completions](https://github.com/openai/openai-node/blob/master/src/resources/chat/completions/completions.ts), [Anthropic Streaming](https://platform.claude.com/docs/en/build-with-claude/streaming), [Anthropic SDK, `Usage`](https://github.com/anthropics/anthropic-sdk-typescript/blob/main/src/resources/messages/messages.ts).

**Ловушка.** У Anthropic `input_tokens` — это вход *без* кэша. У OpenAI и OpenRouter кэш *входит* во вход. Если сложить «как есть», один и тот же запрос посчитается дважды или не досчитается. Вывод: в журнал кладём **непересекающиеся** счётчики (вход без кэша, чтение кэша, запись кэша, видимый выход, размышления).

### OpenRouter: важные детали

- `cost` — полная сумма, которая списана с нашего счёта. Для встроенных инструментов в неё входит и `server_tool_cost`.
- `GET /generation` отдаёт поля `total_cost`, `cancelled`, `native_tokens_*`, `num_search_results`, `num_fetches`, `billed_duration_ms`, `provider_name`, `is_byok`, `upstream_id`, `service_tier`. Это лучший способ узнать цену после обрыва.
- При многоходовом запуске с отложенными инструментами токены в ответе относятся только к **последнему** ходу, а `cost` — ко всем ходам. Значит, для OpenRouter деньги берём из `cost`, а не считаем по токенам.
- Там же прямо сказано: если поздний ход упал, поток может закончиться событием `error` без расхода, и «missing usage is not evidence that no work was billed» ([источник](https://openrouter.ai/docs/use-cases/usage-accounting.md)).
- Параметр `user` помечает нашего конечного пользователя. Передавать непрозрачный идентификатор, не почту ([User Tracking](https://openrouter.ai/docs/cookbook/administration/user-tracking.md)).
- Комиссия 5,5% (минимум $0,80) берётся при **покупке** кредитов картой, а не с запроса ([FAQ](https://openrouter.ai/docs/faq.md)). Вывод: в `usage.cost` её нет, это отдельный расход платформы.

### Картинки, звук, видео, поиск

| Ресурс | Что приходит | Чем измерять |
|---|---|---|
| Картинки, OpenAI | `usage` с `input_tokens` (отдельно `text_tokens` и `image_tokens`) и `output_tokens` | Токены по видам. У `gpt-image-2.6-*` выход $30 за 1M ([цены](https://developers.openai.com/api/docs/pricing.md)) |
| Картинки, OpenRouter | `usage.cost` | Единица цены бывает `image`, `megapixel` или `token` ([док.](https://openrouter.ai/docs/guides/overview/multimodal/image-generation.md)) |
| Видео, OpenRouter | Задание → опрос или вебхук; `usage.cost` и `generation_id` в завершённом задании | Секунды × разрешение; пример из документации — $0,40 за секунду Veo ([док.](https://openrouter.ai/docs/guides/overview/multimodal/video-generation.md)) |
| Видео, OpenAI | Sora 2 и Videos API **отключены 24.09.2026** ([док.](https://developers.openai.com/api/docs/guides/video-generation.md)) | — |
| Распознавание речи | OpenAI: либо токены, либо `duration.seconds`; OpenRouter: `usage.seconds` + `usage.cost` ([STT](https://openrouter.ai/docs/guides/overview/multimodal/stt.md)) | Миллисекунды звука |
| Озвучка | OpenRouter: байты звука и заголовок `X-Generation-Id`; цену узнавать через `/generation` ([TTS](https://openrouter.ai/docs/guides/overview/multimodal/tts.md)) | Символы или токены |
| Живой голос | GPT-Live: $0,05 за активную минуту, $0,02 за минуту ожидания, счёт посекундный ([цены](https://developers.openai.com/api/docs/pricing.md)) | Активные секунды и секунды ожидания **отдельно** |
| Поиск, Anthropic | $10 за 1000 поисков + токены результатов; неудачный поиск бесплатен; загрузка страниц — только токены ([цены](https://platform.claude.com/docs/en/about-claude/pricing)) | Число поисков |
| Поиск, OpenAI | $10 за 1000 вызовов + токены результатов | Число вызовов |
| Поиск, OpenRouter | Exa $0,007–0,015; Parallel $0,001–0,005; Perplexity $0,005; Firecrawl $0,005 + $0,0125 за **каждый** результат ([док.](https://openrouter.ai/docs/guides/features/server-tools/web-search.md)) | Вызовы и результаты |
| Код у провайдера | OpenAI: контейнер 1 ГБ — $0,03 за 20 минут, минимум 5 минут; Anthropic: 1550 бесплатных часов в месяц на организацию, потом $0,05 за час | Секунды контейнера |

**Почему нужен снимок цены.** Цена зависит не только от модели:
- Haiku 5.5 — в 5 раз дороже, если запрос длиннее 100 000 токенов; кэш тоже входит в эту длину.
- У моделей OpenAI с колонкой Long порог — 272 000 токенов, и повышенная цена действует на **весь** запрос.
- Скорость (Fast/Ultrafast), регион (+10%), Batch (−50%) и срок кэша меняют цену.
- Скидка на чтение кэша у моделей Claude разная: 0,025×, 0,05× или 0,1× от входа.
- Есть акции с датой конца: Ultrafast подорожает 1 марта 2027.

### Что происходит с деньгами при обрыве

| Случай | Что известно | Надёжность |
|---|---|---|
| OpenRouter, отмена потока | «For supported providers, this immediately stops model processing and billing». OpenAI и Anthropic в списке поддерживаемых. Для остальных и для запросов без потока платим за полный ответ ([док.](https://openrouter.ai/docs/api/reference/streaming.md)) | Первичный |
| OpenRouter, пустой или ошибочный ответ | Токены не оплачиваются, но поиск, разбор PDF и загрузка страниц — могут ([Zero Completion Insurance](https://openrouter.ai/docs/guides/features/zero-completion-insurance.md)) | Первичный |
| OpenAI, отмена | Итогового расхода в потоке нет. Поддержка: «Billing/usage is still recorded on our backend». Автор темы 30.04.2026 проверил: `cancel` и `retrieve` тоже дают `usage=None` ([тема](https://community.openai.com/t/1377768)) | Форум, ответ поддержки |
| OpenAI, сколько спишут | **Источники спорят.** TrueFoundry пишет, что OpenAI берёт за полный ответ, поэтому их шлюз дочитывает поток до конца ([док.](https://www.truefoundry.com/docs/ai-gateway/stream-disconnect-cost-accounting.md)). OpenRouter считает OpenAI провайдером, где отмена останавливает счёт | **Проверить самим** |
| Anthropic, отмена | Вход известен из `message_start`. Правила об отмене клиентом в документации я не нашёл. TrueFoundry считает выход по тексту: около 1 токена на 3,5 символа | Вторичный |
| Anthropic, отказ модели | После начала ответа — платим вход и уже выданный выход. До начала — зависит от категории: `bio`, `frontier_llm`, `reasoning_extraction` платные, `cyber`, `general_harms` — нет ([док.](https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback/pricing)) | Первичный |

**Рекомендация по обрывам:**
1. Закрытая вкладка или пропавшая сеть у пользователя **не отменяют** запуск. Сервер дочитывает поток и получает точный расход.
2. Кнопка «Стоп» отменяет вызов у провайдера. Расход: OpenRouter → `/generation`; остальные → точный вход, если он известен, плюс оценка выхода. Ставим `cost_source='estimated'`.
3. До запуска провести опыт: по 20 отменённых длинных ответов на каждого провайдера на отдельном ключе и сравнение с его отчётом о расходах. Это час работы, и он снимает спор из таблицы.

### Сверка со счетами провайдеров

| Провайдер | Источник | Особенности |
|---|---|---|
| OpenAI | [`GET /organization/costs`](https://developers.openai.com/api/reference/resources/admin/subresources/organization/subresources/usage/methods/costs) | Только дневные корзины; группировка по проекту, ключу, строке счёта; нужен Admin-ключ |
| Anthropic | [Usage & Cost Analytics API](https://platform.claude.com/docs/en/manage-claude/usage-cost-analytics-api) (бета), [старый API](https://platform.claude.com/docs/en/manage-claude/usage-cost-api) | Новый обычно обновляется за 4 часа, до 24; в старом суммы — строки в центах. Admin API недоступен личным аккаунтам Console |
| OpenRouter | [Activity](https://openrouter.ai/docs/api/api-reference/analytics/get-user-activity-grouped-by-endpoint.md) | Последние 30 **завершённых** дней UTC — сохранять у себя ежедневно |

LiteLLM делает то же самое и называет показатель *capture rate* = наш учёт ÷ счёт провайдера. Меньше 1 — теряем расход или кто-то ходит мимо шлюза, больше 1 — завышаем цену ([док.](https://docs.litellm.ai/docs/proxy/spend_capture_rate.md)). **Рекомендация:** отдельные ключи для prod и dev, дни в UTC, тревога при отклонении больше 2% и больше $1 за день (пороги мои).

## A.2. Как хорошие системы устраивают журнал

| Приём | Кто так делает | Берём? |
|---|---|---|
| Уникальный ключ события, повтор безопасен | Metronome: `transaction_id`, повторы отбрасываются 34 дня ([док.](https://docs.metronome.com/guides/events/send-usage-events.md)); Lago: `transaction_id` ([док.](https://getlago.com/docs/guide/events/ingesting-usage.md)); Stripe: `identifier` ([док.](https://docs.stripe.com/billing/subscriptions/usage-based/recording-usage-api.md)) | Да, ключ в БД без срока |
| История не переписывается | Orb: «Orb never overwrites or permanently deletes ingested usage data» ([док.](https://docs.withorb.com/events-and-metrics/reporting-errors.md)) | Да, триггеры в SQLite |
| Резерв до вызова | T3 Chat: оценка списывается заранее, потом возврат или доплата ([Autumn, 20.02.2026](https://www.useautumn.com/blog/working-with-t3-chat-on-a-new-way-of-pricing)); OpenRouter: *in-flight spending budget*, видео держит резерв до конца рендера ([док.](https://openrouter.ai/docs/api/reference/limits.md)); LiteLLM: вход + потолок выхода, без потолка 16 384 токена ([док.](https://docs.litellm.ai/docs/proxy/budget_reservation.md)) | Да |
| Резерв ≠ жёсткий потолок | LiteLLM честно пишет, что запрос может немного выйти за лимит | Да, и говорим об этом прямо |
| Внешний биллинг не блокирует расход | Polar: «Polar doesn't block usage when a balance runs out» ([док.](https://polar.sh/docs/features/usage-based-billing/credits.md)); Stripe обрабатывает события асинхронно | Поэтому лимиты — всегда у нас |
| Родитель платит за детей | Metronome: *ingest aliases*, один счёт с разбивкой ([док.](https://docs.metronome.com/guides/pricing-packaging/billing-model-guides/bill-parent-for-child-usage.md)) | Да: `account` ≠ `actor` |
| Деньги во `float` | LiteLLM: `spend Float` в `LiteLLM_SpendLogs` ([схема](https://github.com/BerriAI/litellm/blob/main/litellm/schema.prisma)) | **Нет**, только целые |

**Брать ли готовое?** Живые открытые проекты: OpenMeter (Apache-2.0), Lago (AGPL-3.0), Polar (Apache-2.0), LiteLLM (MIT, кроме папки enterprise). Рекомендация: в v1 — ничего. У нас один процесс и одна SQLite, а нужны 8 таблиц и две транзакции. Отдельный сервис добавит сеть, очередь и вторую правду о расходе. Вернуться к вопросу, когда появятся платные тарифы.

**Единицы.** Цена за единицу — целое число **пикодолларов** (10⁻¹² USD). Пример: $0,0625 за 1M токенов = 62 500 пико за токен; в нанодолларах вышло бы 62,5, то есть не целое. Суммы — целые **нанодоллары** (10⁻⁹ USD); `i64` вмещает около $9,2 млрд. Умножать в Rust через `i128`. Деньги из JSON читать как десятичную строку, а не как `f64`.

## A.3. Модели лимитов: что любят и что ненавидят

### Кто как ограничивает

| Продукт | Модель | Кто платит в команде |
|---|---|---|
| ChatGPT | Plus и Business Standard: окно 5 часов **и** неделя; Pro — только неделя. После лимита остаётся режим Instant ([справка](https://help.openai.com/en/articles/11909943-gpt-5-in-chatgpt), пересказ) | Business: сначала лимит места, потом общий пул кредитов; владелец ставит месячный лимит по типу места или человеку; кредиты живут 12 месяцев ([справка](https://help.openai.com/en/articles/11487671), пересказ) |
| Claude | 5 часов с **первого сообщения** + неделя; потом докупаемые usage credits ([справка](https://support.claude.com/en/articles/11647753-how-do-usage-and-length-limits-work), пересказ) | Лимит на организацию; личные лимиты есть не у всех Team ([справка](https://support.claude.com/en/articles/12005970-manage-usage-credits-for-team-and-seat-based-enterprise-plans), сниппет) |
| T3 Chat | Было: 1500 обычных и 100 премиум-сообщений. Стало: корзина на 4 часа + месячный запас + вечные докупленные кредиты ([Autumn](https://www.useautumn.com/blog/working-with-t3-chat-on-a-new-way-of-pricing)) | — |
| Poe | Единые «очки» на все модели. Точные числа источники дают по-разному, справка Poe закрыта от автоматов (сниппет) | — |
| Perplexity | Кредиты: 500 или 15 000 на место в месяц, не переносятся; затем общий пул в пределах личного лимита; предупреждения на 75/90/100% ([справка](https://www.perplexity.ai/help-center/en/articles/13901296-how-credits-work-for-enterprise-organizations-admin-guide), пересказ) | Место → пул |
| Cursor (теперь Grok Build) | Недельный объём на место, не передаётся; дальше общий предоплаченный баланс ([док.](https://cursor.com/docs/account/teams/pricing)) | Место → баланс команды |
| Notion | Standard и Select на человека, без переноса; сверх них — Notion credits пространства, **по умолчанию выключены** ([справка](https://www.notion.com/help/custom-agent-pricing)) | Человек → пространство |
| GitHub Copilot | С 01.06.2026 — AI Credits по цене токенов, 1 кредит = $0,01 (цена кредита — сниппет). Причина: «a quick chat question and a multi-hour autonomous coding session can cost the user the same amount» ([блог](https://github.blog/news-insights/company-news/github-copilot-is-moving-to-usage-based-billing/)) | Бюджеты по пользователям (сниппет) |

Общий рисунок: счётчик сообщений умирает, потому что одно агентное задание стоит как тысяча вопросов. Побеждает «включённый объём на человека → общий пул с потолком от администратора».

### Голоса пользователей

**Что ненавидят**

- **Внезапная стена без счётчика.** «Users can unexpectedly reach a usage limit in the middle of an active conversation without an obvious indication that they are approaching the limit». Автор просит строку вида «68% remaining | Resets in 1h 47m» — [форум OpenAI, 12.09.2026](https://community.openai.com/t/1396840). То же: [12.10.2026](https://community.openai.com/t/1405590).
- **Окно, которое диктует режим дня.** «I absolutely abhor that I'll be subjected to 5 hour chunks of time… That's not how my creative energy works… Meter my token usage DON'T tell me when I can use them!» — [HN, 21.04.2026](https://news.ycombinator.com/item?id=47843281).
- **Страх недельной блокировки.** «If I do hit the limit, that's it for the entire week — a long time to be without a tool I've grown accustomed to!» — [HN, 28.07.2025](https://news.ycombinator.com/item?id=44714494).
- **Непонятные кредиты.** «It feels like credit card points and I don't really have a concept of what that will get me» — [HN, 13.07.2025](https://news.ycombinator.com/item?id=44549688).
- **Незаметная граница «включено → платно».** «Users can't tell when they've hit the plan limit and billing kicks in» — [форум Cursor, 15.08.2025](https://forum.cursor.com/t/129796).
- **Смена правил для уже заплативших.** «I just feel tricked here… This is anti-UX and clearly aims to cut costs», 1 звезда T3 Chat — [Trustpilot, 11.03.2026](https://nl-be.trustpilot.com/reviews/69b15dacd965f1fbfdd1c1d3). Cursor после своей смены извинился и обещал вернуть неожиданные списания: «we will refund any unexpected charges» — [блог, 04.07.2025](https://cursor.com/blog/june-2025-pricing).
- **Несколько пулов сразу.** Пользователь Cursor собирал таблицу, какое действие бота списывается откуда, потому что ответы сотрудников расходились — [форум, 07.09.2026](https://forum.cursor.com/t/170951).

**Что любят**

- **Деньги и видимый счётчик.** О Kagi Assistant: «They added an AI cost tracker… So far this month I've used $0.88 of my $10.00 allotment. So I don't feel like I'm in any danger of going over» — [HN, 13.07.2025](https://news.ycombinator.com/item?id=44549688).
- **Пополняемая корзина снимает жадность.** По словам команды T3 Chat, почти никто не доходил до 1500 сообщений, но люди боялись дойти и экономили ([Autumn](https://www.useautumn.com/blog/working-with-t3-chat-on-a-new-way-of-pricing)). Это рассказ поставщика биллинга, не независимое исследование.
- **Работа не обрывается.** ChatGPT после лимита оставляет Instant.

**Выводы для нас:** один общий лимит в деньгах, а не пять пулов; всегда видны процент и время сброса; предупреждать на 75% и 90%; после лимита — дешёвая модель, а не стена; никаких платных списаний без явного включения; правила для уже оплаченного периода не менять.

## A.4. Кто платит

| Продукт | Правило |
|---|---|
| Групповые чаты ChatGPT | «responses from ChatGPT count toward the limit available of the person ChatGPT is responding to» ([OpenAI, 13.11.2025](https://openai.com/index/group-chats-in-chatgpt/)). Функцию сворачивают с 09.07.2026 ([справка](https://help.openai.com/en/articles/12703475-group-chats-in-chatgpt/), пересказ); о деньгах как причине не сказано |
| Claude Tag в Slack | Канал — баланс организации, личная переписка — место отправителя. Каждый ответ приписывается тому, на чьё сообщение отвечали; работа по инициативе агента — человеку из этой ветки ([лимит](https://claude.com/docs/claude-tag/admins/set-spend-limit), [атрибуция](https://claude.com/docs/claude-tag/admins/attribute-costs)) |
| Notion Custom Agent | Кредиты **создателя**, даже если агентом делятся с командой; потом кредиты пространства, если владелец разрешил ([справка](https://www.notion.com/help/custom-agent-pricing)) |
| Claude Duet, фоновые задачи | Входят в недельный лимит, но не в пятичасовой; при исчерпании встают на паузу ([справка](https://support.claude.com/en/articles/11647753-how-do-usage-and-length-limits-work), пересказ) |
| Lovable | Общий пул пространства (сниппет) |

**Рекомендация.** Плательщик определяется в момент запуска и записывается в вызов. Потом он не меняется.

| Ситуация | Платит `account` | Записан `actor` |
|---|---|---|
| Личный чат | Пользователь | Он же |
| Общая сессия вне пространства | Тот, чьё сообщение запустило ответ | Он же |
| Сессия в рабочем пространстве | Пространство | Автор сообщения; у него может быть личный потолок |
| Гость без аккаунта | Никто: читать можно, запускать нельзя. Позже — «хозяин платит за гостей» с потолком | — |
| Второй человек вмешался в идущий запуск | Прежний плательщик до конца запуска | Новый автор — в событиях сессии |
| Задача по расписанию, личная | Владелец задачи | Владелец, `origin='scheduled'` |
| Задача пространства | Пространство | Создатель задачи |
| Владелец задачи ушёл | Никто: задача на паузе, пока её не примет другой | — |
| Копия (fork) чужого чата | Тот, кто скопировал, с момента копии | Он же |
| Заголовки, сводки, память | **Платформа**, в лимит пользователя не входит | Пользователь — чтобы знать настоящую себестоимость |
| Сбой без полезного ответа | Платформа | Пользователь |

Две тонкости общих сессий:
- **Длинная чужая история.** Отправитель платит за весь контекст, который написали другие. Перед дорогим ответом показать оценку и предложить сжать историю.
- **Выбор модели.** Дорогую модель, выбранную хозяином, участник не должен оплатить, не заметив. Рядом с кнопкой отправки — модель и «платите вы» или «платит пространство».

Для расписания обязательны потолок на один запуск и на месяц. При исчерпании — пауза и одно уведомление, без тихих повторов.

## A.5. Модель данных (SQLite)

Схема ниже проверена на SQLite 3.40.1. Тест: 30 параллельных запросов по 100 при лимите 1000 — прошли ровно 10; тройное повторное закрытие каждого вызова не удвоило расход; `UPDATE` и `DELETE` журнала запрещены.

```sql
CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('user','workspace','platform')),
  owner_id TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (kind, owner_id)
) STRICT;

CREATE TABLE price_versions (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  variant TEXT NOT NULL DEFAULT 'standard',
  meter TEXT NOT NULL,
  min_prompt_tokens INTEGER NOT NULL DEFAULT 0,
  unit_price_pico INTEGER NOT NULL,
  effective_from INTEGER NOT NULL,
  effective_to INTEGER,
  source TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (provider, model, variant, meter, min_prompt_tokens, effective_from)
) STRICT;

CREATE TABLE usage_calls (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  attempt INTEGER NOT NULL DEFAULT 1,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  actor_user_id TEXT,
  workspace_id TEXT,
  conversation_id TEXT,
  message_id TEXT,
  task_id TEXT,
  origin TEXT NOT NULL,
  funding TEXT NOT NULL DEFAULT 'platform_key',
  kind TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  model_served TEXT,
  provider_request_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('held','sent','settled','void','unknown')),
  outcome TEXT,
  hold_nano INTEGER NOT NULL,
  hold_expires_at INTEGER NOT NULL,
  cost_nano INTEGER,
  cost_source TEXT,
  raw_usage TEXT,
  created_at INTEGER NOT NULL,
  sent_at INTEGER,
  finished_at INTEGER
) STRICT;
CREATE UNIQUE INDEX usage_calls_provider ON usage_calls(provider, provider_request_id) WHERE provider_request_id IS NOT NULL;
CREATE INDEX usage_calls_account ON usage_calls(account_id, created_at);
CREATE INDEX usage_calls_open ON usage_calls(hold_expires_at) WHERE status IN ('held','sent','unknown');

CREATE TABLE usage_entries (
  id TEXT PRIMARY KEY,
  call_id TEXT NOT NULL REFERENCES usage_calls(id),
  seq INTEGER NOT NULL,
  entry_type TEXT NOT NULL CHECK (entry_type IN ('usage','adjustment','reversal')),
  account_id TEXT NOT NULL REFERENCES accounts(id),
  meter TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  price_version_id TEXT REFERENCES price_versions(id),
  unit_price_pico INTEGER,
  amount_nano INTEGER NOT NULL,
  reverses_entry_id TEXT REFERENCES usage_entries(id),
  reason TEXT,
  occurred_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (call_id, seq)
) STRICT;
CREATE INDEX usage_entries_account ON usage_entries(account_id, occurred_at);
CREATE TRIGGER usage_entries_no_update BEFORE UPDATE ON usage_entries
  BEGIN SELECT RAISE(ABORT, 'append-only'); END;
CREATE TRIGGER usage_entries_no_delete BEFORE DELETE ON usage_entries
  BEGIN SELECT RAISE(ABORT, 'append-only'); END;

CREATE TABLE limits (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  actor_user_id TEXT,
  task_id TEXT,
  meter TEXT NOT NULL,
  window TEXT NOT NULL CHECK (window IN ('run','day','month')),
  cap INTEGER NOT NULL,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  ended_at INTEGER
) STRICT;

CREATE TABLE limit_counters (
  limit_id TEXT NOT NULL REFERENCES limits(id),
  window_key TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  held INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (limit_id, window_key)
) STRICT, WITHOUT ROWID;

CREATE TABLE usage_holds (
  call_id TEXT NOT NULL REFERENCES usage_calls(id),
  limit_id TEXT NOT NULL,
  window_key TEXT NOT NULL,
  amount INTEGER NOT NULL,
  PRIMARY KEY (call_id, limit_id),
  FOREIGN KEY (limit_id, window_key) REFERENCES limit_counters(limit_id, window_key)
) STRICT, WITHOUT ROWID;

CREATE TABLE provider_statements (
  provider TEXT NOT NULL,
  day_utc TEXT NOT NULL,
  dimension TEXT NOT NULL,
  amount_nano INTEGER NOT NULL,
  raw TEXT NOT NULL,
  fetched_at INTEGER NOT NULL,
  PRIMARY KEY (provider, day_utc, dimension, fetched_at)
) STRICT;
```

**Зачем каждая таблица**

| Таблица | Роль |
|---|---|
| `accounts` | Плательщик. Создаётся вместе с пользователем. Есть один `platform` — для наших собственных расходов |
| `price_versions` | Цены с датами. Новая цена = новая строка. `variant` — скорость, регион, batch; `min_prompt_tokens` — порог длинного запроса |
| `usage_calls` | Один внешний вызов = одна строка, создаётся **до** вызова. Повтор и запасной провайдер — новая строка с новым `attempt`. Единственная изменяемая таблица расхода |
| `usage_entries` | Журнал, только добавление. Ошибка исправляется новой строкой `adjustment` или `reversal` |
| `limits` | Лимиты администратора. Изменение = закрыть старую строку и добавить новую, так видна история |
| `limit_counters` | Быстрый счётчик `used` + `held`. Это кэш: `used` всегда можно пересчитать из журнала |
| `usage_holds` | Открытые резервы. Строка удаляется при расчёте |
| `provider_statements` | Что сказал провайдер, для сверки |

**Правила заполнения**

- `meter` — текст без `CHECK`, чтобы новый ресурс не требовал миграции. Начальный набор: `input_uncached`, `cache_read`, `cache_write_5m`, `cache_write_30m`, `cache_write_1h`, `cache_write_12h`, `output_visible`, `output_reasoning`, `image_input_tokens`, `image_output_tokens`, `images`, `audio_input_ms`, `audio_output_ms`, `live_standby_ms`, `tts_characters`, `video_ms`, `web_search`, `web_search_results`, `web_fetch`, `provider_cost`.
- **OpenAI и Anthropic:** каждая строка имеет цену и сумму.
- **OpenRouter:** количества пишем с `amount_nano = 0` и без цены, а деньги — одной строкой `provider_cost`. Тогда `SUM(amount_nano)` всегда равен настоящей стоимости, без двойного счёта.
- `cost_source`: `provider`, `computed`, `estimated`, `reconciled`. Долю `estimated` выводим администратору.
- `outcome`: `ok`, `stopped`, `provider_error`, `refused`, `limit`.
- `funding`: сейчас только `platform_key`. Поле оставлено под подключённые планы: у OpenAI уже есть [Sign in with ChatGPT](https://learn.chatgpt.com/docs/sign-in-with-chatgpt) с расходом из плана пользователя, у Anthropic — [Linked billing](https://platform.claude.com/docs/en/manage-claude/oauth-apps/linked-billing) (бета).
- `raw_usage` — исходный JSON расхода. **Без** текста запросов и ответов.
- Нет цены в `price_versions` → вызов запрещён. Иначе новая модель станет бесплатной дырой.
- При удалении пользователя журнал остаётся с непрозрачным `id`, а личные данные стираются в другой таблице. Срок хранения проверить с юристом.

## A.6. Алгоритм лимита

**Оценка резерва**

```
резерв = вход × самая высокая цена входа (как будто кэша нет)
       + потолок выхода × цена выхода      (потолок ВСЕГДА передаём провайдеру)
       + разрешённое число поисков × цена
картинка / видео: цена из каталога × количество / секунды
агентный запуск: резерв на КАЖДЫЙ шаг, плюс лимит window='run' на весь запуск
```

**Шаг 1. Перед вызовом** — одна транзакция `BEGIN IMMEDIATE`; она сразу берёт право записи ([SQLite](https://www.sqlite.org/lang_transaction.html)):

```
1. id вызова уже есть? → вернуть прежний результат, ничего не списывать
2. определить account и actor; account активен?
3. собрать лимиты: account + actor внутри account + задача + запуск + общий лимит платформы
4. для каждого найти или создать счётчик текущего окна (день и месяц — UTC)
5. если used + held + резерв > cap хотя бы в одном:
     a) попробовать уменьшить потолок выхода до остатка (но не ниже ~1000 токенов)
     b) иначе отказ: какой лимит, сколько занято, когда сброс, что можно сделать
6. INSERT usage_calls(status='held') + usage_holds; held += резерв во всех счётчиках
7. COMMIT
```

**Шаг 2. Вызов — вне транзакции.** Прямо перед отправкой ставим `status='sent'`. Как только пришёл `id` от провайдера, сразу сохраняем: без него не узнать цену после падения.

**Шаг 3. Расчёт** — снова `BEGIN IMMEDIATE`:

```
UPDATE usage_calls SET status='settled', … WHERE id=? AND status IN ('held','sent','unknown')
если изменено 0 строк → уже рассчитано, выход
INSERT usage_entries …
в тех же окнах, где держали резерв: held -= резерв; used += настоящая стоимость
DELETE usage_holds; COMMIT
```

Если настоящая стоимость больше резерва — пишем правду. Небольшой перерасход возможен, следующий вызов будет отклонён.

**Шаг 4. Уборка** — при старте и раз в минуту, для `hold_expires_at < now`:
- `held` (не отправляли) → `void`, резерв снять;
- `sent` → OpenRouter: спросить `/generation`; остальные: рассчитать по оценке, `cost_source='estimated'`. **Никогда не закрывать отправленный вызов нулём молча**;
- длинный запуск или видео продлевают `hold_expires_at`, пока живы.

**Шаг 5. Раз в сутки:** пересчитать `used` из журнала и сравнить; скачать отчёты провайдеров; расхождение записать `adjustment` на **счёт платформы**. Пользователю задним числом не доначислять.

**Осознанные упрощения**
- Один писатель SQLite. Транзакции короткие, вызов модели идёт снаружи. Потолок — когда записи начнут ждать друг друга; тогда Postgres.
- Окна только «запуск / день / месяц». Скользящих пятичасовых окон нет: они нужны для выравнивания нагрузки при подписке, а их ругают. Если понадобятся — окно «с первого сообщения» — это ещё один вид `window_key`, без новых таблиц.

## A.7. Экран «Расход»

**У пользователя** (одна страница в настройках + тонкий индикатор в чате после 75%):

```
Расход                                         декабрь 2026
████████████░░░░░░░░  62%    $6,20 из $10,00
Сброс 1 января, 00:00 UTC (через 6 дней)      Сейчас выполняется: ~$0,15

По дням   ▁▂▁▅▃▂▇▂▁▃
На что    Чат $3,10 · Задачи $1,80 · Картинки $0,90 · Поиск $0,40
Дороже всего
  Отчёт по конкурентам      задача, каждый день       $1,80   [Настроить]
  План переезда             чат, 41 ответ             $0,95   [Открыть]
История: время · что · модель · кто запустил · сумма · «≈ оценка»       [CSV]
```

- По умолчанию — процент, деньги и дата сброса. Токены, кэш и размышления — внутри «Подробнее».
- Оценки помечены «≈».
- У ответа в меню: модель, стоимость, время. Не под каждым сообщением, иначе возникает тот самый страх тратить.
- Перед дорогим действием (видео, длинный запуск, очень длинная история) — «примерно $0,60–1,20».
- При 100%: какой лимит, когда сброс и кнопки «Продолжить на дешёвой модели» и «Попросить увеличить». Черновик не теряется.
- В пространстве участник видит свой расход, администратор — суммы по людям и задачам, но **не тексты** чужих личных чатов.

**У администратора:** расход по людям, моделям, провайдерам; правка лимитов с историей; доля «оценка»; незакрытые вызовы; процент сверки; общий дневной аварийный лимит платформы и кнопка «остановить всё платное».

## A.8. Граница v1 и «позже»

| v1 | Позже |
|---|---|
| 8 таблиц выше, запись **каждого** платного вызова, включая служебные | Тарифы, подписки, пробные периоды |
| Резерв и расчёт, идемпотентность, уборка | Кредиты, докупка, автопополнение, перенос остатков |
| Лимиты день / месяц / запуск от администратора; аварийный лимит платформы | Наценка, свой курс, акции |
| Экран расхода, предупреждения 75/90/100% | Оплата, счета, возвраты, налоги, долги |
| Каталог цен с датами, ручное подтверждение изменений | Автоматическая синхронизация цен |
| Дневная сверка | Общий пул мест, «хозяин платит за гостей» |
| Отдельные потолки для задач | Подключённые планы ChatGPT и Claude |

**Не заводить сейчас** пустые таблицы `plans`, `credits`, `invoices`. Их форма зависит от тарифов, которых нет. Журнал уже хранит всё, чтобы посчитать любой тариф на прошлых данных — это и будет первым шагом к ценам.

### Платёжные сервисы, коротко

| | Кто продавец и платит налоги | Комиссия |
|---|---|---|
| Stripe Billing | Мы | 0,7% оборота Billing **плюс** приём карт ([цены](https://stripe.com/billing/pricing)) |
| Stripe Managed Payments | Stripe, более 80 стран ([страница](https://stripe.com/managed-payments)) | Цену не проверил |
| Polar | Polar | 5% + 50¢ без абонплаты; +1,5% за карты не из США ([док.](https://polar.sh/docs/merchant-of-record/fees.md)) |
| Paddle | Paddle | 5% + 50¢ ([цены](https://www.paddle.com/pricing)) |

Для расчёта токенов Stripe теперь направляет в Metronome ([док.](https://docs.stripe.com/billing/token-billing.md)). Рекомендация на будущее: начать с продавца-посредника (Paddle, Polar или Managed Payments), чтобы не вести налоги разных стран самим. Наш журнал остаётся главным, наружу уходят только итоги.

### Условия провайдеров

- Anthropic разрешает «power products and services Customer makes available to its own customers», но запрещает «resell the Services except as expressly approved» ([Commercial Terms, A.1 и D.4](https://www.anthropic.com/legal/commercial-terms)).
- OpenAI разрешает приложения для конечных пользователей и запрещает «resell or lease access to its Account» ([Services Agreement, 2.2 и 3.1](https://openai.com/policies/services-agreement/)).
- OpenRouter запрещает доступ «for purposes of reselling API access to Models or otherwise developing a competing service» ([Terms](https://openrouter.ai/terms)).

**Вывод:** продаём рабочее место, а не токены. Не выдавать пользователям ключ или совместимый API к моделям платформы. Это не юридическое заключение; фразу OpenRouter о «competing service» стоит уточнить у них письменно.

---

# Часть B. Виртуальный компьютер для каждого пользователя — позже

## B.1. Как это делают продукты

| Продукт | Устройство | Сохранность и сон | Секреты и сеть | Деньги |
|---|---|---|---|---|
| **Claude Code в облаке** | Отдельная ВМ на сессию ([док.](https://code.claude.com/docs/en/claude-code-on-the-web)) | Пауза через несколько минут простоя, файлы целы; ВМ могут забрать — тогда новая, файлы только с ВМ пропадают | Ключи GitHub не попадают в ВМ, их подставляет прокси; свои ключи API — *network secrets*, тоже снаружи; сеть ограничена списком ([окружения](https://code.claude.com/docs/en/cloud-environments)) | Входит в лимит плана, отдельной платы за ВМ нет |
| **Codex Cloud** | Рабочее место на задачу; старый вариант — контейнер ([старый](https://learn.chatgpt.com/docs/environments/cloud-environment), [новый](https://learn.chatgpt.com/docs/environments/cloud-environments)) | В старом варианте кэш контейнера до 12 часов | В старом варианте секреты удаляются **до** старта агента; сеть агента выключена по умолчанию; всё идёт через прокси | План ChatGPT или кредиты |
| **Cursor / Grok Build** | Отдельная ВМ, управление рабочим столом и браузером, несколько людей ведут одного агента ([док.](https://cursor.com/docs/cloud-agent)) | Снимки окружения, сборки | — | Место, затем баланс команды |
| **Manus** | Временная песочница на задачу **и отдельно** постоянный Cloud Computer | Песочница спит, её забирают через 7 дней (Free) или 21 день (Pro) ([блог](https://manus.im/blog/manus-sandbox), пересказ). Cloud Computer работает круглосуточно: Ubuntu, SSH и веб-терминал, без рабочего стола ([блог](https://manus.im/blog/manus-cloud-computer), пересказ) | **При совместной работе коннекторы отключаются**; предупреждают, что соавтор через ИИ доберётся до файлов | Если не платить, песочница закрывается и рабочие файлы удаляются |
| **Devin** | Машина на сессию | Засыпает через 5 минут простоя (Windows и GPU — может через 30) ([док.](https://docs.devin.ai/admin/billing/usage)) | — | Во сне расхода нет; тарифы $20 / $200 / Teams $80 ([цены](https://devin.ai/pricing)) |
| **Replit** | Проект = рабочее место | Фоновых задач: Core 1, Pro 10 | — | Цена по сложности; перед платным действием спрашивают подтверждение ([док.](https://docs.replit.com/billing/ai-billing)) |

**Что общего у всех:** машина засыпает за минуты; файлы и процессы — разные обещания; секреты держат снаружи; результат (файл, PR) хранится отдельно от машины. Manus показателен: даже там постоянный компьютер — отдельная вещь, а не режим по умолчанию.

## B.2. Технологии изоляции

| Технология | Граница | Плюсы | Минусы | Лицензия |
|---|---|---|---|---|
| Обычный контейнер | Общее ядро с хостом | Дёшево и быстро | **Не подходит** для чужого кода разных людей | — |
| [gVisor](https://github.com/google/gvisor) | Ядро в пространстве пользователя | Работает без KVM | Медленнее при частых системных вызовах; совместимость не полная | Apache-2.0 |
| [Firecracker](https://github.com/firecracker-microvm/firecracker) | Микро-ВМ, своё ядро, KVM | По спецификации: старт гостя ≤125 мс, накладные ≤5 МиБ на ВМ ([SPEC](https://github.com/firecracker-microvm/firecracker/blob/main/SPECIFICATION.md)); снимки памяти | Нужен KVM; сеть, диски и образы — своими руками | Apache-2.0 |
| [Cloud Hypervisor](https://github.com/cloud-hypervisor/cloud-hypervisor) | ВМ, KVM | Больше устройств, горячее добавление CPU и памяти | Сложнее | Apache-2.0 и BSD-3 |
| [Kata](https://github.com/kata-containers/kata-containers) | Контейнер внутри ВМ | Привычно для Kubernetes; гипервизор на выбор | Нужен Kubernetes или containerd | Apache-2.0 |

Скорость старта зависит от настройки: в одном исследовании gVisor запускался за ~0,44 с, а Firecracker за ~2,4 с ([arXiv 2501.04580](https://arxiv.org/pdf/2501.04580), сниппет) — наоборот к рекламным цифрам. Мерить самим.

**Вывод:** для чужого кода с интернетом нужна граница уровня микро-ВМ. Писать свой слой поверх Firecracker не надо: это уже сделали E2B Runtime и microsandbox.

## B.3. Сервисы и цены

Цена часа посчитана мной из опубликованных ставок для **2 vCPU и 4 ГиБ при полной загрузке**; месяц — 30 активных часов. Диск и трафик не включены.

| Сервис | Изоляция | Сохранность | Ставки | Час | 30 ч |
|---|---|---|---|---|---|
| [E2B](https://e2b.dev/pricing) | Firecracker | Пауза с диском **и памятью**, без срока ([док.](https://e2b.dev/docs/sandbox/persistence)) | $0,000014 vCPU·с; $0,0000045 ГиБ·с; **+ $150/мес** Pro; непрерывно до 24 ч | $0,166 | $5,0 |
| [Fly Sprites](https://fly.io/sprites/) | Аппаратная ВМ | Постоянный диск, снимок ~1 с, просыпается от запроса; снимок **диска, не процессов** | $0,0385 CPU·ч; $0,021875 ГиБ·ч — **по факту использования**; холодный диск ~$0,02 за ГБ·мес | до $0,165 | до $4,9 |
| [Daytona](https://www.daytona.io/pricing) | Своё ядро у песочницы | Автоостановка и архив | $0,0504 vCPU·ч; $0,0162 ГиБ·ч; диск $0,000108 ГиБ·ч после 5 ГиБ | $0,166 | $5,0 |
| [Cloudflare Containers](https://developers.cloudflare.com/containers/platform/pricing/) | Микро-ВМ | Диск **временный**: после сна чистый; холодный старт часто 1–3 с ([FAQ](https://developers.cloudflare.com/containers/faq/)) | $0,00002 vCPU·с активных; $0,0000025 ГиБ·с выделенных | до $0,18 | до $5,4 |
| [Modal](https://modal.com/pricing) | gVisor или ВМ | — | $0,1419 за физ. ядро·ч (= 2 vCPU); $0,024 ГиБ·ч | до $0,238 | до $7,1 |
| [Vercel Sandbox](https://vercel.com/docs/sandbox/pricing) | — | Снимки $0,08 и Drive $0,05 за ГБ·мес; сессия до 24 ч | $0,128 CPU·ч активных; $0,0212 ГБ·ч | до $0,341 | до $10,2 |
| [Claude Managed Agents](https://platform.claude.com/docs/en/managed-agents/overview) (бета) | Песочница Anthropic или своя | Состояние сессии | $0,08 за час в статусе `running` + токены; только Claude | $0,08 | $2,4 |

- Пример самой Fly: 30 часов в месяц при 10% от 2 CPU и 1 ГБ памяти — **$1,05 в месяц**.
- **Вывод:** машина стоит единицы долларов в месяц, если она спит. Главные деньги — токены агента: час работы агента легко стоит дороже месяца такой машины. Если же не спит: 2 vCPU и 4 ГиБ круглосуточно у E2B и Daytona — около $121 в месяц (мой расчёт, 730 часов).
- [Docker Sandboxes](https://docs.docker.com/sandboxes/) тоже запускают агентов в микро-ВМ, локально и в облаке, с подстановкой ключей снаружи. Цену и условия для встраивания не проверял.

**На своём сервере**

| Проект | Что это | Лицензия | Состояние |
|---|---|---|---|
| [E2B Runtime / Embed](https://github.com/e2b-dev/runtime) | Весь стек E2B на **одной** машине с KVM; список разрешённых адресов уже есть | Apache-2.0 | Активен. Старая установка через Terraform и Nomad закрыта в 09.2026 |
| [microsandbox](https://github.com/superradcompany/microsandbox) | Встраиваемые микро-ВМ без отдельного сервера; секреты не попадают в ВМ (по словам авторов) | Apache-2.0 | Активен |
| [agent-sandbox](https://github.com/kubernetes-sigs/agent-sandbox) | Для Kubernetes | Apache-2.0 | Активен; нам рано |
| [OpenSandbox](https://github.com/alibaba/OpenSandbox) | Универсальная среда | Apache-2.0 | Активен, не изучал |
| [Daytona](https://github.com/daytonaio/daytona) | — | — | **Открытый код заброшен**: с июня 2026 разработка закрыта. Не брать |

## B.4. Какой агент внутри и на каких условиях

| Агент | Лицензия | Ключ платформы для чужих людей | Своя подписка пользователя |
|---|---|---|---|
| **Claude Code** (программа) | Закрытая | **Нельзя**: «Customers may not pay for, resell, or intermediate Claude usage on their end users' behalf» | Можно: пользователь сам входит в **неизменённый** Claude Code в нашей ВМ. Нельзя хранить и передавать его токены |
| **Claude Agent SDK** | TypeScript — условия Anthropic; Python-обёртка — MIT | Документация разрешает: «to power products and services that you make available to your own customers and end users» | Нельзя предлагать вход через claude.ai без разрешения |
| [**Codex**](https://github.com/openai/codex) | Apache-2.0 | Код — да; для программного запуска советуют ключ API ([док.](https://learn.chatgpt.com/docs/auth)) | Через Sign in with ChatGPT; для платного или удалённо размещённого продукта нужна **заявка в OpenAI** ([док.](https://developers.openai.com/siwc/token-sharing-open-source)) |
| [**OpenCode**](https://github.com/anomalyco/opencode) | MIT | Да, любые провайдеры | Зависит от провайдера |
| [**Goose**](https://github.com/aaif-goose/goose) | Apache-2.0 | Да | Зависит от провайдера |
| [**pi**](https://github.com/earendil-works/pi) | MIT | Да; отдельные библиотеки: API моделей, цикл агента, терминал | Зависит от провайдера |
| [OpenHands](https://github.com/OpenHands/OpenHands) | MIT (файл лицензии подробно не читал) | Да | — |

Источники по Anthropic: [Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance), [Agent SDK overview](https://code.claude.com/docs/en/agent-sdk/overview).

**Серая зона.** Agent SDK внутри запускает тот же процесс `claude` ([hosting](https://code.claude.com/docs/en/agent-sdk/hosting)). Для SDK продукт с нашим ключом разрешён, для «Claude Code в продукте» — запрещён. Где граница, когда SDK работает в ВМ пользователя с терминалом, из текста не ясно. **Перед стартом получить письменный ответ Anthropic.**

**Рекомендация на будущее:** начинать с открытого агента (первыми проверить pi, OpenCode и Codex) и ключа платформы. Claude при этом доступен как *модель* через API. Claude Code — отдельная кнопка «войти своим аккаунтом в терминале». Для связи с агентом рассмотреть [Agent Client Protocol](https://github.com/agentclientprotocol/agent-client-protocol) (Apache-2.0): в его [реестре](https://agentclientprotocol.com/registry) есть обёртки для Claude, Codex, OpenCode и pi (сниппет).

## B.5. Безопасность

**Уроки из практики**

- **Разрешённый домен — не безопасный домен.** В январе 2026 исследователи показали, как внедрённая в файл инструкция заставила Claude Cowork отправить файлы пользователя на `api.anthropic.com` с ключом **атакующего**. Домен был в белом списке ([разбор](https://simonwillison.net/2026/Jan/14/claude-cowork-exfiltrates-files/), сниппет). Теперь прокси пропускает только токен самой ВМ ([InfoQ, 07.2026](https://www.infoq.com/news/2026/07/anthropic-claude-containment), пересказ).
- **Люди одобряют не глядя.** По тому же разбору, пользователи соглашались примерно с 93% запросов. Кнопка «Разрешить» — не защита.
- **Файл проекта может запустить команду.** Настройки и хуки из чужой папки выполняются при старте, если это не отключить ([док.](https://code.claude.com/docs/en/agent-sdk/secure-deployment)).
- **Майнинг.** Бесплатные облачные мощности регулярно захватывают майнеры ([The Record](https://therecord.media/crypto-mining-gangs-are-running-amok-on-free-cloud-computing-platforms/), сниппет).

**Обязательный набор, когда дойдём**

1. Граница — микро-ВМ. Одна машина = один владелец.
2. **Ни одного настоящего секрета внутри.** Прокси снаружи подставляет ключ и проверяет не только домен, но и путь, метод и владельца токена.
3. Модели — только через наш шлюз с коротким токеном запуска: свой бюджет, срок и список моделей. Украденный токен стоит центы, а не весь счёт.
4. Исходящая сеть закрыта, открываем нужное. Внутренняя сеть, адреса метаданных облака, SMTP и пулы майнинга запрещены всегда.
5. Лимиты CPU, памяти, диска, процессов, трафика и часов. Долгая загрузка CPU на 100% без действий агента — остановка и проверка.
6. Компьютер — только после подтверждённой оплаты или вручную от администратора. Не на бесплатном тарифе.
7. Опасное (отправка писем, платежи, публикация, удаление снаружи) исполняет **наш сервер** с подтверждением, а не код в машине.
8. Предпросмотр сайтов — на отдельном домене без наших cookie.
9. В общей сессии личные коннекторы участников выключены, пока владелец явно не включит.

## B.6. Как это должно выглядеть для человека

- Называть **«Мой компьютер»**, а не «песочница» или «ВМ». Состояния простые: «Работает», «Спит», «Просыпается…», «Нужна помощь».
- Обычный пользователь видит результат: файл, сайт, таблицу. Терминал и код — вкладка для опытных.
- Четыре вкладки: **Файлы · Просмотр · Терминал · Что делал агент**.
- **Взять управление:** кнопка ставит агента на паузу, человек правит, потом «Вернуть агенту»; агент получает список изменений.
- Засыпание через ~5 минут простоя, пробуждение само. Честно писать: файлы сохранятся, запущенные программы — нет.
- Перед удалением — предупреждение и «Скачать всё». Важные результаты всегда копируются в файлы рабочего пространства, а не живут только на машине.
- Время машины — отдельная строка на экране расхода, но в том же общем лимите.
- На телефоне: статус, ответ агенту, просмотр результата. Терминал не нужен.

## B.7. Решить СЕЙЧАС, чтобы потом не ломать

| № | Решение | Почему позже дорого | Цена сейчас |
|---|---|---|---|
| 1 | **Запуск агента живёт на сервере**, не во вкладке: своя запись, статус (`queued`, `running`, `waiting_user`, `paused`, `done`, `failed`, `cancelled`), нумерованный журнал событий, подключение с любого места | Компьютер работает часами; чат «один запрос — один ответ» придётся переписать целиком | Нужно и так: расписание, общие сессии, точный расход |
| 2 | **Все вызовы моделей и платных инструментов — через один модуль Rust**, который пишет расход | Иначе агент в машине пойдёт мимо учёта | Одно правило для кода |
| 3 | **Платит `account`, действует `actor`; `meter` — открытый текст** | Часы CPU, память и диск добавятся как новые счётчики без миграции | Уже в схеме |
| 4 | **Файлы — объекты с `id`, владельцем, хешем и версией; содержимое отдельно от SQLite; путь — относительный внутри папки.** Никаких путей диска сервера в БД, API и промптах | Иначе нельзя переложить файлы в машину и обратно | Почти ноль |
| 5 | **Секреты только на сервере.** В промпт, журнал событий и экспорт идёт ссылка, не значение. Токен MCP принадлежит человеку, а не чату | Вычистить секреты из истории почти невозможно | Дисциплина и один тест |
| 6 | **На сервере приложения не выполнять код пользователя и модели. Никогда**, даже «простой Python» и локальные MCP-команды (`stdio`). Только удалённые MCP | Временная лазейка станет функцией, которую нельзя убрать | Отказ от одной возможности |
| 7 | **Чужой HTML — на отдельном домене** (не поддомен приложения) с непредсказуемыми адресами | Смена домена ломает ссылки и безопасность; нужно уже для артефактов | Один домен |
| 8 | **Права проверяются для пары «человек + ресурс».** Компьютер принадлежит человеку, не сессии. Участие в общей сессии не даёт доступа к личным файлам, памяти и MCP хозяина | Иначе приглашение в чат станет входом на чужой компьютер | Правило в проверке прав |
| 9 | **Вызов инструмента — обычное событие** с `id`, именем, аргументами, статусом, частичным выводом и ссылками на файлы. Интерфейс показывает незнакомый инструмент общей карточкой | Терминал и правки файлов войдут без нового вида сообщений | Общая карточка |

## B.8. НЕ строить сейчас

- Запуск, сон и снимки ВМ; выбор поставщика; таблицу `computers`.
- Общий интерфейс `SandboxProvider` «на все сервисы». Один сервис — один прямой клиент, когда придёт время.
- Терминал, просмотр портов, удалённый рабочий стол, передачу управления.
- Встраивание Codex, Claude Code, pi и поддержку ACP.
- Свой прокси исходящего трафика и выдачу токенов для машин.
- Тариф и цену часа компьютера.
- Переход на Postgres или Kubernetes «ради будущих машин».
- Кнопку «Скоро: ваш компьютер» в интерфейсе.

**Если код понадобится раньше** — для таблиц и графиков хватит готового инструмента провайдера: OpenAI Code Interpreter ($0,03 за 20 минут на 1 ГБ) или выполнение кода Anthropic (бесплатно вместе с их веб-поиском или загрузкой страниц нужной версии). Код выполняется у них, у нас — только строка в журнале расхода.

## B.9. Когда возвращаться и с чего начать

**Сигнал:** не меньше 10 активных людей просят то, что нельзя сделать без постоянной машины (порог мой), **и** учёт расхода месяц сходится со счётом провайдеров.

**Пробный шаг:** 5–10 проверенных людей, один управляемый сервис, один открытый агент, один способ оплаты. Первыми сравнить **Fly Sprites** (постоянный диск, сон, оплата по факту) и **E2B** (сон вместе с памятью и открытый код, если захотим уйти на свой сервер). Измерить за две недели: время пробуждения, часы на человека, долю денег на машину и на токены, попытки злоупотребления. Свой сервер с E2B Embed или microsandbox — только если этого потребуют деньги или хранение данных.

---

# Что осталось неизвестным

1. Сколько точно спишут OpenAI и Anthropic за отменённый поток. Источники спорят — нужен опыт из раздела A.1.
2. Граница между Claude Agent SDK и Claude Code внутри ВМ пользователя. Нужен ответ Anthropic.
3. Считает ли OpenRouter наш продукт «competing service». Нужен их ответ.
4. Точные очки Poe, цена Stripe Managed Payments, условия Docker Sandboxes.
5. Пороги (75/90%, 2% расхождения, 1000 токенов, 10 человек) — мои предложения, их надо подобрать на живых данных.
6. Отзывы — отдельные голоса с форумов, а не статистика. Reddit не проверял.
