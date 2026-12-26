import * as L from './lib.mjs';
const { ic, ib, btn, go, tag, av, seg, sw, desk, bare, bar, comp, receipt, meter, fld } = L;

const app = (i, t, d, right) =>
    `<div class="r g12" style="padding:13px 0"><span class="r" style="width:38px;height:38px;border-radius:10px;background:var(--muted);justify-content:center">${ic(i, 19)}</span><span class="col f1"><span class="b">${t}</span><span class="s m el">${d}</span></span>${right}</div>`;
const lvl = (t, on) =>
    `<div class="r sb g16" style="padding:9px 0"><span class="el">${t}</span>${seg(['Сам', 'Спросить', 'Нельзя'], on)}</div>`;
const conn = desk(
    'conn',
    `${bar('Подключения', '<span class="m">личные видите только вы</span>', btn('Добавить свой сервер', 'sm', 'server'))}<div class="r f1" style="align-items:stretch;min-height:0"><section class="col g24 f1" style="padding:12px 32px 12px 24px;overflow:hidden"><div class="col g4"><h2 class="h2">Подключены</h2><div class="list">${app('mail', 'Почта', 'ira@glina.example, проверено сегодня', tag('Работает', 'ok', 'check'))}${app('mail', 'Почта, заказы', 'zakaz@glina.example, вход истёк', btn('Войти снова', 'sm p'))}${app('calendar', 'Календарь', 'Ближайшая встреча сегодня в 15:00', tag('Работает', 'ok', 'check'))}${app('server', 'Учёт печи', 'pech.glina.example, 4 действия и свой экран в чате', tag('Работает', 'ok', 'check'))}${app('store', 'Магазин', 'Подключил Марк для всей мастерской', tag('Общее', '', 'users'))}</div></div>
<div class="col g4"><div class="r sb"><h2 class="h2">Можно добавить</h2><div style="width:240px">${fld('Найти сервис', 'search')}</div></div><div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:32px">${app('folder', 'Диск', 'Искать и читать файлы', btn('Добавить', 'sm'))}${app('message-circle', 'Мессенджер', 'Читать и писать', btn('Добавить', 'sm'))}${app('table', 'Таблицы', 'Читать и дополнять', btn('Добавить', 'sm'))}${app('credit-card', 'Счета', 'Только просмотр', btn('Добавить', 'sm'))}</div></div></section>
<aside class="col g24 panel" style="width:448px;padding:22px 24px"><div><h2 class="h2">Почта, ira@glina.example</h2><p class="m">Проверка: последнее письмо от типографии, 19 декабря в 17:20</p></div><div class="col"><h3 class="b" style="padding-bottom:4px">Что можно делать</h3><div class="list">${lvl('Читать письма', 0)}${lvl('Готовить черновики', 0)}${lvl('Отправлять знакомым', 1)}${lvl('Удалять письма', 2)}</div><p class="s m" style="padding-top:8px">Письмо новому адресату, оплата и удаление спрашивают всегда, даже если выбрано «Сам».</p></div><div class="col g8"><h3 class="b">Где работает</h3><div class="r sb"><span>В моих чатах</span>${sw(1, 'В моих чатах')}</div><div class="r sb"><span>В общих чатах, только на мой запрос</span>${sw(1, 'В общих чатах')}</div><div class="r sb"><span>В лупах</span>${sw(0, 'В лупах')}</div></div><div class="col g8"><h3 class="b">Последние действия</h3>${[
        ['Поиск «типография наклейки»', '09:20'],
        ['Прочитано 1 письмо', '09:20'],
        ['Черновик ответа Павлу', '20 дек'],
    ]
        .map(([a, b]) => `<div class="r sb"><span>${a}</span><span class="s m num">${b}</span></div>`)
        .join('')}</div><div style="margin-top:auto">${btn('Отключить и забыть доступ', 'bad')}</div></aside></div>`,
);

const adminNav = (on) =>
    `<nav class="col g4" aria-label="Настройки мастерской" style="width:224px;flex:none;padding:4px 14px">${[
        ['Models', 'sparkles', 'Модели'],
        ['People', 'users', 'Люди и лимиты'],
        ['Spend', 'chart-column', 'Расход'],
        ['Brand', 'palette', 'Фирменный набор'],
        ['Connections', 'plug', 'Общие подключения'],
        ['Models', 'archive', 'Копии и экспорт'],
    ]
        .map(
            ([h, i, t]) =>
                `<a class="nav" ${t === on ? 'style="background:var(--accent);color:var(--foreground);font-weight:500"' : ''} href="${h}.dc.html">${ic(i)}${t}</a>`,
        )
        .join('')}</nav>`;
