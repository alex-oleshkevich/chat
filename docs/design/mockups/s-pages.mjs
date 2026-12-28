// Каждая страница описана один раз и собирается в двух раскладках: телефон и планшет
import * as L from './lib.mjs';
import { parts, old } from './s-native.mjs';
const { ic, img, tag, av, ring } = L;
const { P, T, nat, round, link, btn, when, ico, pic, time, badge, tabs, side, runs, tile, doc, loops, arrow, composer, wave } = parts;

/* Состояние экрана: переключатели, вкладки, шторки */
const live = () => {
    const state = [];
    const vals = [];
    let n = 0;
    return {
        add(s, v) {
            state.push(s);
            vals.push(v);
        },
        toggle(label, on = true) {
            const k = `t${n++}`;
            state.push(`${k}: ${on}`);
            vals.push(`${k}: set({ ${k}: !s.${k} }), ${k}v: String(s.${k}), ${k}b: s.${k} ? 'var(--brand)' : 'var(--input)', ${k}x: s.${k} ? '22px' : '2px'`);
            return `<button role="switch" aria-checked="{{${k}v}}" aria-label="${label}" onClick="{{${k}}}" style="position:relative;flex:none;width:52px;height:32px;border-radius:16px;background:{{${k}b}}"><span style="position:absolute;top:2px;left:{{${k}x}};width:28px;height:28px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.25)"></span></button>`;
        },
        seg(label, items, on = 0, panels) {
            const k = `g${n++}`;
            state.push(`${k}: ${on}`);
            items.forEach((_, i) => vals.push(`${k}_${i}: set({ ${k}: ${i} }), ${k}p${i}: String(s.${k} === ${i}), ${k}b${i}: s.${k} === ${i} ? 'var(--card)' : 'transparent', ${k}c${i}: s.${k} === ${i} ? 'var(--foreground)' : 'var(--muted-foreground)', ${k}w${i}: s.${k} === ${i}`));
            const bar = `<div class="n-seg" role="group" aria-label="${label}">${items.map((t, i) => `<button aria-pressed="{{${k}p${i}}}" onClick="{{${k}_${i}}}" style="background:{{${k}b${i}}};color:{{${k}c${i}}}">${t}</button>`).join('')}</div>`;
            return panels ? [bar, panels.map((p, i) => when(`${k}w${i}`, p)).join('')] : bar;
        },
        logic: () => ({ state: `{ ${state.join(', ')} }`, vals: ['add: () => {}', ...vals].join(', ') }),
    };
};

/* Кирпичи */
const card = (h, st = '') => `<div class="n-card" style="${st}">${h}</div>`;
const pad = (h, st = '') => card(h, `padding:18px;${st}`);
const grp = (title, h, note = '') =>
    `<section class="col g8" style="flex:none">${title ? `<h2 class="b" style="padding:0 8px;font-size:17px">${title}</h2>` : ''}${h}${note ? `<p class="m s" style="padding:0 8px">${note}</p>` : ''}</section>`;
const words = (t, d) => `<span class="col f1"><span class="b" style="line-height:1.3">${t}</span>${d ? `<span class="m s" style="line-height:1.35">${d}</span>` : ''}</span>`;
const li = (t, d = '', end = '', lead = '', href = '') =>
    `<${href ? `a href="${href}.dc.html"` : 'div'} class="n-row ${lead ? '' : 'n-l'}" style="min-height:${d ? 64 : 54}px">${lead}${words(t, d)}${end}</${href ? 'a' : 'div'}>`;
const go = (t, d, end, lead, href) => li(t, d, `${end ? `<span class="m num" style="flex:none">${end}</span>` : ''}${arrow}`, lead, href);
const pick = (t, v) => `<button class="n-row n-l" style="min-height:54px">${words(t)}<span class="m">${v}</span><span class="m">${ic('chevron-down', 16)}</span></button>`;
const fld = (label, v, o = {}) =>
    `<label class="n-fld">${label}${o.rows ? `<textarea rows="${o.rows}" placeholder="${v}" class="${o.hint ? 'hint' : ''}"></textarea>` : `<input type="${o.type ?? 'text'}" placeholder="${v}" class="${o.hint ? 'hint' : ''}">`}</label>`;
const act = (t, i = '') => `<button class="n-link g8">${i ? ic(i, 18) : ''}${t}</button>`;
const to = (t, href, c = '', i = '', st = '') => `<a class="n-btn ${c}" href="${href}.dc.html" style="${st}">${i ? ic(i, 18) : ''}${t}</a>`;
const small = (t, c = '', i = '') => btn(t, c, i, '', 'height:44px;padding:0 16px!important;font-size:15px');
const txt = (h, st = '') => `<p style="font-size:17px;line-height:1.5;${st}">${h}</p>`;
const stat = (t, v, d = '') => pad(`<p class="m s">${t}</p><p class="n-big" style="font-size:28px;margin-top:4px">${v}</p>${d ? `<p class="m s" style="margin-top:4px">${d}</p>` : ''}`, 'padding:16px');
const tiles = (t, items, phone = 2, wide = items.length) => `<div class="n-tiles" style="grid-template-columns:repeat(${t ? wide : phone},minmax(0,1fr));flex:none">${items.join('')}</div>`;
const cols = (t, a, b, w = '320px') =>
    t ? `<div style="display:grid;grid-template-columns:minmax(0,1fr) ${w};gap:20px;align-items:start"><div class="col g16">${a}</div><div class="col g16">${b}</div></div>` : a + b;
