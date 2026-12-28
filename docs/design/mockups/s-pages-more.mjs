// Настройки, вход, ссылки для гостей и админка
import * as L from './lib.mjs';
import { parts, old } from './s-native.mjs';
import { live, card, pad, grp, words, li, go, pick, fld, act, to, small, txt, stat, tiles, cols, col, table, bars, days, key, face, dots, def, set, adm, pages, setItems } from './s-pages.mjs';
const { ic, img, tag, av, ring } = L;
const { round, link, btn, when, ico, pic, time, arrow, composer } = parts;

/* ─── Настройки ─── */
const meterBig = (p) => `<div class="meter" style="height:12px;border-radius:6px"><i style="width:${p}%;border-radius:6px"></i></div>`;
def('Settings', 'Настройки', (t) => {
    if (t) return { bare: 1, body: '' };
    const row = ([k, i, n], v = '') => go(n, '', v, ico(i), `P${k}`);
    const by = Object.fromEntries(setItems.map((x) => [x[0], x]));
    return {
        back: 'PHome',
        body: `<a href="PProfile.dc.html" class="n-card r g12" style="padding:16px">${face('И', 'i', 60)}<span class="col f1"><span class="n-h">Ира</span><span class="m s">ira@glina.example</span></span>${arrow}</a>
<a href="PPlan.dc.html" class="n-card col g12" style="padding:16px"><span class="r sb"><span class="b">Plus</span><span class="m s">обновится 14 января</span></span>${meterBig(62)}<span class="m s">Израсходовано 62 %</span></a>
${card(row(by.Keys, '2') + row(by.Skills, '4') + row(by.Connections, '4') + row(by.Brand) + row(by.Memory, '4'))}${card(row(by.Notify) + row(by.Access) + row(by.Data) + row(by.Team, '3'))}${card(go('Архив', '', '', ico('archive'), 'PArchive'))}`,
    };
});
def('Profile', 'Профиль и вид', (t, s) =>
    set('Profile', {
        body: (() => {
            const me = grp('Профиль', card(fld('Ваше имя', 'Ира')));
            const team = grp('Команда', card(fld('Название', 'Глина')));
            const look = grp('На этом устройстве', card(`${pick('Язык', 'Русский')}<div class="col g8" style="padding:12px 16px 16px;border-top:1px solid var(--border)"><span class="b">Оформление</span>${s.seg('Оформление', ['Как в системе', 'Светлое', 'Тёмное'])}</div>`));
            const enter = grp('Клавиша Enter', s.seg('Клавиша Enter', ['Отправляет вопрос', 'Новая строка']), t ? 'Для подключённой клавиатуры.' : '');
            return t ? cols(1, me + team, look + enter, 'minmax(0,1fr)') : me + team + look + enter;
        })(),
        foot: btn('Сохранить', t ? 'p' : 'p f1'),
    }),
);
def('Access', 'Вход и безопасность', (t) =>
    set('Access', {
        body: (() => {
            const a = grp('Как вы входите', card(`${go('Почта', 'ira@glina.example', '', ico('mail'))}${go('Пароль', 'меняли 3 ноября', '', ico('lock'))}${go('Google', 'подключён', '', ico('globe'))}`));
            const b = grp('Где вы вошли', card(`${li(t ? 'Этот планшет' : 'Этот телефон', 'Гданьск, сейчас', '', ico('smartphone'))}${li('Chrome, ноутбук', 'Гданьск, сегодня в 09:40', small('Выйти'), ico('laptop'))}`));
            const c = pad(`<div class="col g12">${words('Чтобы сменить почту или пароль, войдите ещё раз', 'С прошлого входа прошло много времени.')}${small('Войти ещё раз', '', 'key-round')}</div>`);
            return t ? cols(1, a + b, c) : c + a + b;
        })(),
    }),
);
def('Plan', 'Тариф', (t) =>
    set('Plan', {
        body: (() => {
            const main = pad(`<div class="col g16"><div class="r sb top"><div><p class="n-h">Plus, $20 в месяц</p><p class="m s">Обновится 14 января</p></div>${tag('Работает', 'a')}</div><div><span class="n-big" style="font-size:52px">62 %</span><span class="m"> израсходовано</span></div>${meterBig(62)}<p class="m s">При таком темпе хватит до 11 января. Предупредим на 80 % и на 95 %.</p>${to('Сменить тариф', t ? 'TPlans' : 'PPlans', 'p')}</div>`);
            const what = grp('На что ушло', bars([['Чаты', '31 %', 50], ['Картинки и видео', '20 %', 32], ['Лупы', '11 %', 18]]));
            const pay = grp('Карта и чеки', card(`${go('Visa', 'последние цифры 4242', '', ico('credit-card'))}${go('Чеки', 'последний от 14 декабря', '', ico('receipt'))}`), 'Их хранит Paddle, наш платёжный сервис.');
            const end = card(li('Закончить подписку', 'Тариф проработает до 14 января, чаты и файлы останутся.', small('Закончить')));
            return t ? cols(1, main + what, pay + end, '340px') : main + what + pay + end;
        })(),
    }),
);
def('Plans', 'Сменить тариф', (t, s) => {
    const list = [
        ['Start', 10, 'около 400', '100', '5'],
        ['Plus', 20, 'около 900', '220', '20'],
        ['Pro', 50, 'около 2 500', '620', '50'],
        ['Max', 100, 'около 5 500', '1 370', '100'],
    ];
    s.add('plan: 2', `${list.map((_, i) => `p${i}: set({ plan: ${i} }), k${i}: s.plan === ${i} ? '0 0 0 3px var(--brand)' : 'none', v${i}: String(s.plan === ${i})`).join(', ')}, cta: ['Перейти на Start за $10', 'Ваш тариф', 'Перейти на Pro за $50', 'Перейти на Max за $100'][s.plan]`);
    const one = ([n, p, a, im, gb], i) =>
        `<button onClick="{{p${i}}}" aria-pressed="{{v${i}}}" class="n-card ${t ? 'col g16' : 'r g12'}" style="padding:${t ? '20px 16px' : '14px 18px'};box-shadow:{{k${i}}};text-align:left"><span class="col f1 g4"><span class="r g8 n-h">${n}${i === 1 ? tag('сейчас', 'a') : ''}</span>${t ? `<span class="n-big" style="margin:10px 0 14px">$${p}<span class="m" style="font-size:15px;font-weight:400;letter-spacing:0"> в месяц</span></span>` : ''}<span class="${t ? '' : 'm s'}" ${t ? 'style="font-size:15px;white-space:nowrap"' : ''}>${a} ответов${t ? '' : `, ${gb} ГБ`}</span>${t ? `<span>или ${im} картинок</span><span>${gb} ГБ для файлов</span>` : ''}</span>${t ? '' : `<span class="n-big" style="font-size:28px">$${p}</span>`}</button>`;
    const own = card(`<a href="${t ? 'T' : 'P'}Keys.dc.html" class="n-row" style="min-height:76px">${ico('key-round', 'a')}${words('Есть свой ключ?', 'Тогда тариф не нужен: сервис бесплатный, а за модели вы платите прямо их владельцу.')}${arrow}</a>`);
    const lead = `<p class="m" style="padding:0 8px;${t ? 'font-size:17px;max-width:640px' : ''}">Все модели и все функции есть в каждом тарифе. Разница только в объёме.</p>`;
    return { kind: 'set', on: 'Plan', title: 'Сменить тариф', back: 'PPlan', tback: 'TPlan', foot: `<a class="n-btn p ${t ? '' : 'f1'}" href="${t ? 'T' : 'P'}PlanDone.dc.html">{{cta}}</a>`, body: `${lead}<div ${t ? 'style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;padding:3px"' : 'class="col g8" style="padding:3px"'}>${list.map(one).join('')}</div>${own}<p class="m s" style="padding:0 8px">Ответы посчитаны для обычных вопросов к Claude Sonnet 5.6. Объём общий, тратьте его на что хотите.</p>` };
});
// Одно сообщение по центру экрана
const solo = (t, icon, title, text, acts, extra = '') => ({
    bare: 1,
    body: t
        ? `<main class="col f1" style="align-items:center;justify-content:center"><div class="col g16" style="width:480px;padding:40px;border-radius:36px;background:var(--card)">${icon}<h1 class="n-title" style="font-size:32px">${title}</h1>${txt(text, 'color:var(--muted-foreground)')}${extra}<div class="col g8" style="margin-top:12px">${acts}</div></div></main>`
        : `<main class="col f1" style="padding:0 20px 40px"><div class="col g16 f1" style="justify-content:center;--accent:var(--card)">${icon}<h1 class="n-title">${title}</h1>${txt(text, 'color:var(--muted-foreground)')}${extra}</div><div class="col g8" style="--accent:var(--card)">${acts}</div></main>`,
});
const bigIco = (i, c = 'a') => `<span class="n-ico ${c}" style="width:72px;height:72px;border-radius:24px">${ic(i, 34)}</span>`;
def('PlanDone', 'Оплата прошла', (t) => solo(t, bigIco('check'), 'Pro ваш', 'Оплата прошла, тариф уже работает. Чек пришёл на почту.', to('Перейти к чатам', t ? 'TNew' : 'PHome', 'p') + to('Посмотреть тариф', t ? 'TPlan' : 'PPlan')));
def('Keys', 'Свои ключи', (t) =>
    set('Keys', {
        body: (() => {
            const lead = `<p class="m" style="padding:0 8px">Со своим ключом сервис бесплатный, а за модели вы платите их владельцу по его ценам.</p>`;
            const have = grp('Подключены', card(`${li('OpenRouter', 'Ключ …c41f работает', t ? small('Заменить') + round('trash-2', 'Удалить ключ OpenRouter', 'q') : dots('Действия: OpenRouter'), ico('check', 'a'))}${li('OpenAI', 'Ключ …e2b8 больше не принимают', small('Заменить', 'p'), `<span class="n-ico badc" style="background:var(--bad-soft)">${ic('triangle-alert', 20)}</span>`)}`));
            const add = grp('Можно добавить', card(['Anthropic', 'DeepSeek', 'xAI'].map((n) => li(n, '', small('Добавить'))).join('')), 'Ключ хранится зашифрованным, показать его снова нельзя даже вам.');
            const cap = grp('Предел на месяц', card(`${fld('Остановиться, когда месяц стоит больше', '$30')}${li('В этом месяце', '', '<span class="b num">$3,12</span>')}`), 'Чтобы забытый луп не потратил лишнего.');
            return t ? lead + cols(1, have + add, cap) : lead + have + add + cap;
        })(),
    }),
);
const skills = [
    ['Карточка изделия', 'Описание, ценник и пост по фото', 'camera'],
    ['Разбор статьи', 'Три модели читают и спорят', 'book-open'],
    ['Калькуляция набора', 'Цена с коробкой и наценкой 40 %', 'receipt'],
    ['Созвон в задачи', 'Кто, что и к какому дню обещал', 'audio-lines'],
];
def('Skills', 'Умения', (t) =>
    set('Skills', {
        right: t ? '' : link('plus', 'Новое умение', 'PSkill', '', 22),
        tfoot: to('Новое умение', 'TSkill', 'p', 'plus'),
        body: (() => {
            const mine = grp('Мои и общие', card(skills.map(([n, d, i], k) => `<a href="${t ? 'T' : 'P'}Skill.dc.html" class="n-row" style="min-height:68px">${ico(i, k ? '' : 'a')}${words(n, d)}${k === 2 ? `<span class="m" title="Видно пространству">${ic('users', 18)}</span>` : ''}${arrow}</a>`).join('')), 'Вызываются через / в любом чате.');
            const ready = grp('Готовые', card([['Краткий пересказ', 'Файл, ссылка или длинное письмо'], ['Вопросы к договору', 'Что спросить до подписи'], ['Меню на неделю', 'По фото холодильника']].map(([n, d]) => li(n, d, small('Взять'))).join('')));
            return t ? cols(1, mine, ready, 'minmax(0,1fr)') : mine + ready;
        })(),
    }),
);
def('Skill', 'Карточка изделия', (t, s) =>
    ({
        kind: 'set',
        on: 'Skills',
        back: 'PSkills',
        tback: 'TSkills',
        sub: 'Версия 3',
        right: dots('Версии и удаление'),
        foot: `${btn('Запустить', t ? '' : 'f1', 'play')}${btn('Сохранить', t ? 'p' : 'p f1')}`,
        body: (() => {
            const how = grp('', card(`${fld('Что получится', 'Описание, ценник и пост по фото')}${fld('Как это делать', 'По фото изделия напиши три текста: для каталога, ценника и Instagram. Каталог до 50 слов, ценник в две строки, пост с вопросом в конце. Не пиши «уникальный». Всегда говори, можно ли в посудомойку. Если размера нет, не придумывай его.', { rows: t ? 6 : 8 })}`));
            const asks = grp('Что спросит каждый раз', card(`${[['Фото', 'файл или фото'], ['Название', 'одна строка'], ['Цена', 'одна строка']].map(([n, d], i) => li(n, d, i < 2 ? '<span class="m s">обязательно</span>' : '')).join('')}<div style="padding:4px 16px;border-top:1px solid var(--border)">${act('Добавить поле', 'plus')}</div>`));
            const who = grp('Кто видит', s.seg('Кто видит', ['Только я', 'Всё пространство']), 'Каждый запускает его в своих чатах и за свой лимит.');
            return t ? cols(1, how, asks + who, '340px') : how + asks + who;
        })(),
    }),
);
const mail = (t, s) =>
    `${grp('Что можно делать', card([['Читать письма', 0], ['Готовить черновики', 0], ['Отправлять знакомым', 1], ['Удалять письма', 2]].map(([n, on]) => `<div class="col g8" style="padding:12px 16px 14px;border-top:1px solid var(--border)"><span class="b">${n}</span>${s.seg(n, ['Без спроса', 'Спрашивать', 'Никогда'], on)}</div>`).join('')), 'Удаление всегда спрашивает, даже если выбрано «Без спроса».')}${grp('Где работает', card(`${li('В моих чатах', '', s.toggle('В моих чатах'))}${li('В общих чатах', 'Только по моей просьбе', s.toggle('В общих чатах', false))}${li('В лупах', '', s.toggle('В лупах'))}`))}`;