const admin = (on, right, body) =>
    desk(
        '',
        `${bar('Настройки мастерской', '', right)}<div class="r f1" style="align-items:stretch;min-height:0">${adminNav(on)}${body}</div>`,
    )
        .replace('<span class="cnt ">21</span>', '<span class="cnt ">8</span>')
        .replace(
            /<a class="r g8" href="Usage[\s\S]*?<\/a>/,
            `<a class="r sb s" href="Usage.dc.html" style="padding:4px 9px"><span class="r g8">${av('М')}<span class="b" style="font-size:14px">Марк</span></span><span class="m num">$10,55, владелец</span></a>`,
        );
const mrow = (job, d, m, alt, price, s = '') =>
    `<tr><th scope="row"><div class="col"><span class="b">${job}</span><span class="s m" style="font-weight:400">${d}</span></div></th><td><button class="btn sm" style="width:100%;justify-content:space-between">${m}${ic('chevron-down', 13)}</button></td><td class="m">${alt}</td><td class="n">${price}</td><td>${s || tag('проверена', 'ok', 'check')}</td></tr>`;
const models = admin(
    'Модели',
    `${btn('Проверить все', 'sm', 'refresh-cw')}`,
    `<section class="col g24 f1" style="padding:8px 28px 22px 16px;overflow:hidden"><div class="col g12"><div class="r sb"><h2 class="h2">Откуда берём модели</h2>${btn('Добавить провайдера', 'sm', 'plus')}</div><div class="r g24 card" style="padding:14px 20px;align-items:stretch">${[
        ['OpenRouter', 'ключ …c41f', '$61,20 на счёте', 1],
        ['Anthropic', 'ключ …9a07', 'напрямую', 1],
        ['OpenAI', 'ключ …e2b8', 'напрямую', 1],
        ['Свой сервер', '192.168.1.20:8000', 'не отвечает с 09:10', 0],
    ]
        .map(
            ([n, k, d, ok], i) =>
                `${i ? '<div style="width:1px;background:var(--border)"></div>' : ''}<div class="col f1"><span class="r g8 b"><span class="${ok ? 'okc' : 'badc'}">${ic(ok ? 'circle-check' : 'circle-alert', 16)}</span>${n}</span><span class="s m">${k}</span><span class="s ${ok ? 'm' : 'badc'}">${d}</span></div>`,
        )
        .join('')}</div></div>
<div class="col g12"><div class="r sb"><h2 class="h2">Какая модель что делает</h2><span class="s m">Новые чаты возьмут новую модель, в старых закреплённая останется</span></div><table class="t card"><thead><tr><th scope="col" style="width:29%">Работа</th><th scope="col" style="width:24%">Модель</th><th scope="col" style="width:20%">Если не отвечает</th><th scope="col" class="n" style="width:14%">Примерная цена</th><th scope="col" style="width:13%">Состояние</th></tr></thead><tbody>
${mrow('Обычный чат', 'Быстрые вопросы, заголовки', 'Claude Sonnet 5.6', 'GPT-6.2 Sol', '$0,01 ответ')}${mrow('Сложная задача', 'Включают «Думать дольше»', 'Claude Opus 5.6', 'GPT-6.3 Astra', '$0,05 ответ')}${mrow('Черновик картинки', 'До 4 вариантов', 'Muse Image 2', 'Nano Banana 3', '$0,02 штука')}${mrow('Чистовая картинка', '4K, текст на картинке', 'GPT Image 2.6 Flare', 'FLUX 3.1', '$0,12 штука')}${mrow('Правка фото', 'Кисть и описание', 'FLUX 3.1', 'Nano Banana 3', '$0,04 правка')}${mrow('Видео', 'Сцены до 8 секунд', 'Veo 3.1 Lite', 'не выбрана', '$0,08 секунда', tag('спросит цену', 'a'))}${mrow('Расшифровка', 'Речь в текст, кто говорит', 'Scribe v3', 'не выбрана', '$0,40 час')}${mrow('Озвучка', 'Чтение ответов вслух', 'gpt-4o-mini-tts', 'Inworld TTS 2', '$0,01 минута', tag('выключат 6 января', 'need'))}</tbody></table><p class="s m">Ключи хранятся на сервере в зашифрованном виде. После сохранения их не видит никто, включая вас.</p></div></section>`,
);