const col = (h) => `<div class="col g16">${h}</div>`;
// На планшете таблица, на телефоне те же данные строками
const table = (t, heads, rows, line) =>
    card(
        t
            ? `<table class="n-t"><thead><tr>${heads.map((h, i) => `<th scope="col" style="padding:4px ${i === heads.length - 1 ? 18 : 6}px 0 ${i ? 6 : 18}px">${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => (i ? `<td style="padding:8px ${i === r.length - 1 ? 18 : 6}px 8px 6px;height:56px">${c}</td>` : `<th scope="row" style="padding:8px 6px 8px 18px">${c}</th>`)).join('')}</tr>`).join('')}</tbody></table>`
            : rows.map(line).join(''),
    );
const bars = (rows) =>
    pad(`<div class="col g16">${rows.map(([t, v, p]) => `<div class="col g8"><div class="r sb"><span>${t}</span><span class="b num">${v}</span></div><div class="meter" style="height:8px"><i style="width:${p}%"></i></div></div>`).join('')}</div>`);
const days = (h, a, b, label) =>
    `<div role="img" aria-label="${label}" class="r" style="height:${h}px;align-items:flex-end;gap:4px">${a.map((v, i) => `<span class="col f1" style="gap:2px;justify-content:flex-end;height:100%"><i style="height:${v}%;border-radius:4px;background:var(--brand-mid)"></i>${b ? `<i style="height:${b[i]}%;border-radius:4px;background:var(--brand)"></i>` : ''}</span>`).join('')}</div>`;
const key = (c, t) => `<span class="r g6 s"><i style="width:10px;height:10px;border-radius:3px;background:${c}"></i>${t}</span>`;
const face = (l, c = '', s = 40) => `<span class="av ${c}" style="width:${s}px;height:${s}px;font-size:${Math.round(s * 0.4)}px">${l}</span>`;
const dots = (label) => round('ellipsis', label, 'q');

/* Рамки */
const phone = (o) => {
    const head = o.root
        ? parts.top(o.title, o.right ?? '')
        : `<header class="r g8" style="padding:52px 12px 8px;flex:none">${o.back ? link('chevron-left', 'Назад', o.back, '', 22) : '<span style="width:44px"></span>'}<div class="f1" style="text-align:center"><h1 class="b el" style="font-size:17px;line-height:1.25">${o.title}</h1>${o.sub ? `<p class="m el" style="font-size:13px;line-height:1.3">${o.sub}</p>` : ''}</div>${o.right ?? '<span style="width:44px"></span>'}</header>`;
    return nat(
        P,
        `${o.bare ? '' : head}<div class="col g16 f1" data-scroll style="padding:${o.bare ? 0 : '12px 12px'} ${o.bare ? 0 : ''};${o.bare ? '' : `padding-bottom:${o.tab ? 116 : 28}px;`}overflow-y:auto;scrollbar-width:none">${o.body}</div>${o.foot ? `<div class="r g8" style="padding:10px 16px 32px;flex:none;border-top:1px solid var(--border)${o.white ? '' : ';--accent:var(--card)'}">${o.foot}</div>` : ''}${o.tab ?? ''}`,
        o.white ? 'background:var(--background)' : '',
    );
};
const setItems = [
    ['Profile', 'user', 'Профиль и вид'],
    ['Access', 'lock', 'Вход и безопасность'],
    ['Plan', 'wallet', 'Тариф'],
    ['Keys', 'key-round', 'Свои ключи'],
    ['Skills', 'square-slash', 'Умения'],
    ['Connections', 'plug', 'Подключения'],
    ['Brand', 'palette', 'Бренд'],
    ['Memory', 'brain', 'Память'],
    ['Data', 'archive', 'Ваши данные'],
    ['Notify', 'bell', 'Уведомления'],
    ['Team', 'users', 'Команда'],
];
const admItems = [
    ['Overview', 'house', 'Обзор'],
    ['Accounts', 'users', 'Клиенты'],
    ['APlans', 'wallet', 'Тарифы'],
    ['Profit', 'chart-column', 'Прибыль'],
    ['Spending', 'receipt', 'Расходы'],
    ['Models', 'sparkles', 'Модели'],
    ['Services', 'key-round', 'Входы в сервисы'],
    ['Staff', 'shield', 'Сотрудники'],
];
const menu = (items, on, pre) =>
    `<div class="col g2 f1">${items.map(([k, i, t]) => `<a class="n-nav ${k === on ? 'on' : ''}" ${k === on ? 'aria-current="page"' : ''} href="${pre}${k}.dc.html">${ic(i, 20)}<span class="f1 el">${t}</span></a>`).join('')}</div>`;