const services = [
    ['Почта', 'ira@glina.example', 'mail', tag('Работает', 'ok', 'check')],
    ['Почта, заказы', 'zakaz@glina.example', 'mail', tag('Войти', 'need')],
    ['Календарь', 'встреча сегодня в 15:00', 'calendar', tag('Работает', 'ok', 'check')],
    ['Магазин', 'подключил Марк', 'store', tag('Для всех', 'a')],
];
const canAdd = [['Notion', 'Искать, читать и писать страницы', 'file-text'], ['Todoist', 'Задачи и проекты', 'list'], ['Airtable', 'Таблицы и записи', 'table']];
def('Connections', 'Подключения', (t, s) =>
    set('Connections', {
        right: t ? '' : round('plus', 'Добавить по адресу', '', '', 22),
        tfoot: btn('По адресу', '', 'link'),
        body: (() => {
            const have = grp('Подключено', card(services.map(([n, d, i, g], k) => (t ? `<div class="n-row" style="${k ? '' : 'background:var(--brand-soft)'}">${ico(i, k ? '' : 'a')}${words(n, d)}</div>` : `<a href="PConnection.dc.html" class="n-row">${ico(i)}${words(n, d)}${g}</a>`)).join('')));
            const more = grp('Можно добавить', card(canAdd.map(([n, d, i]) => li(n, d, t ? round('plus', `Добавить ${n}`, 'q') : small('Добавить'), ico(i))).join('')));
            return t ? `<div style="display:grid;grid-template-columns:330px minmax(0,1fr);gap:20px;align-items:start">${col(have + more)}${col(mail(t, s))}</div>` : have + more;
        })(),
    }),
);
def('Connection', 'Почта', (t, s) => (t ? { bare: 1, body: '' } : { back: 'PConnections', sub: 'ira@glina.example', body: mail(t, s) + card(`<div style="padding:4px 16px">${act('Отключить и забыть доступ').replace('n-link', 'n-link badc').replace('class="n-link badc g8"', 'class="n-link g8" style="color:var(--bad)!important"')}</div>`) }));
def('Brand', 'Бренд', (t) =>
    set('Brand', {
        foot: btn('Сохранить', t ? 'p' : 'p f1'),
        body: (() => {
            const colors = [['Основной', '#22245C'], ['Акцент', '#CF3A2A'], ['Текст', '#1D1D28'], ['Фон', '#FBF6EA']];
            const logo = grp('Логотип', card(`<div class="r g16" style="padding:16px"><span class="r" style="width:88px;height:88px;border-radius:22px;background:#fbf6ea;color:#22245c;justify-content:center;font:600 22px 'Unbounded',sans-serif">глина</span><div class="col g4">${act('Выбрать картинку', 'upload')}<span class="m s">PNG, JPEG, WebP или SVG, до 300 КБ</span></div></div>`));
            const pal = grp('Цвета', card(`<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px;padding:16px">${colors.map(([n, c]) => `<button class="col g6" aria-label="${n}: ${c}"><span style="height:64px;border-radius:18px;background:${c};box-shadow:var(--ring)"></span><span class="b" style="font-size:13px">${n}</span></button>`).join('')}</div>${pick('Шрифт', 'Округлый')}`));
            const voice = grp('Как звучат ваши тексты', card(fld('Тон', 'Просто, как говорим с покупателем за прилавком. Называем материал и температуру обжига. Не пишем «уникальный» и «премиальный».', { rows: t ? 4 : 5 })));
            const look = grp('Как это выглядит', `<div style="padding:26px 24px;border-radius:24px;background:#fbf6ea;color:#1d1d28"><p style="font:600 ${t ? 28 : 26}px/1.15 'Unbounded',sans-serif;color:#22245c">Кружки выходят в люди</p><p style="margin-top:12px;font-size:17px">Кружка на 300 мл. Обожгли при 1240 градусах, <span style="color:#b32f20;font-weight:500">можно в посудомойку.</span></p></div>`);
            return t ? cols(1, logo + pal, look + voice, 'minmax(0,1fr)') : look + logo + pal + voice;
        })(),
    }),
);
def('Memory', 'Память', (t, s) =>
    set('Memory', {
        body: (() => {
            const facts = [['Пишите мне на «вы» и без восклицаний', 'из чата, 2 декабря'], ['Живу в Гданьске, цены нужны в злотых', 'из чата, 2 декабря'], ['Веду магазин и отвечаю покупателям', '5 декабря'], ['Не разбираюсь в бухгалтерии, объяснять с начала', '11 декабря']];
            const sw = card(li('Помнить', 'Общие чаты этот список не видят.', s.toggle('Помнить')));
            const add = grp('Что запомнить', card(`${fld('Одной строкой', 'Например: цены в евро', { hint: 1 })}<div style="padding:0 16px 8px">${act('Добавить', 'plus')}</div>`));
            const all = grp('Помним о вас', card(facts.map(([a, b]) => li(a, b, t ? round('pencil', 'Изменить', 'q') + round('trash-2', 'Забыть', 'q') : dots('Изменить или забыть'))).join('')));
            return t ? cols(1, all, sw + add) : sw + add + all;
        })(),
    }),
);
def('Data', 'Ваши данные', (t) =>
    set('Data', {
        body: (() => {
            const steps = ['В ChatGPT или Claude откройте настройки, найдите раздел о данных и попросите экспорт.', 'Вам пришлют письмо со ссылкой. Скачайте архив и не распаковывайте его.', 'Выберите архив здесь. Картинки и файлы из него останутся на вашем устройстве.'];
            const a = grp('Перенести чаты из ChatGPT или Claude', pad(`<div class="col g16">${steps.map((x, i) => `<div class="r g12 top"><span class="n-ico b" style="width:32px;height:32px;border-radius:50%">${i + 1}</span><p class="f1">${x}</p></div>`).join('')}${btn('Выбрать архив', 'p', 'upload')}</div>`));
            const b = grp('Забрать всё с собой', pad(`<div class="col g16"><p>Один архив с вашими чатами, файлами, страницами, таблицами, умениями и памятью.</p>${btn('Скачать всё', '', 'download')}</div>`));
            return t ? cols(1, a, b, 'minmax(0,1fr)') : a + b;
        })(),
    }),
);
def('Notify', 'Уведомления', (t, s) =>
    set('Notify', {
        body: (() => {
            const about = grp('О чём писать', card([['Нужно моё решение', 'Действие ждёт вашего «да»'], ['Лупа принесла новое или сломалась', 'Без изменений не пишем'], ['Расходы', 'Лимиты и просьбы их поднять'], ['Люди', 'Кто-то поделился с вами или присоединился']].map(([a, b], i) => li(a, b, s.toggle(a, i < 3))).join('')));
            const quiet = grp('Тихие часы', card(`${li('Тишина с', '', '<span class="tag num" style="height:34px;font-size:16px">21:00</span>')}${li('до', '', '<span class="tag num" style="height:34px;font-size:16px">08:00</span>')}`), 'Что придёт в это время, подождёт во «Входящих» без звука.');
            const lock = grp('На заблокированном экране', s.seg('На заблокированном экране', ['Скрывать текст', 'Показывать текст']));
            const dev = grp('Это устройство', card(li('Уведомления приходят сюда', '', small('Проверить'))));
            return t ? cols(1, about + dev, quiet + lock, '340px') : about + quiet + lock + dev;
        })(),
    }),
);
def('Team', 'Команда', (t) =>
    set('Team', {
        body: (() => {
            const people = [['Марк', 'mark@glina.example', 'Владелец', 'М', ''], ['Ира', 'ira@glina.example', 'Участник', 'И', 'i'], ['Лена', 'lena@glina.example', 'Участник', 'Л', 'l']];
            const all = grp('Люди', card(people.map(([n, m, r, l, c], i) => li(n, m, `<span class="m s">${r}</span>${i ? dots(`Действия: ${n}`) : '<span style="width:44px"></span>'}`, face(l, c))).join('')));
            const inv = grp('Пригласить по почте', card(`${fld('Почта', 'name@example.com', { hint: 1, type: 'email' })}<div style="padding:4px 16px 14px">${btn('Пригласить', 'p', 'user-plus', '', 'width:100%')}</div>`), 'Ссылка работает 7 дней.');
            const wait = grp('Приглашены', card(li('pavel@pech.example', 'до 3 января', small('Отменить'))));
            return t ? cols(1, all + wait, inv) : inv + all + wait;
        })(),
    }),
);