const prow = (l, c, n, e, role, used, cap, pct, note = '') =>
    `<tr><th scope="row"><div class="r g12">${av(l, c)}<span class="col"><span class="b">${n}</span><span class="s m" style="font-weight:400">${e}</span></span></div></th><td>${role}</td><td><div class="col g4"><div class="r sb s"><span class="num">${used}</span><span class="m num">${cap}</span></div>${pct === null ? '' : meter(pct)}</div></td><td>${note}</td><td class="n">${ib('ellipsis', 'Ещё')}</td></tr>`;
const people = admin(
    'Люди и лимиты',
    btn('Пригласить', 'sm p', 'user-plus'),
    `<section class="col g24 f1" style="padding:8px 28px 22px 16px"><div class="r g32 top"><div class="col g8 f1"><div class="r sb"><h2 class="h2">Общий лимит мастерской</h2><span class="num b">$24,30 из $60</span></div>${meter(40)}<p class="s m">Сброс 1 января. Когда он кончится, остановятся все платные ответы, чтение и поиск продолжат работать.</p></div><div class="col g8" style="width:320px"><h2 class="b">Когда предупреждать</h2><div class="r g8">${tag('75%', 'a', 'check')}${tag('90%', 'a', 'check')}<button class="pri s b">Добавить</button></div></div></div>
<table class="t card"><thead><tr><th scope="col" style="width:32%">Человек</th><th scope="col" style="width:14%">Роль</th><th scope="col" style="width:25%">Декабрь</th><th scope="col" style="width:22%">Разрешено</th><th scope="col" class="n" style="width:7%">Ещё</th></tr></thead><tbody>${prow('М', '', 'Марк', 'mark@glina.example', 'Владелец', '$10,55', 'без лимита', null, 'Всё')}${prow('И', 'i', 'Ира', 'ira@glina.example', 'Участник', '$6,40', 'из $20', 32, 'Всё, кроме видео дороже $1')}${prow('Л', 'l', 'Лена', 'lena@glina.example', 'Участник', '$7,30', 'из $10', 73, 'Всё')}${prow('П', 'k', 'Павел', 'гость до 31 декабря', 'Гость', '$0,05', 'из $1', 5, '1 страница, вопросы по ней')}</tbody></table>
<div class="r top g12 card" style="padding:16px 18px">${tag('Нужны вы', 'need')}<div class="f1"><p class="b">Лена просит поднять лимит до $15</p><p class="m">Осталось $2,70, делает листовки к ярмарке. По текущему темпу хватит до 28 декабря.</p></div>${btn('Поднять до $15', 'p sm')}${btn('Только до конца месяца', 'sm')}${btn('Отказать', 'sm')}</div><div class="r sb" style="border-top:1px solid var(--border);padding-top:16px"><div><p class="b">Участники могут платить своими ключами</p><p class="s m">Только в личных чатах и своих лупах. Их расход сюда не входит.</p></div>${sw(1, 'Участники могут платить своими ключами')}</div><p class="s m">Владелец видит суммы и виды расхода, но не содержание личных чатов.</p></section>`,
);

const days = [
    0.5, 0.7, 0.4, 1.1, 0.9, 0.2, 0.1, 0.8, 1.3, 1.0, 0.6, 1.4, 0.3, 0.2, 0.9, 1.2, 1.1, 1.7, 1.5, 0.4, 1.0, 1.6, 1.9,
    1.2, 2.3,
];
const chart = (h, scale, col = 'var(--brand)') =>
    `<svg role="img" aria-label="Расход по дням декабря, больше всего 25 декабря, $2,30" viewBox="0 0 760 ${h + 24}" width="100%" height="${h + 24}" preserveAspectRatio="none" style="overflow:visible">${[0, 1, 2].map((v) => `<line x1="0" x2="760" y1="${h - v * scale}" y2="${h - v * scale}" stroke="var(--border)"></line>`).join('')}${days.map((d, i) => `<rect x="${i * 30.4 + 4}" y="${h - d * scale}" width="22" height="${d * scale}" rx="4" fill="${i === days.length - 1 ? col : 'var(--brand-mid)'}"></rect>`).join('')}</svg>`;