const setSide = (on) =>
    `<nav class="n-side" aria-label="Настройки"><div class="r g12">${link('chevron-left', 'К чатам', 'TChat', '', 22)}<span class="n-h">Настройки</span></div>${menu(setItems, on, 'T')}<div class="r g12" style="padding:0 8px">${av('И', 'i')}${words('Ира', 'ira@glina.example')}</div></nav>`;
const admSide = (on) =>
    `<nav class="n-side" aria-label="Админка"><div class="r g8" style="height:44px"><span class="av w">Ч</span><span class="n-h">Чат</span><span class="m n-h" style="font-weight:400">Админка</span></div>${menu(admItems, on, 'T')}<div class="r g12" style="padding:0 8px">${av('О')}<span class="b f1">Олег</span>${link('log-out', 'Выйти', 'TALogin', 'q')}</div></nav>`;
const admTabs = (on) => {
    const more = ['APlans', 'Spending', 'Services', 'Staff'];
    const cell = (k, i, t) => `<a href="P${k}.dc.html" ${k === on ? 'class="on" aria-current="page"' : ''}>${ic(i, 22)}${t}</a>`;
    return `${when('moreOpen', `<button class="n-dim" aria-label="Закрыть" onClick="{{more}}"></button><section class="n-sheet" style="padding-bottom:116px"><h2 class="n-h">Ещё</h2><div class="n-card" style="background:var(--accent)">${admItems.filter(([k]) => more.includes(k)).map(([k, i, t]) => `<a class="n-row n-l" style="min-height:56px" href="P${k}.dc.html">${ic(i, 21)}<span class="f1 b">${t}</span>${arrow}</a>`).join('')}<a class="n-row n-l" style="min-height:56px" href="PALogin.dc.html">${ic('log-out', 21)}<span class="f1 b">Выйти</span></a></div></section>`)}<div class="n-bar"><nav class="n-tabs n-glass" aria-label="Админка">${cell('Overview', 'house', 'Обзор')}${cell('Accounts', 'users', 'Клиенты')}${cell('Profit', 'chart-column', 'Прибыль')}${cell('Models', 'sparkles', 'Модели')}<button onClick="{{more}}" class="col" style="flex:1 1 0;align-items:center;justify-content:center;gap:3px;border-radius:28px;font-size:11px;line-height:1.2;font-weight:500;color:${more.includes(on) ? 'var(--foreground);background:var(--accent)' : 'var(--muted-foreground)'}">${ic('ellipsis', 22)}Ещё</button></nav></div>`;
};
const tablet = (o) => {
    const rail = { set: setSide, adm: admSide, app: side }[o.kind]?.(o.on) ?? '';
    const head = `<header class="r g12" style="padding:30px 28px 14px;flex:none;--accent:var(--card)">${o.tback ? link('chevron-left', 'Назад', o.tback, '', 22) : ''}<div class="f1"><h1 class="n-title el" style="font-size:28px;line-height:1.2">${o.title}</h1>${o.sub ? `<p class="m s">${o.sub}</p>` : ''}</div>${o.right ? `<div class="r g8">${o.right}</div>` : ''}${o.tfoot ?? o.foot ?? ''}</header>`;
    if (o.bare) return nat(T, o.body, 'flex-direction:row');
    return nat(
        T,
        `${rail}<main class="col f1" style="${rail ? 'border-left:1px solid var(--border)' : ''};${o.white ? 'background:var(--background)' : ''}">${head}<div class="col g16 f1" data-scroll style="padding:6px 28px 28px;overflow-y:auto;scrollbar-width:none">${o.body}</div></main>`,
        'flex-direction:row',
    );
};
const pages = {};
const def = (id, title, build) => {
    pages[id] = [0, 1].map((t) => {
        const s = live();
        const o = build(!!t, s);
        o.title ??= title;
        if (!t && o.kind === 'adm') {
            s.add('sheet: false', `more: set({ sheet: !s.sheet }), moreOpen: s.sheet`);
            o.tab = admTabs(o.on);
            o.root = !o.back;
        }
        return { id: (t ? 'T' : 'P') + id, title: o.board ?? title, html: (t ? tablet(o) : phone(o)).replace(/(\d) %/g, '$1&nbsp;%'), logic: s.logic(), size: t ? T : P, ...(t ? { radius: 28 } : { phone: 1 }), ...(o.dark ? { dark: 1 } : {}) };
    });
};
const set = (on, o) => ({ kind: 'set', on, back: 'PSettings', ...o });
const adm = (on, o) => ({ kind: 'adm', on, ...o });