/* ─── Вход и ссылки ─── */
const mark = (s = 56) => `<span class="av w" style="width:${s}px;height:${s}px;border-radius:${Math.round(s * 0.3)}px;font-size:${Math.round(s * 0.36)}px">Ч</span>`;
def('Landing', 'Первая страница', (t, s) => {
    const h = 'Один чат для всех ваших моделей ИИ';
    const p = 'Спрашивайте, сравнивайте ответы, делайте документы и страницы, отдавайте работу, которая повторяется.';
    const [bar, two] = s.seg('Чей ответ', ['Claude Opus 5.6', 'GPT-6.3 Astra'], 0, [txt('Берём 120 изделий. Кружек и ваз хватает, а 12 синих тарелок и 4 миски нужно сделать.'), txt('Не хватает тарелок и мисок: 12 и 4. Начните с тарелок, им нужен второй обжиг.')]);
    const demo = `<div class="col g16" style="padding:20px;border-radius:30px;background:var(--card);box-shadow:var(--shadow)"><div class="n-me">Что взять на ярмарку и что успеть сделать?</div>${bar}<div style="min-height:104px">${two}</div><p class="m s r g8">${ic('book-open', 16)}2 источника, $0,07</p></div>`;
    const cta = `<div class="col g8">${to('Создать аккаунт', t ? 'TEnter' : 'PEnter', 'p', '', 'height:56px;border-radius:28px')}<p class="m s" style="text-align:center">Аккаунт бесплатный. Карта не нужна.</p></div>`;
    const feats = [['book-open', 'Источники, которые можно открыть', 'Ссылка ведёт к тому самому месту, откуда взяты слова.'], ['layers', 'Документы, таблицы и страницы', 'Нажмите на любые слова и поправьте их.'], ['repeat', 'Лупы', 'Работают сами и пишут, только когда есть что сказать.']];
    return t
        ? { bare: 1, body: `<main class="col f1" style="padding:30px 52px 40px;justify-content:space-between"><header class="r sb"><span class="r g12 n-h">${mark(40)}Чат</span><span class="r g8" style="--accent:var(--card)">${to('Тарифы', 'TPlans')}${to('Войти', 'TEnter')}</span></header><div style="display:grid;grid-template-columns:1fr 480px;gap:52px;align-items:center"><div class="col g24"><h1 class="n-title" style="font-size:56px;line-height:1.04">${h}</h1><p style="font-size:20px;line-height:1.45" class="m">${p}</p><div style="width:300px">${cta}</div></div>${demo}</div><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:24px">${feats.map(([i, a, b]) => `<div class="r g12 top"><span class="pri">${ic(i, 24)}</span>${words(a, b)}</div>`).join('')}</div></main>` }
        : { bare: 1, body: `<main class="col f1 g24" style="padding:54px 16px 34px"><header class="r sb"><span class="r g12 n-h">${mark(40)}Чат</span><span style="--accent:var(--card)">${to('Войти', 'PEnter', '', '', 'height:44px')}</span></header><div class="col g12" style="padding:8px 4px 0"><h1 class="n-title" style="font-size:38px;line-height:1.06">${h}</h1><p class="m" style="font-size:17px">${p}</p></div>${demo}<div style="margin-top:auto">${cta}</div></main>` };
});
def('Enter', 'Вход', (t) => {
    const form = `<div class="col g12" style="--accent:var(--card)">${btn('Продолжить с Google', '', 'globe', '', 'height:54px;border-radius:27px')}<p class="m s" style="text-align:center">или</p>${card(fld('Почта', 'name@example.com', { hint: 1, type: 'email' }))}${to('Дальше', t ? 'TNew' : 'PHome', 'p', '', 'height:54px;border-radius:27px')}<p class="m s" style="text-align:center;padding-top:8px">Нет аккаунта? <button class="n-link" style="min-height:32px;padding:0 6px!important">Создать</button></p></div>`;
    return t
        ? { bare: 1, body: `<div style="position:relative;width:560px;margin:10px 0 10px 10px;border-radius:26px;overflow:hidden">${img('cups', '', 'position:absolute;inset:0;width:100%;height:100%;border-radius:0;object-position:22% 50%')}</div><main class="col f1" style="justify-content:center;padding:0 100px"><div class="col g24">${mark()}<h1 class="n-title">Войти</h1>${form}</div></main>` }
        : { bare: 1, body: `<main class="col f1 g24" style="padding:96px 20px 40px">${mark(64)}<h1 class="n-title">Войти</h1><div style="margin-top:auto">${form}</div></main>` };
});
const trio = `<span class="r">${face('М', '', 56)}<span style="margin-left:-12px;border-radius:50%;box-shadow:0 0 0 4px var(--card)">${face('И', 'i', 56)}</span><span style="margin-left:-12px;border-radius:50%;box-shadow:0 0 0 4px var(--card)">${face('Л', 'l', 56)}</span></span>`;
def('Invite', 'Приглашение в команду', (t) => solo(t, trio, 'Присоединиться к «Глине»', 'Марк зовёт вас в команду. Ваши чаты остаются личными: команда их не видит.', to('Присоединиться', t ? 'TNew' : 'PHome', 'p') + btn('Не сейчас')));
def('ChatInvite', 'Приглашение в чат', (t) => solo(t, trio, 'Войти в чат «Подарочные наборы»', 'Ира зовёт вас писать в нём. Когда вы спрашиваете модель, ответ идёт в ваш расход.', to('Присоединиться', t ? 'TChat' : 'PChat', 'p') + btn('Не сейчас'), `<p class="r g12 top s">${ic('lock', 20)}<span>Ваши чаты, файлы и память остаются только вашими.</span></p>`));
def('Guest', 'Страница для гостя', (t) => {
    const order = card([['Глазурь белая', '12 кг по 36 zł', '432 zł'], ['Глина с шамотом', '10 кг по 9 zł', '90 zł'], ['Всего', '22 кг', '522 zł']].map(([a, b, c]) => li(a, b, `<span class="b num">${c}</span>`)).join(''));
    const talk = `<div class="col g12"><div class="r g12 top">${face('И', 'i')}<div class="f1">${words('Ира', 'вчера')}${txt('Павел, глина та же, что в октябре? И подтвердите бесплатную доставку, пожалуйста.', 'margin-top:4px')}</div></div><div class="r g12 top">${face('П', 'k')}<div class="f1">${words('Павел', '10:05')}${txt('Да, та же. Доставка бесплатная, привезём 8 января.', 'margin-top:4px')}</div></div></div>`;
    const yes = pad(`<div class="col g12">${words('Подтвердить заказ', '22 кг на 522 zł, доставка 8 января. Отменить можно до 30 декабря.')}<div class="r g8">${btn('Изменить', 'f1')}${btn('Подтверждаю', 'p f1')}</div></div>`);
    const head = `<div class="r g12">${face('Гл', 'w', 44)}${words('Мастерская «Глина»', 'Вы вошли как Павел, гость до 31 декабря')}</div>`;
    const h1 = `<div><h1 class="n-title" style="font-size:${t ? 34 : 28}px">Заказ глазури и глины</h1><p class="m" style="margin-top:6px">Проверьте количество и подтвердите до 30 декабря.</p></div>`;
    const reply = `<div class="n-comp n-glass f1"><label class="f1" style="padding-left:14px"><input aria-label="Ответ Ире" placeholder="Написать Ире" style="width:100%;height:44px;border:0;background:none;font:inherit"></label>${round('arrow-up', 'Отправить', 'b')}</div>`;
    return t
        ? { bare: 1, body: `<main class="col f1 g24" style="padding:34px 60px">${head}${h1}${cols(1, order + pad(talk + `<div style="margin-top:18px">${reply}</div>`), yes + `<p class="m s" style="padding:0 8px">Другие чаты, файлы и память мастерской вам не видны.</p>`, '360px')}</main>` }
        : { bare: 1, body: `<main class="col g16" style="padding:54px 16px 110px">${head}${h1}${order}${yes}${talk}</main><div class="n-bar">${reply}</div>` };
});
def('Shared', 'Страница по ссылке', (t) => {
    const poster = `<div style="background:#f6c945;color:#22245c;height:100%;padding:${t ? '56px 64px' : '30px 22px'};display:flex;flex-direction:column;justify-content:space-between;font-family:'Unbounded','Geist',sans-serif"><div><p style="font-size:${t ? 18 : 14}px;font-weight:500">Посуда, которую сделали мы сами</p><p style="font-size:${t ? 96 : 44}px;line-height:1;font-weight:700;letter-spacing:-.04em;margin-top:${t ? 24 : 16}px">Весенняя<br>ярмарка</p></div>${img('cups', 'Чашки мастерской', `width:100%;height:${t ? 260 : 250}px;border-radius:24px;object-position:20% 70%`)}<p style="font-size:${t ? 44 : 30}px;font-weight:700">21 марта</p></div>`;
    const note = 'Этой страницей поделился человек. Мы её не проверяли.';
    return { bare: 1, body: t ? `<main class="col f1"><div class="f1">${poster}</div><footer class="r g12" style="padding:14px 24px 20px;background:var(--background)"><p class="m f1">${note}</p>${btn('Скачать', '', 'download')}${to('Сделать своё', 'TLanding', 'p')}</footer></main>` : `<main class="col f1"><div class="f1" style="padding-top:44px;background:#f6c945">${poster}</div><footer class="col g12" style="padding:14px 16px 32px;background:var(--background)"><p class="m s" style="text-align:center">${note}</p><div class="r g8">${btn('Скачать', 'f1', 'download')}${to('Сделать своё', 'PLanding', 'p f1')}</div></footer></main>` };
});
def('Legal', 'Правила и данные', (t, s) => {
    const list = (a) => `<ul class="col g12">${a.map(([b, x]) => `<li style="font-size:17px;line-height:1.5"><span class="b">${b}</span> ${x}</li>`).join('')}</ul>`;
    const priv = `<div class="col g16" lang="en"><h1 class="n-title">Privacy policy</h1><p class="m">Last changed on 26 December 2026.</p><h2 class="n-h">What we keep</h2>${list([['Your account:', 'name, email address, language and the settings you choose.'], ['Your work:', 'chats, files, pictures, recordings, documents, tables, pages, skills, scheduled tasks and the facts you ask to remember.'], ['Connections:', 'the services and model keys you connect. Their secrets are stored encrypted and are never shown again.'], ['Use of the service:', 'which model answered, how many words went in and out, what it cost and when.']])}<p style="font-size:17px;line-height:1.5">We do not sell your data, show advertising or train models on your work.</p></div>`;
    const stub = (n, x) => `<div class="col g16" lang="en"><h1 class="n-title">${n}</h1><p class="m">Last changed on 26 December 2026.</p>${x.map(([a, b]) => `<h2 class="n-h">${a}</h2>${txt(b)}`).join('')}</div>`;
    const [bar, text] = s.seg('Документ', ['Данные', 'Условия', 'Возврат'], 0, [priv, stub('Terms of service', [
        ['Your account', 'You must be at least 16 years old and give a real email address. Keep your sign-in details to yourself: you answer for what is done from your account.'],
        ['Your work belongs to you', 'What you write, upload and create here stays yours. You allow us to store it and to send it to the models and services you use, only so that the service can work.'],
        ['Answers of models', 'They can be wrong, incomplete or similar to the results of other people. Check what matters before you rely on it.'],
    ]), stub('Refunds', [
        ['The first 14 days', 'You can ask for your money back within 14 days of buying your first plan.'],
        ['Renewals', 'If a plan renewed and you did not use it after that, write to us within 14 days of the renewal and we will return the payment.'],
        ['If something went wrong', 'If you were charged twice, or the service did not work for a long time through our fault, we return the money whenever you tell us about it.'],
    ])]);
    return t ? { bare: 1, body: `<main class="col f1" style="background:var(--background)"><header class="r sb" style="padding:30px 40px 10px"><span class="r g12 n-h">${mark(40)}Чат</span><div style="width:380px">${bar}</div></header><div data-scroll style="width:700px;margin:0 auto;padding:36px 0">${text}</div></main>` } : { back: 'PLanding', title: 'Документы', white: 1, body: `${bar}<div style="padding:12px 8px">${text}</div>` };
});
def('Error', 'Здесь ничего нет', (t) => solo(t, bigIco('search', ''), 'Здесь ничего нет', 'Страницу удалили, или в ссылке ошибка.', to('К чатам', t ? 'TNew' : 'PHome', 'p')));