const chartBox = (h, scale) =>
    `<div style="position:relative;padding-left:32px">${[2, 1, 0].map((v) => `<span class="s m num" style="position:absolute;left:0;top:${h - v * scale - 9}px">$${v}</span>`).join('')}${chart(h, scale)}<div class="r sb s m num" style="margin-top:-18px"><span>1 дек</span><span>7</span><span>13</span><span>19</span><span>25 дек</span></div></div>`;
const part = (t, v, p) =>
    `<div class="col g4"><div class="r sb"><span>${t}</span><span class="num">${v}</span></div>${meter(p)}</div>`;
const spend = admin(
    'Расход',
    `${btn('Декабрь 2026', 'sm', 'calendar')}${btn('Скачать CSV', 'sm', 'download')}`,
    `<section class="col g24 f1" style="padding:8px 28px 22px 16px"><div class="r top g32"><div class="col g12 f1"><div class="r sb"><h2 class="h2">$24,30 за декабрь</h2><span class="s m">сверено с провайдерами 24 декабря, расхождение $0,02</span></div>${chartBox(220, 90)}</div><div class="col g12" style="width:300px"><h2 class="b">На что</h2>${part('Чат', '$11,80', 49)}${part('Картинки', '$5,60', 23)}${part('Лупы', '$2,69', 11)}${part('Видео', '$2,40', 10)}${part('Поиск и речь', '$1,81', 7)}</div></div>
<div class="r top g32"><div class="col g8 f1"><h2 class="b">По людям и моделям</h2><table class="t card"><thead><tr><th scope="col" style="width:24%">Человек</th><th scope="col" class="n" style="width:19%">Claude</th><th scope="col" class="n" style="width:19%">GPT</th><th scope="col" class="n" style="width:19%">Медиа</th><th scope="col" class="n" style="width:19%">Всего</th></tr></thead><tbody><tr><th scope="row">Марк</th><td class="n">$6,10</td><td class="n">$1,95</td><td class="n">$2,50</td><td class="n b">$10,55</td></tr><tr><th scope="row">Лена</th><td class="n">$1,90</td><td class="n">$0,60</td><td class="n">$4,80</td><td class="n b">$7,30</td></tr><tr><th scope="row">Ира</th><td class="n">$3,85</td><td class="n">$0,65</td><td class="n">$1,90</td><td class="n b">$6,40</td></tr><tr><th scope="row">Гости</th><td class="n">$0,05</td><td class="n">$0</td><td class="n">$0</td><td class="n b">$0,05</td></tr></tbody><tfoot><tr><th scope="row" class="b">Всего</th><td class="n b">$11,90</td><td class="n b">$3,20</td><td class="n b">$9,20</td><td class="n b">$24,30</td></tr></tfoot></table></div>
<div class="col g8" style="width:300px"><h2 class="b">За счёт системы</h2><p>Ещё $0,41 сверх этой суммы: заголовки, пересказы и неудачные ответы. В лимиты людей не входит.</p><h2 class="b" style="margin-top:12px">До конца месяца</h2><p>Если темп сохранится, выйдет примерно $31 из $60.</p></div></div></section>`,
);

const urow = (w, i, t, d, m, c, est = '') =>
    `<tr><td class="m num">${w}</td><th scope="row"><span class="r g8">${ic(i, 15)}<span class="el">${t}</span></span></th><td class="m">${d}</td><td>${m}</td><td class="n">${c}${est}</td></tr>`;