/* ─── Чаты ─── */
const quick = [
    ['image', 'Картинка'],
    ['brush', 'Поправить фото'],
    ['file-text', 'PDF или Word'],
    ['table', 'Таблица Excel'],
    ['repeat', 'По расписанию'],
    ['square-slash', 'Мои умения'],
];
def('New', 'Новый чат', (t) => {
    const hello = `<h2 class="n-title" style="${t ? 'font-size:42px;text-align:center' : ''}">Чем займёмся, Ира?</h2>`;
    const chips = `<div style="display:grid;grid-template-columns:repeat(${t ? 3 : 2},minmax(0,1fr));gap:10px">${quick.map(([i, n]) => `<button class="r g12" style="min-height:58px;padding:0 16px;border-radius:20px;background:${t ? 'var(--accent)' : 'var(--accent)'};font-weight:500">${ic(i, 20)}${n}</button>`).join('')}</div>`;
    const recent = `<section class="col g8"><h2 class="b">Продолжить</h2><div class="${t ? '' : 'col'} g8" style="${t ? 'display:grid;grid-template-columns:1fr 1fr;gap:10px' : ''}"><a href="${t ? 'TCover' : 'PCover'}.dc.html" class="r g12" style="padding:10px;border-radius:20px;background:var(--accent)">${pic('plates', 60, 14)}${words('Обложка каталога', '4 варианта готовы')}</a><a href="${t ? 'TChat' : 'PChat'}.dc.html" class="r g12" style="padding:10px;border-radius:20px;background:var(--accent)"><span class="n-ico" style="width:60px;height:60px;background:var(--card)">${ic('pin', 22)}</span>${words('План подготовки', 'Сделать ещё 12 тарелок и 4 миски')}</a></div></section>`;
    const model = `<button class="r g6 b" style="height:44px;padding:0 14px;border-radius:22px;background:var(--accent)">Claude Sonnet 5.6${ic('chevron-down', 16)}</button>`;
    return t
        ? { bare: 1, body: `${side('new')}<main class="n-pane"><div class="col f1 g32" style="padding:20px 60px 0;position:relative"><div class="r sb">${model}<button class="r g6 m" style="height:44px">${ic('folder', 18)}Без папки${ic('chevron-down', 16)}</button></div><div class="col g24" style="margin-top:56px">${hello}${composer()}${chips}</div><div style="margin-top:20px">${recent}</div></div></main>` }
        : { bare: 1, white: 1, body: `<header class="r sb" style="padding:52px 12px 8px">${link('x', 'Закрыть', 'PHome', '', 20)}${model}${round('folder', 'Выбрать папку')}</header><div class="col g24 f1" style="padding:30px 20px 100px">${hello}${chips}${recent}</div><div class="n-bar">${composer('Ваш вопрос')}</div>` };
});
def('Archive', 'Архив', (t) => {
    const back = (n) => small(n);
    const a = card(
        [
            ['Обжиг к ярмарке 2025', 'в архиве с 4 декабря'],
            ['Фото стола', 'в архиве с 28 ноября'],
            ['Подбор печи', 'в архиве с 12 ноября'],
        ]
            .map(([n, d]) => li(n, d, back('Вернуть'), ico('archive')))
            .join(''),
    );
    const b = card(
        [
            ['Черновик письма в банк', 'исчезнет 19 января'],
            ['Проба голоса', 'исчезнет 11 января'],
        ]
            .map(([n, d]) => li(n, d, back('Восстановить'), ico('trash-2')))
            .join(''),
    );
    const body = t ? cols(1, grp('В архиве', a), grp('Удалённые', b, 'Через 30 дней исчезнут навсегда.'), 'minmax(0,1fr)') : grp('', a) + grp('Удалённые', b, 'Через 30 дней исчезнут навсегда.');
    return { kind: 'app', on: '', back: 'PHome', body };
});
def('Talk', 'Разговор голосом', (t) => {
    if (!t) return { bare: 1, body: '' };
    return {
        bare: 1,
        dark: 1,
        body: `<div class="col f1" style="padding:32px 0 0 52px"><p class="b" style="font-size:18px;line-height:44px">План подготовки</p><div class="col f1 g24" style="justify-content:center;max-width:560px;padding-bottom:60px"><p class="m" style="font-size:24px;line-height:1.35">А если Лена заболеет, успеем с тарелками?</p><p style="font-size:44px;line-height:1.16;font-weight:500;letter-spacing:-.03em">Успеете. На 16 изделий нужен один день, начать можно<span class="m"> даже 12 марта, за два дня до заявки.</span></p></div></div>
<div class="col" style="width:470px;align-items:center;justify-content:space-between;padding:32px 32px 48px"><span style="align-self:flex-end">${round('volume-2', 'Динамик')}</span><div class="col g24" style="align-items:center"><div class="r" aria-hidden="true" style="justify-content:center;gap:11px;height:240px">${wave.map((h, i) => `<i style="width:12px;height:${Math.round(h * 1.5)}px;border-radius:6px;background:var(--brand);opacity:${i > 8 ? 0.45 : 1}"></i>`).join('')}</div><p class="m">Коснитесь, чтобы перебить</p></div><div class="r g24"><button class="n-round" aria-label="Выключить микрофон" style="width:72px;height:72px">${ic('mic', 26)}</button><a class="n-round" href="TChat.dc.html" aria-label="Закончить разговор" style="width:88px;height:88px;background:#d93a35!important;color:#fff!important">${ic('x', 32)}</a><button class="n-round" aria-label="Показать камере" style="width:72px;height:72px">${ic('camera', 26)}</button></div></div>`,
    };
});