/* ─── Админка ─── */
const passForm = (t, title, text, fields, cta) => ({
    bare: 1,
    body: `<main class="col f1" style="justify-content:center;align-items:${t ? 'center' : 'stretch'};padding:0 ${t ? 0 : 20}px"><div class="col g16" style="${t ? 'width:440px' : ''}">${mark(64)}<h1 class="n-title">${title}</h1>${txt(text, 'color:var(--muted-foreground)')}${card(fields)}${to(cta, t ? 'TOverview' : 'POverview', 'p', '', 'height:54px;border-radius:27px')}</div></main>`,
});
def('ALogin', 'Вход для админа', (t) => passForm(t, 'Вход для админа', 'Для тех, кто ведёт сервис.', fld('Почта', 'oleg@chat.example', { type: 'email' }) + fld('Пароль', '••••••••••••', { type: 'password' }), 'Войти'));
def('AWelcome', 'Выберите пароль', (t) => passForm(t, 'Здравствуйте, Олег', 'Выберите пароль для админки. Входить вы будете как oleg@chat.example.', fld('Пароль', 'Не короче 10 символов', { hint: 1, type: 'password' }), 'Сохранить и войти'));
const spent = [38, 44, 31, 52, 48, 22, 20, 56, 61, 49, 58, 63, 30, 27, 60, 66, 71, 58, 64, 35, 32, 74, 80, 69, 52, 40, 46];
const income = [30, 42, 18, 36, 48, 12, 10, 40, 22, 34, 44, 28, 16, 72, 38, 26, 48, 34, 30, 14, 20, 46, 32, 24, 18, 12, 16];
def('Overview', 'Обзор', (t, s) =>
    adm('Overview', {
        body: (() => {
            const [bar, chart] = s.seg('Что показать', ['Расходы', 'Ответы', 'Люди'], 0, [days(150, spent, null, 'Расходы по дням, декабрь'), days(150, income, null, 'Ответы по дням, декабрь'), days(150, spent.map((x) => x * 0.8), null, 'Люди по дням, декабрь')]);
            const top = tiles(t, [stat('Потрачено за месяц', '$480', 'сегодня $21,40'), stat('Осталось у провайдеров', '$61', 'OpenRouter'), stat('Работали в этом месяце', '105', 'сегодня 38'), stat('Платные подписки', '64', 'за неделю +4')]);
            const graph = pad(`<div class="${t ? 'r sb' : 'col g12'}" style="margin-bottom:16px"><h2 class="n-h">Декабрь</h2><div style="${t ? 'width:320px' : ''}">${bar}</div></div>${chart}<div class="r sb m s" style="margin-top:8px"><span>1 декабря</span><span>сегодня</span></div>`);
            const what = grp('На что', bars([['Чаты', '$271', 100], ['Картинки', '$118', 44], ['Лупы', '$63', 23], ['Видео', '$28', 10]]));
            const ok = card(li('Счёт сходится', 'Поставщик насчитал столько же, сколько записали мы.', '', ico('check', 'a')));
            return t ? top + cols(1, graph, what + ok) : top + graph + what + ok;
        })(),
    }),
);
const clients = [['Ира Глина', 'ira@glina.example', 'Plus', 310, '$5,58'], ['Павел Орлов', 'pavel@pech.example', 'Pro', 742, '$18,90'], ['Анна Левицка', 'anna@studio.example', 'Start', 96, '$1,14'], ['Томаш Вуйцик', 'tomasz@sklep.example', 'Проба', 21, '$0,27'], ['Марк Сад', 'mark@sad.example', 'Max', 1904, '$41,20'], ['Лена Ткач', 'lena@tkani.example', 'Plus', 402, '$7,30']];
const find = (ph) => `<label class="r g8 m" style="height:48px;padding:0 16px;border-radius:24px;background:var(--card);flex:none">${ic('search', 19)}<input aria-label="${ph}" placeholder="${ph}" style="flex:1;min-width:0;height:44px;border:0;background:none;font:inherit;color:var(--foreground)"></label>`;
def('Accounts', 'Клиенты', (t, s) =>
    adm('Accounts', {
        sub: t ? 'Всего 312, за неделю 14 новых' : '',
        right: t ? '' : round('sliders-horizontal', 'Сортировка и фильтр'),
        tfoot: btn('Сначала новые', '', 'sliders-horizontal'),
        body: `${find('Имя, почта или ID')}${table(
            t,
            ['Название', 'Тариф', 'Запросы', 'За месяц'],
            clients.map(([n, m, p, q, c]) => [`<a href="TAccount.dc.html" class="col"><span class="b">${n}</span><span class="m s">${m}</span></a>`, tag(p, p === 'Проба' ? '' : 'a'), q, c]),
            ([n, p, q, c]) => `<a href="PAccount.dc.html" class="n-row n-l">${n.replace('<a href="TAccount.dc.html"', '<span').replace('class="col"', 'class="col f1"').replace('</a>', '</span>')}<span class="col" style="align-items:flex-end;gap:4px"><span class="b num">${c}</span>${p}</span></a>`,
        )}${card(li('Любой может создать аккаунт', 'Регистрация открыта', s.toggle('Любой может создать аккаунт')))}`,
    }),
);
def('Account', 'Ира Глина', (t) =>
    ({
        kind: 'adm',
        on: 'Accounts',
        back: 'PAccounts',
        tback: 'TAccounts',
        sub: 'ira@glina.example',
        right: t ? '' : dots('Действия с аккаунтом'),
        tfoot: btn('Заблокировать', '', 'lock'),
        body: (() => {
            const top = tiles(t, [stat('Тариф', 'Plus', 'оплачен до 14 января'), stat('Расход за месяц', '$5,58', 'из $9,00')].concat(t ? [stat('С нами', '3 ноября', 'сегодня в 10:44')] : []));
            const use = grp('Расходы в декабре', bars([['Чаты', '$2,79', 100], ['Картинки', '$1,53', 55], ['Лупы', '$0,99', 35], ['Речь в текст', '$0,27', 10]]));
            const info = card(`${fld('Название', 'Глина')}${li('Часы компьютера', '', '<span class="m">0 из 0</span>')}${t ? '' : li('С нами', 'с 3 ноября', '<span class="m s">сегодня в 10:44</span>')}`);
            const hist = grp('История', card([['Оплата $20', '14 декабря'], ['Перешла со Start на Plus', '14 ноября'], ['Проба закончилась, выбрала Start', '5 ноября']].map(([a, b]) => li(a, b)).join('')));
            return t ? top + cols(1, use, info + hist) : top + use + info + hist;
        })(),
    }),
);
def('APlans', 'Тарифы', (t, s) =>
    adm('APlans', {
        foot: undefined,
        right: t ? '' : round('plus', 'Новый тариф', '', '', 22),
        tfoot: btn('Новый тариф', '', 'plus') + btn('Сохранить', 'p'),
        body: (() => {
            const rows = [['Start', '$10', '$4', '5 ГБ', 3, 28, '69 %', '48 %'], ['Plus', '$20', '$9', '20 ГБ', 10, 22, '69 %', '45 %'], ['Pro', '$50', '$25', '50 ГБ', 30, 11, '68 %', '41 %'], ['Max', '$100', '$55', '100 ГБ', 100, 3, '65 %', '36 %']];
            const list = table(t, ['Тариф', 'Цена', 'Моделей внутри', 'Файлы', 'Лупы', 'Люди', 'Нам, если половина', 'Если всё'], rows.map((r) => [`<span class="n-h">${r[0]}</span>`, ...r.slice(1)]), (r) => `<button class="n-row n-l" style="min-height:76px"><span class="col f1">${r[0]}<span class="m s">внутри ${r[2]}, ${r[3]}, лупов ${r[4]}</span></span><span class="col" style="align-items:flex-end"><span class="n-h">${r[1]}</span><span class="m s">людей ${r[5]}</span></span><span class="m">${ic('chevron-right', 18)}</span></button>`);
            const pay = card(li('Paddle принимает оплату', 'Комиссия 5 % и $0,50 с платежа', '', ico('check', 'a')));
            const trial = grp('Проба для новых', card(fld('Моделей, $, один раз', '0,30') + fld('Комиссия поставщика моделей, %', '5,5')));
            const own = grp('Свои ключи', card(li('Можно работать на своих ключах', '', s.toggle('Можно работать на своих ключах'))));
            return t ? list + `<div style="display:grid;grid-template-columns:1fr 1fr;gap:20px">${col(trial)}${col(pay + own)}</div>` : pay + list + trial + own;
        })(),
    }),
);
def('Profit', 'Прибыль', (t) =>
    adm('Profit', {
        sub: t ? 'Декабрь 2026' : '',
        right: round('download', 'Скачать CSV'),
        body: (() => {
            const main = pad(`<p class="m">Осталось нам</p><p class="n-big" style="font-size:52px;margin:2px 0 6px">$952</p><p class="m">61 % от поступлений за декабрь</p>`);
            const parts3 = card(`${li('Поступило', '64 подписки', '<span class="b num">$1 570</span>')}${li('Модели', 'с комиссией поставщика и пробами', '<span class="b num">$507</span>')}${li('Комиссия Paddle', '5 % и $0,50 с платежа', '<span class="b num">$111</span>')}`);
            const graph = pad(`<div class="r g16" style="margin-bottom:16px">${key('var(--brand-mid)', 'Поступило')}${key('var(--brand)', 'Ушло на модели')}</div>${days(t ? 268 : 130, income, spent.map((x) => x * 0.35), 'Поступления и расходы на модели по дням')}<div class="r sb m s" style="margin-top:8px"><span>1 декабря</span><span>сегодня</span></div>`);
            const rows = [['Start', 28, '$280', '$28', '$62', '$190', '68 %'], ['Plus', 22, '$440', '$33', '$121', '$286', '65 %'], ['Pro', 11, '$550', '$33', '$186', '$331', '60 %'], ['Max', 3, '$300', '$17', '$130', '$154', '51 %'], ['Проба', 41, '$0', '$0', '$9', '−$9', '']];
            const list = table(t, ['Тариф', 'Люди', 'Поступило', 'Комиссия', 'Модели', 'Прибыль', 'Доля'], rows, (r) => `<div class="n-row n-l">${words(r[0], `людей ${r[1]}, поступило ${r[2]}`)}<span class="col" style="align-items:flex-end"><span class="b num">${r[5]}</span><span class="m s">${r[6]}</span></span></div>`);
            return t ? `<div style="display:grid;grid-template-columns:300px minmax(0,1fr);gap:20px">${col(main + parts3)}${graph}</div>${list}` : main + parts3 + graph + grp('По тарифам', list);
        })(),
    }),
);
def('Spending', 'Расходы', (t) =>
    adm('Spending', {
        sub: t ? 'Сверено с провайдерами 24 декабря, расхождение $0,02' : '',
        right: round('download', 'Скачать CSV'),
        body: (() => {
            const total = pad(`<div class="r sb"><div><p class="m">За декабрь</p><p class="n-big">$480</p></div><p class="m s" style="text-align:right">До конца месяца<br>примерно $552</p></div><div style="margin-top:18px">${days(t ? 170 : 120, spent, null, 'Расходы по дням, декабрь')}</div><div class="r sb m s" style="margin-top:8px"><span>1 декабря</span><span>сегодня</span></div>`);
            const what = grp('На что', bars([['Чаты', '$271', 100], ['Картинки', '$118', 44], ['Лупы', '$63', 23], ['Видео', '$28', 10]]));
            const teams = grp('По командам', table(t, ['Команда', 'Чаты', 'Картинки', 'Всего'], [['Сад', '$29,10', '$8,40', '$41,20'], ['Орлов и печи', '$11,20', '$5,10', '$18,90'], ['Глина', '$2,79', '$1,53', '$5,58']].map((r) => [`<span class="b">${r[0]}</span>`, ...r.slice(1)]), (r) => `<div class="n-row n-l"><span class="f1">${r[0]}</span><span class="b num">${r[3]}</span></div>`));
            return t ? cols(1, total + teams, what) : total + what + teams;
        })(),
    }),
);
def('Models', 'Модели', (t) =>
    adm('Models', {
        sub: t ? 'Проверено. Цены и модели свежие.' : '',
        right: t ? '' : round('refresh-cw', 'Проверить всё'),
        tfoot: btn('Проверить всё', '', 'refresh-cw') + btn('Подключить провайдера', 'p', 'plus'),
        body: (() => {
            const jobs = [['Обычный чат', 'С неё начинаются новые чаты', 'Claude Sonnet 5.6', 'GPT-6.2 Sol', '$0,01 за ответ', 1], ['Новая картинка', 'Рисует по словам', 'Muse Image 2', 'Nano Banana 3', '$0,02 за штуку', 1], ['Правка фото', 'Кистью и словами', 'FLUX 3.1', 'Nano Banana 3', '$0,04 за штуку', 1], ['Видео', 'Короткие сцены', 'Veo 3.1 Lite', 'не выбрана', '$0,08 за секунду', 0], ['Речь в текст', 'Диктовка, записи', 'Scribe v3', 'не выбрана', '$0,01 за минуту', 1]];
            const work = grp('Какая модель что делает', table(t, ['Работа', 'Модель', 'Если не отвечает', 'Примерная цена', 'Состояние'], jobs.map(([a, b, m, f, p, ok]) => [`<span class="col"><span class="b">${a}</span><span class="m s">${b}</span></span>`, `<button class="b" style="min-height:44px">${m} ▾</button>`.replace(' ▾', ''), `<span class="m">${f}</span>`, p, ok ? tag('проверена', 'ok', 'check') : tag('не проверяли')]), (r) => `<button class="n-row n-l" style="min-height:72px"><span class="col f1">${r[0]}</span><span class="col" style="align-items:flex-end">${r[1].replace('<button', '<span').replace('</button>', '</span>').replace('min-height:44px', '')}<span class="m s">${r[3]}</span></span></button>`), 'Новые чаты возьмут новую модель, старые останутся со своей.');
            const prov = [['OpenRouter', 'ключ …c41f, $61,20 на счету', 1], ['Anthropic', 'ключ …9a07', 1], ['OpenAI', 'ключ …e2b8', 1], ['Свой сервер', 'не отвечает, 09:10', 0]];
            const from = grp('Откуда берутся модели', t ? `<div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px">${prov.map(([n, d, ok]) => pad(`<span class="${ok ? 'pri' : 'badc'}">${ic(ok ? 'circle-check' : 'triangle-alert', 22)}</span><p class="b" style="margin-top:10px">${n}</p><p class="m s">${d}</p>`, 'padding:16px')).join('')}</div>` : card(prov.map(([n, d, ok]) => li(n, d, dots(`Действия: ${n}`), ok ? ico('check', 'a') : `<span class="n-ico badc" style="background:var(--bad-soft)">${ic('triangle-alert', 20)}</span>`)).join('')));
            return t ? from + work : work + from;
        })(),
    }),
);
def('Services', 'Входы в сервисы', (t) =>
    adm('Services', {
        body: (() => {
            const lead = `<p class="m" style="padding:0 8px;max-width:720px">GitHub, Slack и Google просят сначала зарегистрировать у них приложение. Впишите сюда то, что вам там выдадут.</p>`;
            const back = grp('Адрес возврата', card(li('chat.example/connections/back', '', round('copy', 'Скопировать адрес', 'q'))));
            const list = grp('Сервисы', card(`${li('GitHub', 'настроен 12 декабря', t ? small('Изменить') : dots('Действия: GitHub'), ico('check', 'a'))}${li('Google', 'настроен 3 ноября', t ? small('Изменить') : dots('Действия: Google'), ico('check', 'a'))}${li('Slack', 'не настроен', small('Настроить'), ico('key-round'))}`));
            const form = grp('Slack', card(`${fld('Client ID', 'Выдаст Slack', { hint: 1 })}${fld('Client secret', 'Хранится зашифрованным', { hint: 1, type: 'password' })}<div style="padding:4px 16px 14px">${btn('Сохранить', 'p', '', '', 'width:100%')}</div>`));
            return t ? lead + cols(1, list, back + form, '360px') : lead + back + list + form;
        })(),
    }),
);
def('Staff', 'Сотрудники', (t) =>
    adm('Staff', {
        body: (() => {
            const lead = `<p class="m" style="padding:0 8px">Эти люди ведут сервис. Их аккаунты никак не связаны с аккаунтами клиентов.</p>`;
            const all = card(`${li('Олег', 'последний вход сегодня в 09:12', t ? '<span class="m s">это вы</span>' : '', face('О'))}${li('Нина', 'последний вход 24 декабря', dots('Действия: Нина'), face('Н', 'l'))}${li('Глеб', 'пароля ещё нет', small('Новая ссылка'), face('Г', 'k'))}`);
            const add = grp('Добавить', card(`${fld('Имя', 'Как зовут', { hint: 1 })}${fld('Почта', 'name@example.com', { hint: 1, type: 'email' })}<div style="padding:4px 16px 14px">${btn('Добавить', 'p', 'user-plus', '', 'width:100%')}</div>`), 'Человек получит ссылку и один раз выберет пароль, в течение 3 дней.');
            return t ? lead + cols(1, all, add, '340px') : lead + all + add;
        })(),
    }),
);