const usage = desk(
    '',
    `${bar('Мой расход', '', `${btn('Декабрь 2026', 'sm', 'calendar')}${btn('Скачать CSV', 'sm', 'download')}`)}<div class="col g32" style="padding:14px 24px"><div class="r top" style="gap:56px"><div class="col g12 f1"><div class="r sb"><span class="h1 num">$6,40 из $20</span><span class="m">сброс 1 января, через 7 дней</span></div>${meter(32)}<p>При таком темпе к сбросу выйдет примерно $8. Лимит задал Марк, платит мастерская.</p><div class="r g8">${btn('Попросить больше', 'sm')}${btn('Предупреждать меня раньше', 'sm', 'bell')}</div></div><div class="col g12" style="width:320px"><h2 class="b">На что ушло</h2>${part('Чат', '$3,38', 53)}${part('Картинки', '$1,42', 22)}${part('Лупы', '$1,12', 17)}${part('Видео', '$0,48', 7)}</div></div>
<div class="col g12"><h2 class="h2">Последнее</h2><table class="t card"><thead><tr><th scope="col" style="width:11%">Когда</th><th scope="col" style="width:32%">Что</th><th scope="col" style="width:27%">Сколько</th><th scope="col" style="width:19%">Модель</th><th scope="col" class="n" style="width:11%">Цена</th></tr></thead><tbody>${urow('10:44', 'message-square', 'План подготовки', '30 страниц, 2 поиска', 'Claude Opus 5.6', '$0,07')}${urow('10:31', 'image', 'Обложка каталога', '4 черновика', 'Muse Image 2', '$0,08')}${urow('10:12', 'film', 'Ролик для ярмарки, сцена 1', '6 секунд', 'Veo 3.1 Lite', '$0,48')}${urow('09:20', 'users', 'Подарочные наборы', 'почта, 1 письмо', 'Claude Opus 5.6', '$0,02')}${urow('09:01', 'repeat', 'Ответы на отзывы', '2 черновика', 'Claude Sonnet 5.6', '$0,03')}${urow('вчера', 'circle-stop', 'Текст для открытки', 'остановлен, уточняем у провайдера', 'GPT-6.3 Astra', '≈ $0,03')}${urow('вчера', 'pencil', 'Чашки, белая полка', '1 правка области', 'FLUX 3.1', '$0,04')}</tbody></table><p class="s m">Знак ≈ значит, что точная цена ещё не пришла. Обычно это занимает до суток.</p></div></div>`,
);

export const admins = {
    id: 'admin',
    name: '6. Подключения, админка, расход',
    screens: [
        { id: 'Connections', title: 'Подключения (MCP) и разрешения', html: conn },
        { id: 'Models', title: 'Админка: провайдеры и модели', html: models },
        { id: 'People', title: 'Админка: люди и лимиты', html: people },
        { id: 'Spend', title: 'Админка: отчёт о расходе', html: spend },
        { id: 'Usage', title: 'Мой расход', html: usage },
    ],
};

const login = bare(
    `<main class="r f1" style="align-items:stretch"><section class="col f1" style="justify-content:center;align-items:center"><div class="col g24" style="width:360px"><div class="r g12"><span class="av w" style="border-radius:12px;width:44px;height:44px;font-size:16px">Гл</span><div><p class="b">Мастерская «Глина»</p><p class="s m">chat.glina.example</p></div></div><h1 class="h1">Войти</h1><div class="col g12">${btn('Войти по отпечатку или лицу', 'p block', 'key-round')}${btn('Продолжить с Google', 'block')}</div><div class="r g12 m s"><span class="f1" style="height:1px;background:var(--border)"></span>или<span class="f1" style="height:1px;background:var(--border)"></span></div><div class="col g12"><label class="col g6"><span class="b">Почта</span><input class="fld" type="email" placeholder="ira@glina.example" style="font:inherit;color:inherit;height:42px"></label>${btn('Получить ссылку для входа', 'block')}</div><p class="s m">Аккаунт создаёт владелец мастерской. Если приглашения нет, попросите его.</p></div></section>${L.img('cups', 'Чашки мастерской', 'width:660px;height:876px;border-radius:22px;margin:12px;flex:none')}</main>`,
);

const src = (i, t, d, on) =>
    `<button class="r g12" style="padding:14px 16px;border-radius:12px;width:100%;box-shadow:${on ? '0 0 0 1.5px var(--brand)' : 'var(--ring)'};background:var(--card)"><span class="${on ? 'pri' : 'm'}">${ic(i, 20)}</span><span class="col f1"><span class="b">${t}</span><span class="s m">${d}</span></span>${on ? `<span class="pri">${ic('circle-check', 19)}</span>` : ''}</button>`;