/* ─── Лупы ─── */
def('Loops', 'Лупы', (t, s) => {
    if (!t) return { bare: 1, body: '' };
    const cost = ['$0,94', '$0,02', '$0,51', '$1,04', '$0,18', '$0'];
    return {
        kind: 'app',
        on: 'loops',
        sub: 'Следующий запуск завтра в 08:00. За декабрь $2,69 из $8',
        tfoot: to('Новая лупа', 'TLoopNew', 'p', 'plus'),
        body: `${table(
            1,
            ['Что делает', 'Последние запуски', 'Сейчас', 'За месяц'],
            loops.map(([n, w, r, g], i) => [`<a href="TLoop.dc.html" class="col"><span class="b">${n}</span><span class="m s">${w}</span></a>`, `<span class="r" style="justify-content:flex-end">${runs(r)}</span>`, g, cost[i]]),
        )}<div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">${pad(`<div class="col g12"><div class="r g12 top"><span class="badc">${ic('triangle-alert', 22)}</span>${words('«Цены на глазурь» не может войти в почту', 'Доступ истёк 28 октября. Два запуска не сделаны.')}</div><div class="r g8">${small('Войти в почту', 'p')}${small('Догнать 2 запуска')}</div></div>`)}${pad(`<div class="col g12"><div class="r g12 top"><span class="pri">${ic('wallet', 22)}</span>${words('«Посты в Instagram» можно удешевить', 'Проверку дат сделает обычное правило, минус $0,30 в месяц.')}</div><div class="r g8">${small('Посмотреть правило')}</div></div>`)}</div>`,
    };
});
def('Loop', 'Сводка продаж за неделю', (t, s) => {
    const past = [
        ['21 декабря', 'Сделано'],
        ['14 декабря', 'Частично'],
        ['7 декабря', 'Сделано'],
        ['30 ноября', 'Сделано'],
    ];
    const result = grp(
        'Результат от 21 декабря',
        pad(`${txt('Пришло 47 заказов на 3 180 zł, на 9 больше, чем неделей раньше. Лучше всего шли кружки «Туман», 21 штука. Синих тарелок осталось 18, для ярмарки нужно 30.')}<div style="margin-top:14px">${small('Спросить об этом', '', 'message-square')}</div>`),
    );
    const proof = grp(
        'Почему это «сделано»',
        card(
            [
                ['Прочитан магазин', '47 заказов за 14–20 декабря'],
                ['Прочитаны «Остатки, декабрь.xlsx»', '28 строк, файл от 20 декабря'],
                ['Сумма сошлась', '3 180 zł в заказах и в сводке'],
            ]
                .map(([a, b]) => li(a, b, '', ico('check', 'a')))
                .join(''),
        ),
        'Статус ставит сервер по этим проверкам, а не модель.',
    );
    const rule = card(`${li('Лупа включена', 'Следующий запуск 28 декабря', s.toggle('Лупа включена'))}${li('Когда', 'Каждый понедельник в 08:30')}${li('Расход', '$0,17 за запуск, $0,51 из $2 в месяц')}${li('При сбое', 'Напишем вам. После двух сбоев подряд лупа остановится.')}`);
    const list = grp('Запуски', card(past.map(([d, x]) => li(d, '', x === 'Сделано' ? tag(x, 'ok', 'check') : tag(x, 'a', 'circle-dashed'))).join('')));
    return { kind: 'app', on: 'loops', back: 'PLoops', tback: 'TLoops', right: dots('Действия с лупой'), foot: `${to('Изменить', t ? 'TLoopNew' : 'PLoopNew', t ? '' : 'f1')}${btn('Запустить', t ? 'p' : 'p f1', 'play')}`, body: t ? cols(1, result + proof, rule + list) : rule + result + proof + list };
});
def('LoopNew', 'Новая лупа', (t, s) => {
    const ask = grp('Что и когда повторять?', card(fld('Своими словами', 'Каждый день в девять смотри новые отзывы в магазине и готовь ответы. Без моего «да» ничего не отправляй.', { rows: t ? 3 : 4 })));
    const rule = grp('Вот что будет делать лупа', card(`${pick('Как часто', 'каждый день')}${pick('Время', '09:00')}${pick('Модель', 'Claude Sonnet 5.6')}${li('Интернет', 'Может искать и читать страницы', s.toggle('Интернет', false))}${li('Писать, только если что-то изменилось', '', s.toggle('Писать только об изменениях'))}`));
    const rights = card(`${li('Читать отзывы', '', '<span class="m">без спроса</span>')}${li('Отправить ответ покупателю', '', tag('после «да»', 'a'))}`);
    const probe = grp('Репетиция', pad(`<div class="col g12"><div>${words('Отзыв Анны, 5 из 5', 'Кружка чудесная, но пришла без открытки.')}</div>${txt('Анна, спасибо! За открытку извините, забыли положить. Отправим её письмом на этой неделе.', 'padding:14px 16px;border-radius:18px;background:var(--accent)')}<p class="m r g8 s">${ic('shield-check', 18)}Ничего не отправлено</p></div>`), 'Проба стоила $0,03. В месяц выйдет $0,90–1,20.');
    return { kind: 'app', on: 'loops', back: 'PLoops', tback: 'TLoops', foot: `${btn('Проверить', t ? '' : 'f1')}${to('Включить', t ? 'TLoop' : 'PLoop', t ? 'p' : 'p f1')}`, body: t ? cols(1, ask + rule, probe + grp('Что можно', rights), '350px') : ask + rule + rights + probe };
});