/* ─── Порядок на холсте: телефон рядом с планшетом, по две страницы в ряд ─── */
const pair = (id) => pages[id];
const lay = (id, name, groups) => ({ id, name, screens: groups.flatMap((g) => g.map((s, i) => (i ? s : { ...s, row: '' }))) });
const two = (ids) => ids.reduce((a, id, i) => (i % 2 ? a[a.length - 1].push(...pair(id)) : a.push([...pair(id)]), a), []);
export const appPages = [
    lay('native', '13. Чаты, телефон и планшет', [
        [old.PHome, ...pair('New'), old.PChat, old.TChat],
        [old.PTalk, pair('Talk')[1], ...pair('Archive')],
        [old.PSource, old.PAdd, old.PPress, old.PLock, old.PChatDark, old.TTall],
    ]),
    lay('native-loops', '14. Входящие и лупы', [
        [old.PInbox, old.TInbox, old.PLoops, pair('Loops')[1]],
        [...pair('Loop'), ...pair('LoopNew')],
    ]),
    lay('native-media', '15. Медиа', [
        [old.PLibrary, pair('Library')[1], old.PCover, old.TCover],
        [...pair('Photo'), ...pair('Video')],
        [...pair('Artifact')],
    ]),
    lay('native-settings', '16. Настройки', [
        [pair('Settings')[0], ...pair('Profile'), ...pair('Access')],
        ...two(['Plan', 'Plans', 'PlanDone', 'Keys', 'Skills', 'Skill']),
        [pair('Connections')[0], pair('Connection')[0], pair('Connections')[1], ...pair('Brand')],
        ...two(['Memory', 'Data', 'Notify', 'Team']),
    ]),
    lay('native-entry', '17. Вход и ссылки', two(['Landing', 'Enter', 'Invite', 'ChatInvite', 'Guest', 'Shared', 'Legal', 'Error'])),
    lay('native-admin', '18. Админка', two(['ALogin', 'AWelcome', 'Overview', 'Accounts', 'Account', 'APlans', 'Profit', 'Spending', 'Models', 'Services', 'Staff'])),
];