const imp =
    bare(`<main class="col f1"><header class="bar" style="padding:0 32px;border:0"><span class="f1 m">Шаг 2 из 3</span>${go('FirstSkill', 'Пропустить', 'sm q')}</header><div class="r f1 top" style="justify-content:center;gap:64px;padding:0 32px 72px;align-items:center"><section class="col g24" style="width:440px"><div class="col g8"><h1 class="h1">Перенести старые чаты?</h1><p class="m" style="font-size:15.5px">Загрузите архив, который прислал старый сервис. Он останется на этом сервере.</p></div><div class="col g8">${src('archive', 'ChatGPT', 'chatgpt-export.zip, 214 МБ', 1)}${src('archive', 'Claude', 'Архив из настроек Claude')}${src('archive', 'Другой такой же сервер', 'Полный перенос с папками и файлами')}</div><p class="s m">Где взять архив: Настройки, Управление данными, Экспорт. Письмо обычно приходит за день.</p></section>
<section class="card col g24" style="width:480px;padding:26px 28px"><div class="r sb"><h2 class="h2">Архив проверен</h2>${tag('Нет 7 картинок')}</div><ul class="col g12"><li class="r top g12"><span class="okc">${ic('check')}</span><span>1 318 чатов, 18 960 сообщений: столько же, сколько в архиве</span></li><li class="r top g12"><span class="okc">${ic('check')}</span><span>12 проектов станут папками</span></li><li class="r top g12"><span class="okc">${ic('check')}</span><span>Все ветки и правки сообщений</span></li><li class="r top g12"><span class="badc">${ic('circle-alert')}</span><span>7 картинок старый сервис не положил в архив. <button class="pri b">Показать, каких</button></span></li></ul><div class="col g8" style="border-top:1px solid var(--border);padding-top:18px"><h3 class="b">Старая память</h3><p>Нашли 38 фактов о вас. Сами мы их не включим.</p><div>${btn('Просмотреть и выбрать', 'sm', 'brain')}</div></div><div class="r g8">${btn('Перенести 1 318 чатов', 'p')}${btn('Выбрать не все')}</div></section></div></main>`);

const fact = (t, d, w, on = 1) =>
    `<div class="r g16" style="padding:12px 0"><div class="col f1"><span>${t}</span><span class="s m">${d}</span></div><span class="s m">${w}</span>${ib('pencil', 'Исправить')}${ib('trash-2', 'Забыть')}</div>`;
const setNav = (cur) =>
    `<nav class="col g4" aria-label="Мои настройки" style="width:224px;flex:none;padding:4px 14px">${[
        ['user', 'Профиль и вход', 'Login'],
        ['brain', 'Память', 'Memory'],
        ['message-square', 'Как отвечать', 'Folder'],
        ['key-round', 'Свои ключи', 'Keys'],
        ['bell', 'Уведомления', 'Notify'],
        ['keyboard', 'Вид и клавиши', 'Access'],
        ['download', 'Мои данные', 'Import'],
    ]
        .map(
            ([i, t, h]) =>
                `<a class="nav ${t === cur ? 'on' : ''}" ${t === cur ? 'aria-current="page"' : ''} href="${h}.dc.html">${ic(i)}${t}</a>`,
        )
        .join('')}</nav>`;
export const settings = (cur, body) =>
    desk(
        '',
        `${bar('Мои настройки', '', '')}<div class="r f1" style="align-items:stretch;min-height:0">${setNav(cur)}${body}</div>`,
    );
const memory = desk(
    '',
    `${bar('Мои настройки', '', '')}<div class="r f1" style="align-items:stretch;min-height:0">${setNav('Память')}<section class="col g24 f1" style="padding:8px 32px 22px 16px"><div class="r top sb g24"><div class="col g4"><h2 class="h2">Память</h2><p class="m" style="max-width:62ch">Здесь всё, что ИИ помнит о вас. Новый факт появляется, только когда вы соглашаетесь. Общие чаты этот список не видят.</p></div><div class="r g8"><span>Помнить</span>${sw(1, 'Помнить')}</div></div><div class="card r top g12" style="padding:14px 18px">${tag('Нужны вы', 'need')}<div class="f1"><p class="b">Запомнить: «Заказы отправляем по вторникам»?</p><p class="s m">Из чата «План подготовки», сегодня</p></div>${btn('Запомнить', 'sm p')}${btn('Только для этой папки', 'sm')}${btn('Нет', 'sm')}</div>
<div class="r top" style="gap:48px"><div class="f1"><h3 class="b">Везде, 4 факта</h3><div class="list">${fact('Пишите мне на «вы» и без восклицаний', 'Использован 41 раз', '2 дек')}${fact('Живу в Гданьске, цены нужны в злотых', 'Использован 18 раз', '2 дек')}${fact('Веду магазин и отвечаю покупателям', 'Использован 9 раз', '5 дек')}${fact('Не разбираюсь в бухгалтерии, объяснять с начала', 'Использован 3 раза', '11 дек')}</div></div><div style="width:360px"><h3 class="b">По папкам</h3><div class="list">${[
        ['Весенняя ярмарка', '3 факта, общие'],
        ['Поставщики', '5 фактов, общие'],
        ['Личное', '2 факта, только вам'],
    ]
        .map(
            ([a, b]) =>
                `<a href="Folder.dc.html" class="r sb" style="padding:12px 0"><span class="r g8">${ic('folder')}${a}</span><span class="s m">${b}</span></a>`,
        )
        .join('')}</div><div style="padding-top:14px">${btn('Забыть всё', 'sm bad')}</div></div></div></section></div>`,
);