/* ─── Медиа ─── */
const chips = (items) => `<div class="n-scroll" style="margin:0 -12px;padding:1px 12px">${items.map((x, i) => `<button class="n-chip ${i ? '' : 'on'}">${x}</button>`).join('')}</div>`;
def('Library', 'Медиа', (t) => {
    if (!t) return { bare: 1, body: '' };
    const c = (h) => `<div class="col g12 f1">${h}</div>`;
    return {
        kind: 'app',
        on: 'lib',
        right: round('search', 'Найти') + round('star', 'Избранное'),
        tfoot: btn('Загрузить', 'p', 'upload'),
        body: `${chips(['Всё', 'Картинки', 'Видео', 'Звук', 'Документы', 'Артефакты'])}<div class="r top g12">${c(`<a href="TPhoto.dc.html" style="display:block">${tile('plates', 236, 'Обложка каталога', '4 версии').replace('<button', '<span').replace('</button>', '</span>')}</a>${doc('table', 'Остатки, декабрь.xlsx', '28 строк')}${tile('mug', 210, 'Кружка на белом', '2 версии')}`)}${c(`${tile('cups', 150, 'Чашки, белая полка', '3 версии')}${tile('vases', 236, 'Вазы «Север»')}${tile('gifts', 210, 'Подарочные коробки')}`)}${c(`<a href="TVideo.dc.html" style="display:block">${tile('wheel', 190, 'Ролик для ярмарки', '0:18').replace('<button', '<span').replace('</button>', '</span>')}</a><a href="TArtifact.dc.html">${doc('layers', 'Калькулятор глазури', 'Версия 6').replace('<button', '<span').replace('</button>', '</span>')}</a>${tile('flatlay', 210, 'Тарелки сверху', '6 версий')}${doc('file-text', 'Договор аренды.pdf', '4 страницы')}`)}</div>`,
    };
});
const tools = [
    ['crop', 'Кадр'],
    ['sun', 'Цвет'],
    ['maximize-2', 'Размер'],
    ['type', 'Текст'],
    ['eraser', 'Стереть'],
    ['brush', 'Изменить'],
    ['image', 'Фон'],
];
def('Photo', 'Правка фото', (t, s) => {
    s.add('tool: 4', tools.map((_, i) => `u${i}: set({ tool: ${i} }), uc${i}: s.tool === ${i} ? 'var(--foreground)' : 'var(--muted-foreground)', ub${i}: s.tool === ${i} ? 'var(--accent)' : 'transparent'`).join(', '));
    s.add('size: 46', `size: s.size, less: set({ size: Math.max(14, s.size - 8) }), more: set({ size: Math.min(78, s.size + 8) }), brush: s.size + 'px'`);
    const bar = (st) => tools.map(([i, n], k) => `<button onClick="{{u${k}}}" class="col g4" style="align-items:center;justify-content:center;flex:none;border-radius:18px;font-size:12px;font-weight:500;color:{{uc${k}}};background:{{ub${k}}};${st}">${ic(i, 22)}${n}</button>`).join('');
    const stage = (w, h, pos) => `<div style="position:relative;width:${w};height:${h}px;overflow:hidden;border-radius:${t ? 24 : 0}px">${img('cups', 'Чашки на белой полке, маленькая чашка закрашена', `width:100%;height:100%;border-radius:0;object-position:${pos}`)}<span aria-hidden="true" style="position:absolute;left:${t ? '42.5%' : '49%'};top:${t ? '56%' : '58%'};width:${t ? 232 : 122}px;height:${t ? 238 : 118}px;border-radius:44% 44% 48% 48%;background:rgba(43,89,245,.5);box-shadow:0 0 0 3px #fff"></span></div>`;
    const panel = `<div class="col g16"><p class="m">Закрасьте то, что нужно убрать. Остальное останется точка в точку.</p><div class="r sb g12">${round('minus', 'Кисть меньше', '', 'less')}<span class="r f1" style="height:80px;justify-content:center"><i style="width:{{brush}};height:{{brush}};border-radius:50%;background:var(--brand)"></i></span>${round('plus', 'Кисть больше', '', 'more')}</div><div class="${t ? 'col' : 'r'} g8">${btn('Убрать мазок', t ? '' : 'f1', 'undo-2')}${btn('Стереть, $0,04', t ? 'p' : 'p f1')}</div></div>`;
    const versions = `<div class="r g8">${[['cups', 'Оригинал'], ['cups', 'Версия 2']].map(([k, n], i) => `<button class="col g4 s" style="align-items:center;${i ? '' : 'color:var(--muted-foreground)'}"><span style="border-radius:14px;${i ? 'box-shadow:0 0 0 2px var(--canvas),0 0 0 4px var(--brand)' : ''}">${pic(k, 60, 14)}</span>${n}</button>`).join('')}</div>`;
    return t
        ? { bare: 1, dark: 1, body: `<nav class="col g4" aria-label="Инструменты" style="width:96px;padding:30px 10px 0;align-items:stretch">${link('x', 'Закрыть', 'TLibrary', '" style="align-self:center;margin-bottom:12px')}${bar('height:66px')}</nav><div class="col f1" style="padding:20px 0;justify-content:center">${stage('100%', 780, '30% 50%')}</div><aside class="col g24" style="width:320px;padding:30px 22px 26px"><div class="r sb"><h1 class="n-h">Чашки, белая полка</h1></div><h2 class="b">Стереть</h2>${panel}<div style="margin-top:auto" class="col g12"><p class="m s">Оригинал не меняется, к любой версии можно вернуться.</p>${versions}</div>${btn('Готово', '', 'check')}</aside>` }
        : { bare: 1, dark: 1, body: `<header class="r sb g8" style="padding:52px 12px 10px">${link('x', 'Закрыть', 'PLibrary')}<h1 class="b el" style="font-size:17px">Чашки, белая полка</h1>${round('check', 'Готово', 'b')}</header>${stage('390px', 376, '16% 50%')}<div class="col f1" style="padding:16px 16px 28px;justify-content:space-between">${panel}<nav class="n-scroll" aria-label="Инструменты" style="margin:0 -16px;padding:0 12px;gap:2px">${bar('width:72px;height:62px')}</nav></div>` };
});
def('Video', 'Ролик для ярмарки', (t, s) => {
    const clips = [
        ['wheel', 'Руки и круг', '0:06', 34],
        ['flatlay', 'Стол с посудой', '0:06', 33],
        ['gifts', 'Подарки', '0:06', 33],
    ];
    s.add('clip: 0', clips.map((_, i) => `c${i}: set({ clip: ${i} }), on${i}: s.clip === ${i}, r${i}: s.clip === ${i} ? 'inset 0 0 0 4px var(--brand)' : 'none'`).join(', '));
    const player = (h) => `<div style="position:relative;height:${h}px;border-radius:${t ? 24 : 0}px;overflow:hidden;flex:none">${clips.map(([k, n], i) => when(`on${i}`, img(k, n, 'position:absolute;inset:0;width:100%;height:100%;border-radius:0'))).join('')}<button aria-label="Смотреть" class="n-round" style="position:absolute;left:50%;top:50%;margin:-36px 0 0 -36px;width:72px;height:72px;background:rgba(16,16,20,.78)!important;color:#fff;box-shadow:none">${ic('play', 28)}</button><span class="num b" style="position:absolute;left:16px;bottom:16px;height:32px;line-height:32px;padding:0 13px;border-radius:16px;background:rgba(16,16,20,.78);color:#fff;font-size:14px">0:04 из 0:18</span></div>`;
    const strip = (h) => `<div style="position:relative"><div class="r" style="gap:4px">${clips.map(([k, n, , w], i) => `<button aria-label="Показать «${n}»" onClick="{{c${i}}}" style="position:relative;width:${w}%;height:${h}px;border-radius:14px;overflow:hidden">${img(k, '', 'width:100%;height:100%;border-radius:0')}<span style="position:absolute;inset:0;border-radius:14px;box-shadow:{{r${i}}}"></span></button>`).join('')}</div><span aria-hidden="true" style="position:absolute;left:22%;top:-8px;bottom:-8px;width:4px;border-radius:2px;background:var(--foreground);box-shadow:0 0 0 2px var(--background)"></span></div>`;
    const one = clips.map(([, n], i) => when(`on${i}`, card(`<div class="r sb" style="padding:14px 16px"><span class="b">${i + 1}. ${n}</span><span class="r">${round('arrow-up', 'Раньше', 'q')}${round('arrow-down', 'Позже', 'q')}${round('trash-2', 'Убрать', 'q')}</span></div><div style="display:grid;grid-template-columns:1fr 1fr;border-top:1px solid var(--border)">${fld('Начало', '0:00,0')}<label class="n-fld" style="border:0;border-left:1px solid var(--border)">Конец<input placeholder="0:06,0"></label></div>`, t ? '' : 'background:var(--accent)'))).join('');
    const soft = card(li('Плавное начало и конец', '', s.toggle('Плавное начало и конец')), t ? '' : 'background:var(--accent)');
    return t
        ? { kind: 'app', on: 'video', tback: 'TLibrary', right: round('download', 'Скачать'), tfoot: btn('Сохранить', 'p'), body: `<div style="display:grid;grid-template-columns:minmax(0,1fr) 290px;gap:20px">${player(430)}<div class="col g16">${one}${soft}<div style="--accent:var(--card)">${btn('Добавить видео', '', 'plus', '', 'width:100%')}</div></div></div><div class="col g12" style="padding-top:12px">${strip(110)}<p class="m s">Двигайте края, чтобы обрезать. Фрагменты идут друг за другом и станут одним видео.</p></div>` }
        : { back: 'PLibrary', white: 1, right: round('download', 'Скачать'), foot: `${btn('Видео', 'f1', 'plus')}${btn('Сохранить', 'p f1')}`, body: `<div style="margin:0 -12px">${player(250)}</div>${strip(72)}<p class="m s" style="padding:0 4px">Двигайте края, чтобы обрезать.</p>${one}${soft}` };
});
def('Artifact', 'Калькулятор глазури', (t, s) => {
    s.add('n: 120, extra: 10', `n: s.n, extra: s.extra, minus: set({ n: Math.max(10, s.n - 10) }), plus: set({ n: s.n + 10 }), eLess: set({ extra: Math.max(0, s.extra - 5) }), eMore: set({ extra: s.extra + 5 }), kg: (s.n * 0.085 * (1 + s.extra / 100)).toFixed(1).replace('.', ',') + ' кг', zl: Math.round(s.n * 0.085 * (1 + s.extra / 100) * 36) + ' zł'`);
    const step = (l, v, a, b) => `<div class="r sb" style="min-height:68px"><span>${l}</span><span class="r g12">${round('minus', `${l}: меньше`, '', a)}<span class="b num" style="min-width:64px;text-align:center;font-size:20px">${v}</span>${round('plus', `${l}: больше`, '', b)}</span></div>`;
    const calc = `<div class="col g16" style="padding:${t ? '36px 44px' : '8px 20px'}"><div><h2 class="n-title" style="font-size:${t ? 34 : 28}px">Сколько глазури на партию</h2><p class="m" style="margin-top:6px">Цена обновлена 18 декабря</p></div><div class="n-list">${step('Изделий в партии', '{{n}}', 'minus', 'plus')}${step('Запас на брак', '{{extra}} %', 'eLess', 'eMore')}<div class="r sb" style="min-height:56px"><span>Расход на одно</span><span class="b">85 г</span></div><div class="r sb" style="min-height:56px"><span>Цена глазури</span><span class="b">36 zł за кг</span></div></div><div class="r g12" style="padding:22px;border-radius:24px;background:var(--brand-soft)"><div class="f1"><p class="s">Понадобится</p><p class="n-big">{{kg}}</p></div><div class="f1"><p class="s">Стоимость</p><p class="n-big">{{zl}}</p></div></div></div>`;
    const vers = [
        ['v6', 'Запас на брак', '$0,09'],
        ['v5', 'Заголовок', 'Ира'],
        ['v4', 'Цена за килограмм', '$0,07'],
    ];
    return t
        ? { bare: 1, body: `<div class="col" style="width:380px;flex:none;position:relative"><header class="r g8" style="padding:30px 14px 10px">${link('chevron-left', 'В медиа', 'TLibrary', '', 22)}<div class="f1"><h1 class="b el" style="font-size:18px;line-height:1.25">Калькулятор глазури</h1><p class="m s">Видите только вы</p></div></header><div class="col g16 f1" style="padding:12px 18px"><div class="n-me" style="background:var(--card)">Добавь запас на брак</div><p class="n-ans">Поле «Запас» добавлено, по умолчанию 10 %.</p>${grp('Версии', card(vers.map(([v, d, p]) => li(d, '', `<span class="m s num">${p}</span>`, `<span class="n-ico b s">${v}</span>`)).join('')))}</div><div class="n-bar">${composer('Что изменить?')}</div></div><main class="n-pane" style="display:block"><div class="r g8" style="justify-content:flex-end;padding:14px 16px 0">${round('code', 'Код')}${round('download', 'Скачать')}${btn('Поделиться', 'p', 'share-2')}</div><div style="max-width:680px;margin:0 auto">${calc}</div></main>` }
        : { bare: 1, white: 1, body: `<header class="r g8" style="padding:52px 12px 12px">${link('chevron-left', 'В медиа', 'PLibrary', '', 22)}<div class="f1" style="text-align:center"><h1 class="b el" style="font-size:17px;line-height:1.25">Калькулятор глазури</h1><button class="m r g4" style="font-size:13px;margin:0 auto">Версия 6 ${ic('chevron-down', 13)}</button></div>${round('share-2', 'Поделиться')}</header>${calc}<div class="n-bar">${composer('Что изменить?')}</div>` };
});
export { live, card, pad, grp, words, li, go, pick, fld, act, to, small, txt, stat, tiles, cols, col, table, bars, days, key, face, dots, def, set, adm, pages, old, setItems };