const ecell = (t, ico, c, h, d, b) =>
    `<section class="card col g8" style="padding:16px 18px"><div class="r sb"><h2 class="s m">${t}</h2><span class="${c}">${ic(ico, 19)}</span></div><p class="b" style="font-size:16px">${h}</p><p class="m">${d}</p><div class="r g8 wrap" style="margin-top:auto">${b}</div></section>`;
const empty =
    bare(`<div class="col g24" style="padding:28px 40px;width:100%"><div><h1 class="h1">Пустые экраны и сбои</h1><p class="m">Каждый говорит, что случилось, что сохранилось и что сделать дальше</p></div><div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px;grid-auto-rows:minmax(0,1fr)" class="f1">
${ecell('Лупы, пусто', 'repeat', 'pri', 'Пока ничего не повторяется', 'Опишите задачу словами. Перед включением можно устроить репетицию.', btn('Сводка каждое утро', 'sm') + btn('Следить за страницей', 'sm'))}
${ecell('Входящие, пусто', 'inbox', 'pri', 'Решать нечего', 'Лупы работают, следующая запустится завтра в 08:00.', '')}
${ecell('Папка, пусто', 'folder', 'pri', 'В папке ещё нет чатов', 'Перетащите чат сюда или начните новый. Правила папки применятся сразу.', btn('Новый чат здесь', 'sm p', 'plus'))}
${ecell('Поиск, ничего нет', 'search', 'pri', 'Нет сообщений со словом «шликер»', 'Искали во всех папках, которые вам видны, и в архиве.', btn('Искать «глина»', 'sm') + btn('Спросить ИИ', 'sm'))}
${ecell('Картинка не получилась', 'image', 'badc', 'Модель не закончила рисунок', 'Мы не повторяем платный запуск сами. С вашего лимита ничего не списано.', btn('Повторить, $0,02', 'sm p') + btn('Другая модель', 'sm'))}
${ecell('Видео, неизвестно', 'film', 'badc', 'Провайдер не подтвердил запуск', 'Сцена могла начать рисоваться. Проверяем ещё 10 минут, $0,48 пока в резерве.', btn('Не ждать и повторить', 'sm'))}
${ecell('Артефакт сломался', 'layers', 'badc', 'Страница не открылась из-за ошибки в коде', 'Версия 5 работает, можно вернуться к ней.', btn('Вернуть версию 5', 'sm p') + btn('Попросить исправить, $0,05', 'sm'))}
${ecell('Подключение изменилось', 'plug', 'badc', '«Учёт печи» поменял описание действий', 'Оно остановлено, пока вы не посмотрите, что изменилось.', btn('Посмотреть изменения', 'sm p'))}
${ecell('Ссылка закрыта', 'link', 'm', 'Автор закрыл доступ к этой странице', 'Ваши комментарии сохранены у автора.', btn('Попросить доступ', 'sm'))}
${ecell('Вас убрали из чата', 'users', 'm', 'Марк убрал вас из «Подарочных наборов»', 'Личные черновики остались у вас.', btn('Открыть черновики', 'sm'))}
${ecell('Чат в корзине', 'trash-2', 'm', 'Удалится навсегда 24 января', 'До этого дня можно вернуть вместе с файлами.', btn('Вернуть', 'sm p') + btn('Удалить сейчас', 'sm bad'))}
${ecell('Обновление сервера', 'server', 'm', 'Новая версия готова', 'Сначала сделаем копию. Если что-то пойдёт не так, вернёмся к текущей версии.', btn('Обновить', 'sm p') + btn('Что нового', 'sm'))}
</div></div>`);

export const personal = {
    id: 'personal',
    name: '7. Вход, память, пустые экраны',
    screens: [
        { id: 'Login', title: 'Вход', html: login },
        { id: 'Import', title: 'Первый запуск: перенос чатов', html: imp },
        { id: 'Memory', title: 'Память под контролем', html: memory },
        { id: 'Empty', title: 'Пустые экраны и сбои', html: empty },
    ],
};
