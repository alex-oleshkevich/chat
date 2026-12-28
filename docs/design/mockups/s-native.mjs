// Нативное приложение на основе веб-версии: телефон 390×844 и планшет 1180×820
import * as L from './lib.mjs';
const { ic, img, tag, av, ring } = L;

const P = [390, 844];
const T = [1180, 820];
const nat = ([w, h], body, st = '') =>
    `<div class="app nat {{theme}}" style="width:${w}px;height:${h}px;${st}">${body}</div>`;
const round = (i, label, c = '', act = '', s = 20) =>
    `<button class="n-round ${c}" aria-label="${label}" ${act ? `onClick="{{${act}}}"` : ''}>${ic(i, s)}</button>`;
const link = (i, label, href, c = '', s = 20) =>
    `<a class="n-round ${c}" aria-label="${label}" href="${href}.dc.html">${ic(i, s)}</a>`;
const btn = (t, c = '', i = '', act = '', st = '') =>
    `<button class="n-btn ${c}" ${act ? `onClick="{{${act}}}"` : ''} style="${st}">${i ? ic(i, 18) : ''}${t}</button>`;
const when = (k, body) => `<sc-if value="{{${k}}}" hint-placeholder-val="{{true}}">${body}</sc-if>`;
const ico = (i, c = '') => `<span class="n-ico ${c}">${ic(i, 20)}</span>`;
const pic = (k, s = 40, r = 13) => img(k, '', `width:${s}px;height:${s}px;border-radius:${r}px;flex:none`);
const two = (t, d, st = '') =>
    `<span class="col f1" style="${st}"><span class="b el">${t}</span><span class="m s el">${d}</span></span>`;
const row = (lead, t, d, end = '', href = '') =>
    `<${href ? `a href="${href}.dc.html"` : 'div'} class="n-row">${lead}${two(t, d)}${end}</${href ? 'a' : 'div'}>`;
const time = (t) => `<span class="m s num">${t}</span>`;
const badge = (n) => `<span class="n-badge">${n}</span>`;

const sections = [
    ['chat', 'message-square', 'Чаты', 'PHome'],
    ['inbox', 'inbox', 'Входящие', 'PInbox'],
    ['loops', 'repeat', 'Лупы', 'PLoops'],
    ['lib', 'library', 'Медиа', 'PLibrary'],
];
const big = 'b" style="width:64px;height:64px;box-shadow:var(--shadow)';
const main = { loops: 'Новая лупа', lib: 'Загрузить' };
const tabs = (on) =>
    `<div class="n-bar"><nav class="n-tabs n-glass" aria-label="Разделы">${sections
        .map(
            ([k, i, t, h]) =>
                `<a href="${h}.dc.html" ${k === on ? 'class="on" aria-current="page"' : ''}>${ic(i, 22)}${t}${k === 'inbox' ? '<span class="n-badge" style="position:absolute;top:2px;left:54%;min-width:17px;height:17px;line-height:17px;padding:0 4px;font-size:11px">3</span>' : ''}</a>`,
        )
        .join('')}</nav>${main[on] ? (on === 'loops' ? link('plus', main[on], 'PLoopNew', big, 26) : round('plus', main[on], big, '', 26)) : link('plus', 'Новый чат', 'PNew', big, 26)}</div>`;
const top = (title, right) =>
    `<header class="r sb g8" style="padding:58px 16px 0 20px;min-height:102px;flex:none"><h1 class="n-title">${title}</h1><div class="r g8">${right}</div></header>`;

/* Чаты */
const chats = [
    ['fair', ico('pin'), 'План подготовки', 'Заявку надо подать до 14 марта', time('10:44'), 'PChat'],
    ['fair', `<span class="n-ico" style="background:#f1dbf6;color:#6b2580;font-weight:600">Л</span>`, 'Подарочные наборы', 'Лена печатает…', badge(2), 'PChat'],
    ['', ico('message-square'), 'Текст для открытки', 'Эту кружку сделали руками…', time('вчера'), 'PChat'],
    ['suppliers', ico('audio-lines'), 'Созвон с поставщиком', 'Глазурь подорожает с апреля', time('18 дек'), 'PChat'],
    ['', ico('layers'), 'Калькулятор глазури', 'Версия 3, считает на 40 изделий', time('15 дек'), 'PChat'],
    ['', ico('message-square'), 'Почему трескается дно', 'Снизьте скорость нагрева', time('2 дек'), 'PChat'],
];
const folders = [
    ['all', 'Все'],
    ['fair', 'Весенняя ярмарка'],
    ['photo', 'Каталог и фото'],
    ['suppliers', 'Поставщики'],
];
const working = `<a href="PCover.dc.html" class="n-card r g12" style="padding:12px 16px 12px 12px">${pic('plates', 56, 16)}<span class="col f1 g8"><span class="r sb g8"><span class="b el">Обложка каталога</span><span class="s pri b num">3 из 4</span></span><span class="meter"><i style="width:75%"></i></span></span></a>`;
const homeBody = `${top(
    'Чаты',
    `<button class="r g8 b" style="height:44px;padding:0 14px 0 8px;border-radius:22px;background:var(--card);box-shadow:var(--lift)" aria-label="Сменить пространство, сейчас Глина">${L.logo}Глина</button><a class="n-round" href="PSettings.dc.html" aria-label="Настройки. Потрачено $6,40 из $20" style="position:relative"><span style="position:absolute;inset:0">${ring(32, 44)}</span>${av('И', 'i')}</a>`,
)}
<button class="r g8 m" style="height:48px;margin:14px 16px 12px;padding:0 6px 0 16px;border-radius:24px;background:var(--card);box-shadow:var(--ring);flex:none">${ic('search', 19)}<span class="f1">Поиск по всем чатам</span></button>
<div class="n-scroll" style="padding:1px 16px 16px">${folders.map(([k, t]) => `<button class="n-chip {{on_${k}}}" onClick="{{go_${k}}}">${t}</button>`).join('')}</div>
<div class="col g12" style="padding:0 12px">${when('photo', working)}<div class="n-card">${chats.map(([f, ...c]) => when(f ? `in_${f}` : 'loose', row(c[0], c[1], c[2], c[3], c[4]))).join('')}</div></div>`;
const homeLogic = {
    state: `{ folder: 'all' }`,
    vals: `${folders.map(([k]) => `on_${k}: s.folder === '${k}' ? 'on' : '', go_${k}: set({ folder: '${k}' })`).join(', ')},
photo: s.folder === 'all' || s.folder === 'photo', loose: s.folder === 'all', in_fair: s.folder === 'all' || s.folder === 'fair', in_suppliers: s.folder === 'all' || s.folder === 'suppliers'`,
};
const home = nat(P, homeBody + tabs('chat'));

const menu = [
    ['pin', 'Закрепить'],
    ['pencil', 'Переименовать'],
    ['folder', 'В папку'],
    ['share-2', 'Поделиться'],
    ['archive', 'В архив'],
    ['trash-2', 'Удалить', 'color:var(--bad)'],
];
const press = nat(
    P,
    `<div class="col" aria-hidden="true" style="position:absolute;inset:0;filter:blur(14px);transform:scale(.97)">${homeBody.replaceAll(/ (onClick|href)="[^"]*"/g, '').replaceAll('<button', '<div').replaceAll('</button', '</div').replaceAll('<a ', '<div ').replaceAll('</a>', '</div>')}</div>
<a href="PHome.dc.html" aria-label="Закрыть меню" class="n-dim" style="background:rgba(243,243,245,.55)!important"></a>
<div class="col g12" style="position:absolute;left:16px;right:16px;top:178px">
<article class="n-card col g8" style="padding:16px 18px;box-shadow:var(--shadow)"><div class="r sb"><h1 class="n-h">Текст для открытки</h1>${time('вчера')}</div><p style="font-size:17px;line-height:1.45">Эту кружку сделали руками. Поэтому она чуть-чуть не такая, как соседняя, и второй такой нет.</p><span class="m s">Claude Opus 5.6 · без папки</span></article>
<div class="n-card" style="width:256px;box-shadow:var(--shadow)">${menu.map(([i, t, st = ''], n) => `<button class="r sb" style="width:100%;height:48px;padding:0 18px;${n ? 'border-top:1px solid var(--border);' : ''}${st}">${t}${ic(i, 19)}</button>`).join('')}</div></div>`,
);

/* Чат */
const table = `<table class="n-t"><thead><tr><th scope="col">Изделие</th><th scope="col" style="width:54px">Есть</th><th scope="col" style="width:66px">Берём</th><th scope="col" style="width:78px">Сделать</th></tr></thead><tbody>${[
    ['Кружки «Туман»', 64, 40, 0],
    ['Тарелки синие', 18, 30, 12],
    ['Миски', 31, 35, 4],
    ['Вазы «Север»', 22, 15, 0],
]
    .map(([t, a, b, c]) => `<tr><th scope="row">${t}</th><td>${a}</td><td>${b}</td><td class="${c ? 'b pri' : 'm'}">${c}</td></tr>`)
    .join('')}</tbody></table>`;
const file = `<div class="file" style="align-self:flex-end;height:54px;flex:none"><span>${ic('table', 18)}</span><span class="col"><span class="b" style="font-size:15px;line-height:1.25">Остатки, декабрь.xlsx</span><span class="m" style="font-size:13px;line-height:1.3">28 строк</span></span></div>`;
const talk = `${file}<div class="n-me" style="flex:none">Посмотри условия весенней ярмарки и наши остатки. Что берём и что нужно успеть сделать?</div>
<p class="n-ans">Берём 120 изделий. Кружек и ваз хватает, а 12 синих тарелок и 4 миски нужно сделать.</p>${table}
<p class="n-ans">На 16 изделий уйдёт один рабочий день.<br>Заявку ждут до 14 марта.<button class="n-cite" onClick="{{source}}">${ic('globe', 13)}Условия</button></p>`;
const under = `<div class="r sb" style="margin:-6px -10px 0"><button class="r g6 m s" style="height:44px;padding:0 10px" onClick="{{receipt}}">Claude Opus 5.6 · $0,07${ic('chevron-down', 14)}</button><div class="r">${round('copy', 'Скопировать', 'q m', '', 19)}${round('volume-2', 'Слушать', 'q m', '', 19)}${round('ellipsis', 'Ещё', 'q m', '', 19)}</div></div>`;
const composer = (ph = 'Спросите или поставьте задачу') =>
    `<div class="n-comp n-glass f1">${round('plus', 'Добавить', 'q', 'add', 22)}<label class="f1"><input aria-label="Сообщение" placeholder="${ph}" style="width:100%;height:44px;border:0;background:none;outline-offset:-2px;font:inherit;color:inherit;padding:0 2px;text-overflow:ellipsis"></label>${round('mic', 'Продиктовать', 'q', '', 20)}${link('audio-lines', 'Говорить голосом', 'PTalk', 'b')}</div>`;

const marked = `<div style="font-size:17px;line-height:1.6"><p class="m">Участники размещаются в крытом павильоне. Торговое оборудование можно арендовать.</p><p style="margin-top:12px"><span class="mk">Заявки принимаются до 14 марта включительно. Размер одного места 3 на 2 метра.</span></p><p class="m" style="margin-top:12px">Завоз товара накануне с 16:00 до 20:00. Въезд для машин со стороны двора.</p></div>`;
const sourceHead = (close) =>
    `<div class="r sb g8"><div class="f1"><h2 class="n-h">Условия для участников</h2><p class="m s">yarmarka-vesna.example, сегодня в 10:42</p></div>${close ? round('x', 'Закрыть', '" style="background:var(--accent)!important;box-shadow:none', 'close') : ''}</div>`;
const sourceActs = `<div class="r g8">${btn('Открыть', 'f1', 'globe')}${btn('Перепроверить', 'f1', 'shield-check')}</div>`;
const dim = '<button class="n-dim" aria-label="Закрыть" onClick="{{close}}"></button>';
const sheet = (k, body) => when(k, `${dim}<section class="n-sheet">${body}</section>`);
const toggle = `<button role="switch" aria-checked="{{web}}" aria-label="Искать в интернете" style="position:relative;flex:none;width:52px;height:32px;border-radius:16px;background:{{webBg}}" onClick="{{toggleWeb}}"><span style="position:absolute;top:2px;left:{{webX}};width:28px;height:28px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.25)"></span></button>`;
const arrow = `<span class="m">${ic('chevron-right', 18)}</span>`;
const addSheet = `<div class="r sb"><h2 class="n-h">Добавить к вопросу</h2>${round('x', 'Закрыть', '" style="background:var(--accent)!important;box-shadow:none', 'close')}</div>
<div class="r g8">${[
    ['camera', 'Камера'],
    ['scan-text', 'Скан'],
    ['paperclip', 'Файлы'],
    ['library', 'Медиа'],
]
    .map(([i, t]) => `<button class="col f1 g6" style="align-items:center;justify-content:center;height:84px;border-radius:22px;background:var(--accent);font-weight:500;font-size:14px">${ic(i, 24)}${t}</button>`)
    .join('')}</div>
<div class="n-scroll" style="margin:0 -20px;padding:0 20px">${['cups', 'plates', 'mug', 'flatlay', 'wheel'].map((k) => `<button aria-label="Фото из галереи" style="flex:none">${pic(k, 92, 18)}</button>`).join('')}</div>
<div class="n-card" style="background:var(--accent)"><div class="n-row" style="padding-left:16px!important">${ic('globe', 21)}<span class="f1 b">Интернет</span>${toggle}</div><button class="n-row" style="padding-left:16px!important">${ic('square-slash', 21)}<span class="f1 b">Умения</span><span class="m">4</span>${arrow}</button><button class="n-row" style="padding-left:16px!important">${ic('plug', 21)}<span class="f1 b">Подключения</span><span class="m">Почта и ещё 1</span>${arrow}</button><button class="n-row" style="padding-left:16px!important">${ic('sparkles', 21)}<span class="f1 b">Модель</span><span class="m">Claude Opus 5.6</span>${arrow}</button></div>`;
const line = (a, b, c = '') => `<div class="r sb g16" style="min-height:44px;${c}"><span>${a}</span><span class="num b">${b}</span></div>`;
const receiptSheet = `<div class="r sb"><h2 class="n-h">Чек за ответ</h2>${round('x', 'Закрыть', '" style="background:var(--accent)!important;box-shadow:none', 'close')}</div><div>${line('Прочитано 30 страниц, написано полстраницы', '$0,05')}${line('Поиск в интернете, 2 запроса', '$0,02')}${line('Платит мастерская', '$0,07', 'border-top:1px solid var(--border);margin-top:8px;padding-top:8px;font-weight:500')}</div>`;
const chatLogic = (open = '') => ({
    state: `{ sheet: '${open}', web: true }`,
    vals: `source: set({ sheet: 'source' }), add: set({ sheet: 'add' }), receipt: set({ sheet: 'receipt' }), close: set({ sheet: '' }), isSource: s.sheet === 'source', isAdd: s.sheet === 'add', isReceipt: s.sheet === 'receipt', web: String(s.web), webBg: s.web ? 'var(--brand)' : 'var(--input)', webX: s.web ? '22px' : '2px', toggleWeb: set({ web: !s.web })`,
});
const chat = nat(
    P,
    `<header class="r g8" style="padding:52px 12px 8px;flex:none">${link('chevron-left', 'К чатам', 'PHome', '', 22)}<div class="f1" style="text-align:center"><h1 class="b el" style="font-size:17px;line-height:1.25">План подготовки</h1><p class="m" style="font-size:13px;line-height:1.3">Весенняя ярмарка</p></div>${round('ellipsis', 'Действия с чатом')}</header>
<div class="col g16 f1" style="padding:8px 20px 100px;overflow-y:auto;scrollbar-width:none" data-scroll>${talk}${under}</div>
<div class="n-bar">${composer('Ваш вопрос')}</div>
${sheet('isSource', sourceHead(1) + marked + sourceActs)}${sheet('isAdd', addSheet)}${sheet('isReceipt', receiptSheet)}`,
    'background:var(--background)',
);

/* Обложка: снимок занимает экран, управление под большим пальцем */
const shots = [
    ['plates', 'Синие тарелки на дереве', '38% 50%'],
    ['cups', 'Чашки на белой полке', '30% 50%'],
    ['flatlay', 'Тарелки сверху', '30% 50%'],
    ['vases', 'Вазы «Север»', '66% 50%'],
];
const views = shots.map(([k, alt, pos], i) => when(`is${i}`, img(k, alt, `position:absolute;inset:0;width:100%;height:100%;border-radius:0;object-position:${pos}`))).join('');
const thumbs = (w, h) =>
    shots.map(([k, alt, pos], i) => `<button aria-label="Вариант ${i + 1}: ${alt}" aria-pressed="{{p${i}}}" onClick="{{pick${i}}}" style="flex:none;width:${w}px;height:${h}px;border-radius:16px;box-shadow:{{ring${i}}}">${img(k, '', `width:100%;height:100%;border-radius:16px;object-position:${pos}`)}</button>`).join('');
const coverLogic = {
    state: `{ i: 0, star: false }`,
    vals: `n: s.i + 1, star: set({ star: !s.star }), starred: String(s.star), starColor: s.star ? 'var(--brand)' : 'inherit', add: () => {}, ${shots.map((_, i) => `is${i}: s.i === ${i}, p${i}: String(s.i === ${i}), pick${i}: set({ i: ${i} }), ring${i}: s.i === ${i} ? '0 0 0 3px var(--background), 0 0 0 5px var(--brand)' : 'none'`).join(', ')}`,
};
const starBtn = `<button class="n-round" aria-label="В избранное" aria-pressed="{{starred}}" onClick="{{star}}" style="color:{{starColor}}">${ic('star', 20)}</button>`;
const cover = nat(
    P,
    `<div style="position:relative;height:566px;flex:none;border-radius:0 0 34px 34px;overflow:hidden;background:var(--accent)">${views}
<header class="r sb" style="position:absolute;left:12px;right:12px;top:52px">${link('chevron-left', 'К чатам', 'PHome', '', 22)}<div class="r g8">${starBtn}${round('share-2', 'Поделиться')}</div></header>
<span class="num b" style="position:absolute;left:16px;bottom:16px;height:32px;line-height:32px;padding:0 13px;border-radius:16px;background:rgba(16,16,20,.78);color:#fff;font-size:14px">Вариант {{n}} из 4</span></div>
<div class="r sb" style="padding:18px 20px 0;flex:none">${thumbs(78, 78)}</div>
<div class="r g8" style="padding:18px 16px 0"><a class="n-btn f1" href="PPhoto.dc.html">${ic('pencil', 18)}Править</a>${btn('В 4K, $0,12', 'p f1', 'sparkles')}</div>
<div class="n-bar">${composer('Что изменить?')}</div>`,
    'background:var(--background)',
);

/* Входящие: одно решение на экран */
const asks = [
    {
        t: 'Отправить ответ Томашу в магазине?',
        from: 'Ответы на отзывы, 09:01',
        body: `<p style="padding:14px 16px;border-radius:18px;background:var(--accent);font-size:17px;line-height:1.45">Томаш, вы правы, посылка задержалась на четыре дня. Мы сменили службу доставки, такого больше быть не должно.</p>`,
        why: 'Ответ увидят все покупатели, отозвать его нельзя.',
        yes: 'Отправить',
        no: 'Не отправлять',
    },
    {
        t: 'Написать новому адресату?',
        from: 'Папка «Поставщики», 08:47',
        body: `<p style="padding:14px 16px;border-radius:18px;background:var(--accent);font-size:17px;line-height:1.45"><span class="b">sklep@pracownia.example</span><br>Запрос цены на 200 коробок. Письмо от вашего имени, без вложений.</p>`,
        why: 'Этому адресу вы ещё не писали.',
        yes: 'Отправить письмо',
        no: 'Отклонить',
    },
    {
        t: 'Снова войти в почту?',
        from: 'Цены на глазурь, 1 декабря',
        body: `<p style="padding:14px 16px;border-radius:18px;background:var(--accent);font-size:17px;line-height:1.45"><span class="b">zakaz@glina.example</span><br>Вход истёк 28 октября. Лупа остановлена, не сделано два запуска.</p>`,
        why: 'Пропущенные запуски можно догнать.',
        yes: 'Войти в почту',
        no: 'Выключить лупу',
    },
];
const inboxLogic = {
    state: `{ i: 0 }`,
    vals: `next: set({ i: s.i + 1 }), again: set({ i: 0 }), left: 3 - s.i, more: s.i < 2, two: s.i < 1, done: s.i > 2, some: s.i < 3, ${asks.map((_, i) => `a${i}: s.i === ${i}`).join(', ')}`,
};
const news = [
    ['film', 'Сцена 1 готова', 'Ролик для ярмарки', '10:12'],
    ['git-branch', 'Лена вернула итог ветки', 'Подарочные наборы', '09:40'],
    ['circle-check', 'Сводка продаж готова', '47 заказов на 3 180 zł', '21 дек'],
];
const ask = (a, i) =>
    when(
        `a${i}`,
        `<article class="n-card col g12" style="position:relative;padding:20px 18px 18px;min-height:340px;box-shadow:var(--lift)"><p class="m s">${a.from}</p><h2 class="n-h" style="font-size:23px">${a.t}</h2>${a.body}<p class="m r g8 top s">${ic('circle-alert', 18)}<span>${a.why}</span></p><div class="r g8" style="margin-top:auto">${btn(a.no, 'f1', '', 'next', 'padding:0 8px!important')}${btn(a.yes, 'p f1', '', 'next', 'padding:0 8px!important')}</div></article>`,
    );
const under1 = (k, x, b) =>
    when(k, `<span aria-hidden="true" style="position:absolute;left:${x}px;right:${x}px;bottom:${b}px;height:60px;border-radius:24px;background:var(--card);box-shadow:var(--lift)"></span>`);
const inbox = nat(
    P,
    `${top('Входящие', round('bell', 'Уведомления'))}
<div class="col g16" style="padding:16px 12px 0">${when('some', `<h2 class="b" style="padding:0 8px">Ждут вас: {{left}}</h2>`)}
<div style="position:relative;margin-bottom:12px">${under1('two', 28, -18)}${under1('more', 14, -9)}${asks.map(ask).join('')}${when('done', `<div class="n-card col g12" style="padding:22px 18px 18px;align-items:flex-start">${ico('check', 'a')}<h2 class="n-h">Решений больше нет</h2><p class="m">Напишем, когда снова понадобитесь.</p>${btn('Вернуть карточки', '', 'undo-2', 'again')}</div>`)}</div>
<h2 class="b" style="padding:0 8px">Остальное</h2><div class="n-card">${news.map(([i, t, d, w]) => row(ico(i, 'a'), t, d, time(w))).join('')}</div></div>${tabs('inbox')}`,
);

/* Лупы */
const runs = (s) =>
    `<span class="r" aria-hidden="true" style="gap:3px;flex:none">${[...s].map((x) => `<i style="width:5px;height:20px;border-radius:3px;background:${{ o: 'var(--brand-mid)', n: 'var(--attn-solid)', b: 'var(--bad)', p: 'var(--brand)' }[x] ?? 'var(--accent)'}"></i>`).join('')}</span>`;
const loops = [
    ['Ответы на отзывы', 'каждый день, 09:00', 'ooooonon', tag('Нужны вы', 'need')],
    ['Следить за страницей ярмарки', 'каждый день, 08:00', '..o.....', tag('Без изменений')],
    ['Сводка продаж за неделю', 'понедельник, 08:30', 'oooooopo', tag('Сделано', 'ok', 'check')],
    ['Посты в Instagram', 'вторник и пятница', 'opooooop', tag('Частично', 'a', 'circle-dashed')],
    ['Цены на глазурь', 'первое число', 'oooooobb', tag('Сбой', 'bad', 'triangle-alert')],
    ['Напомнить про печь', 'среда, 07:30', 'oooooooo', tag('Пауза', '', 'pause')],
];
const loopsM = nat(
    P,
    `${top('Лупы', '')}
<p class="m" style="padding:4px 20px 16px">Завтра в 08:00. За декабрь $2,69 из $8.</p>
<div class="n-card" style="margin:0 12px">${loops
        .map(([t, w, r, s], i) => `<a href="PLoop.dc.html" class="col g8" style="width:100%;padding:14px 16px;${i ? 'border-top:1px solid var(--border)' : ''}"><span class="r sb g8"><span class="b el">${t}</span>${runs(r)}</span><span class="r sb g8"><span class="m s">${w}</span>${s}</span></a>`)
        .join('')}</div>${tabs('loops')}`,
);

/* Медиа */
const tile = (k, h, label, extra = '') =>
    `<button aria-label="${label}" style="position:relative;display:block;width:100%">${img(k, '', `width:100%;height:${h}px;border-radius:20px`)}${extra ? `<span class="num" style="position:absolute;right:8px;top:8px;height:26px;line-height:26px;padding:0 10px;border-radius:13px;background:rgba(16,16,20,.78);color:#fff;font-size:13px;font-weight:500">${extra}</span>` : ''}</button>`;
const doc = (i, t, d) =>
    `<button class="col g8" style="width:100%;height:128px;padding:14px;border-radius:20px;background:var(--card);justify-content:space-between">${ico(i, 'a')}<span class="col" style="width:100%"><span class="b" style="font-size:15px;line-height:1.25">${t}</span><span class="m" style="font-size:13px">${d}</span></span></button>`;
const library = nat(
    P,
    `${top('Медиа', round('search', 'Найти'))}
<div class="n-scroll" style="padding:14px 16px 16px">${['Всё', 'Картинки', 'Видео', 'Звук', 'Документы'].map((t, i) => `<button class="n-chip ${i ? '' : 'on'}">${t}</button>`).join('')}</div>
<div class="r top g8" style="padding:0 12px"><div class="col g8 f1">${tile('plates', 214, 'Обложка каталога', '4 версии')}${doc('table', 'Остатки, декабрь.xlsx', '28 строк')}${tile('wheel', 132, 'Ролик для ярмарки', '0:18')}${tile('gifts', 170, 'Подарочные коробки')}</div><div class="col g8 f1">${tile('cups', 132, 'Чашки, белая полка', '3 версии')}${tile('vases', 214, 'Вазы «Север»')}${doc('file-text', 'Договор аренды.pdf', '4 страницы')}${tile('flatlay', 170, 'Тарелки сверху', '6 версий')}</div></div>${tabs('lib')}`,
);

/* Разговор */
const wave = [16, 30, 52, 84, 120, 72, 104, 148, 110, 64, 92, 56, 34, 20];
const voice = nat(
    P,
    `<header class="r sb" style="padding:54px 16px 0"><span class="n-round q"></span><p class="b">План подготовки</p>${round('volume-2', 'Динамик')}</header>
<div class="col f1 g16" style="padding:36px 26px 0"><p class="m" style="font-size:20px;line-height:1.4">А если Лена заболеет, успеем с тарелками?</p><p style="font-size:30px;line-height:1.24;font-weight:500;letter-spacing:-.025em">Успеете. На 16 изделий нужен один день, начать можно<span class="m"> даже 12 марта, за два дня до заявки.</span></p></div>
<div class="r" aria-hidden="true" style="justify-content:center;gap:8px;height:170px">${wave.map((h, i) => `<i style="width:9px;height:${h}px;border-radius:5px;background:var(--brand);opacity:${i > 8 ? 0.45 : 1}"></i>`).join('')}</div>
<p class="m" style="text-align:center;padding:14px 0 26px">Коснитесь, чтобы перебить</p>
<div class="r sb" style="padding:0 34px 52px"><button class="n-round" aria-label="Выключить микрофон" style="width:68px;height:68px">${ic('mic', 26)}</button><a class="n-round" href="PChat.dc.html" aria-label="Закончить разговор" style="width:84px;height:84px;background:#d93a35!important;color:#fff!important">${ic('x', 32)}</a><button class="n-round" aria-label="Показать камере" style="width:68px;height:68px">${ic('camera', 26)}</button></div>`,
);

/* Экран блокировки */
const glass = 'background:rgba(38,38,44,.86);color:#fff;border-radius:26px;padding:14px 16px';
const lock = nat(
    P,
    `${img('vases', '', 'position:absolute;inset:0;width:100%;height:100%;border-radius:0;object-position:68% 50%')}
<div style="position:relative;color:#fff;text-align:center;padding-top:76px"><p style="font-size:19px;font-weight:500">Воскресенье, 27 декабря</p><p class="num" style="font-size:92px;line-height:1;font-weight:500;letter-spacing:-.05em">10:31</p></div>
<div class="col g8" style="position:absolute;left:12px;right:12px;bottom:44px">
<a href="PInbox.dc.html" class="col g12" style="${glass}"><span class="r g12 top">${L.logo.replace('class="av w"', 'class="av w" style="width:38px;height:38px;border-radius:11px;background:#fff;color:#18181c"')}<span class="f1"><span class="r sb"><span class="b">Отправить ответ Томашу?</span><span style="font-size:13px;color:#c9c9d0">сейчас</span></span><span style="display:block;font-size:15px;line-height:1.4;color:#e4e4e8">«Вы правы, посылка задержалась на четыре дня. Мы сменили службу доставки…»</span></span></span></a>
<div class="r g8"><button class="n-btn f1" style="background:rgba(38,38,44,.86)!important;color:#fff">Прочитать</button><button class="n-btn f1" style="background:#fff!important;color:#18181c">Отправить</button></div>
<a href="PCover.dc.html" class="col g12" style="${glass}"><span class="r sb"><span class="b">Обложка каталога</span><span class="num" style="color:#a9bfff;font-weight:500">ещё 20 секунд</span></span><span class="r g8">${shots
        .map(([k, , pos], i) => (i < 3 ? img(k, '', `flex:1;min-width:0;height:76px;border-radius:14px;object-position:${pos}`) : `<span class="r" style="flex:1;height:76px;border-radius:14px;justify-content:center;background:rgba(255,255,255,.14)">${ring(60, 28)}</span>`))
        .join('')}</span></a></div>`,
);

/* Планшет */
const nav = (i, t, on, end = '', href = '') =>
    `<a class="n-nav ${on ? 'on' : ''}" ${on ? 'aria-current="page"' : ''} ${href ? `href="${href}.dc.html"` : 'href="#"'}>${i ? ic(i, 20) : '<span style="width:20px"></span>'}<span class="f1 el">${t}</span>${end}</a>`;
const side = (on) =>
    `<nav class="n-side" aria-label="Чаты и разделы"><div class="r sb"><span class="r g8 n-h">${L.logo}Глина</span><div class="r g4">${link('plus', 'Новый чат', 'TNew', '" style="background:var(--primary)!important;color:var(--primary-foreground)', 21)}</div></div>
<button class="r g8 m" style="height:44px;padding:0 14px;border-radius:22px;background:var(--card);box-shadow:var(--ring);flex:none">${ic('search', 18)}Поиск</button>
<div class="col g2">${nav('inbox', 'Входящие', on === 'inbox', badge(3), 'TInbox')}${nav('repeat', 'Лупы', on === 'loops', '', 'TLoops')}${nav('library', 'Медиа', on === 'lib', '', 'TLibrary')}</div>
<div class="col g2 f1"><p class="m s" style="padding:4px 12px">Весенняя ярмарка</p>${nav('pin', 'План подготовки', on === 'chat', '', 'TChat')}${nav('users', 'Подарочные наборы', false, badge(2))}${nav('file-text', 'Листовка ярмарки', false)}<p class="m s" style="padding:12px 12px 4px">Каталог и фото</p>${nav('image', 'Обложка каталога', on === 'cover', '', 'TCover')}${nav('film', 'Ролик для ярмарки', on === 'video', '', 'TVideo')}</div>
<a href="TProfile.dc.html" class="r g8" style="padding:0 8px;min-height:44px" aria-label="Настройки и расход">${av('И', 'i')}<span class="b f1">Ира</span><span class="m s num">$6,40 из $20</span>${ring(32, 20)}</a></nav>`;
const paneHead = (left, t, d, right) =>
    `<header class="r g12" style="padding:14px 16px 10px;flex:none">${left}<div class="f1"><h1 class="b el" style="font-size:18px;line-height:1.25">${t}</h1><p class="m s">${d}</p></div>${right}</header>`;
const tTalk = `<div class="col g16" style="width:100%;max-width:620px;margin:0 auto">${talk.replace('style="flex:none">Посмотри', 'style="flex:none;max-width:440px">Посмотри')}${under}</div>`;
const tChat = nat(
    T,
    `${side('chat')}<main class="n-pane"><div class="col f1" style="position:relative">${paneHead('', 'План подготовки', 'Весенняя ярмарка', round('share-2', 'Поделиться') + round('ellipsis', 'Действия с чатом'))}<div class="f1" style="padding:6px 28px 104px;overflow-y:auto;scrollbar-width:none" data-scroll>${tTalk}</div><div class="n-bar" style="left:20px;right:20px;bottom:18px">${composer()}</div></div>
${when('isSource', `<aside class="col g16" style="--accent:var(--card);width:326px;flex:none;padding:24px 20px;background:var(--muted)">${sourceHead(1)}${marked}<p class="m s">Копия страницы сохранена, даже если сайт изменится.</p>${sourceActs.replace('r g8', 'col g8').replaceAll('n-btn f1', 'n-btn')}</aside>`)}
${when('isAdd', `${dim}<section class="n-sheet" style="left:20px;right:auto;bottom:86px;width:400px;border-radius:30px;padding-bottom:20px;box-shadow:var(--shadow)">${addSheet}</section>`)}${when('isReceipt', `${dim}<section class="n-sheet" style="left:20px;right:auto;bottom:86px;width:420px;border-radius:30px;padding-bottom:20px;box-shadow:var(--shadow)">${receiptSheet}</section>`)}</main>`,
    'flex-direction:row',
);

const pens = ['pencil', 'eraser', 'crop', 'type'];
const tCover = nat(
    T,
    `<div class="col" style="width:372px;flex:none;position:relative;background:var(--background)"><header class="r g8" style="padding:34px 14px 10px">${link('panel-left', 'Показать чаты', 'TChat')}<div class="f1"><h1 class="b el" style="font-size:18px;line-height:1.25">Обложка каталога</h1><p class="m s">Каталог и фото</p></div></header>
<div class="col g16 f1" style="padding:10px 20px 100px"><div class="n-me">Наша посуда на простом фоне, мягкий дневной свет</div><p class="n-ans">Готовы 4 варианта. Обведите карандашом, что изменить.</p><div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px">${thumbs(160, 118).replaceAll('width:160px', 'width:100%')}</div>${when('is0', `<div class="n-me r g12" style="padding:10px 16px 10px 10px"><span style="width:48px;height:48px;border-radius:14px;overflow:hidden;flex:none">${img('plates', '', 'width:150px;height:100px;max-width:none;border-radius:0;margin:-38px 0 0 -2px')}</span><span>Убери тёмные тарелки</span></div><p class="m r g8">${ic('sparkles', 18)}Перерисую только обведённое, $0,02</p>`)}</div><div class="n-bar">${composer('Что изменить?')}</div></div>
<main class="n-pane" style="margin:10px;background:var(--accent)">${views}
${when('is0', `<svg role="img" aria-label="Обведённые тёмные тарелки" viewBox="0 0 788 800" style="position:absolute;inset:0;width:100%;height:100%"><path d="M8 262C64 226 150 234 196 296C234 348 238 450 232 552C224 676 140 768 48 770C26 770 12 760 8 742" fill="rgba(43,89,245,.2)" stroke="#fff" stroke-width="9" stroke-linecap="round"></path><path d="M8 262C64 226 150 234 196 296C234 348 238 450 232 552C224 676 140 768 48 770C26 770 12 760 8 742" fill="none" stroke="#2b59f5" stroke-width="5" stroke-linecap="round"></path></svg>`)}
<div class="r g8" style="position:absolute;right:16px;top:16px">${starBtn}${round('share-2', 'Поделиться')}<button class="n-btn p" style="height:44px">${ic('sparkles', 18)}В 4K, $0,12</button></div>
<div class="n-glass r g4" style="position:absolute;left:50%;bottom:20px;margin-left:-146px;width:292px;padding:6px;border-radius:32px;justify-content:space-between">${pens.map((i, n) => `<button class="n-round ${n ? 'q' : 'b'}" style="width:52px;height:52px" aria-label="${['Обвести', 'Стереть обводку', 'Обрезать', 'Подписать'][n]}">${ic(i, 22)}</button>`).join('')}<button class="n-round q" style="width:52px;height:52px" aria-label="Отменить">${ic('undo-2', 22)}</button></div></main>`,
    'flex-direction:row',
);

const tInbox = nat(
    T,
    `${side('inbox')}<main class="n-pane"><section class="col" style="width:368px;flex:none;border-right:1px solid var(--border);padding:22px 12px 0"><div class="r sb" style="padding:0 8px 14px"><h1 class="n-title" style="font-size:28px">Входящие</h1>${round('bell', 'Уведомления', 'q')}</div>
<h2 class="m s" style="padding:0 12px 6px">Ждут вас</h2><div class="col g4">${asks.map((a, i) => `<button class="col" onClick="{{open${i}}}" aria-pressed="{{p${i}}}" style="padding:12px;border-radius:18px;background:{{bg${i}}}"><span class="b" style="line-height:1.3">${a.t}</span><span class="m s">${a.from}</span></button>`).join('')}</div>
<h2 class="m s" style="padding:18px 12px 0">Остальное</h2>${news.map(([i, t, d, w]) => row(ico(i, 'a'), t, d, time(w))).join('')}</section>
<div class="f1">${asks
        .map((a, i) =>
            when(
                `a${i}`,
                `<article class="col g16" style="height:100%;padding:34px 36px 28px"><p class="m">${a.from}</p><h2 class="n-title" style="font-size:30px">${a.t}</h2>${i ? '' : `<div class="col g6" style="padding:4px 0"><p class="b">Томаш, покупатель</p><p style="font-size:17px;line-height:1.5">Кружка красивая, но посылка шла на четыре дня дольше, чем обещали.</p></div><p class="b">Наш ответ</p>`}${a.body}<p class="m r g8 top">${ic('circle-alert', 20)}<span>${a.why}</span></p><div class="r g8" style="margin-top:auto">${btn(a.no, 'f1')}${i ? '' : btn('Изменить', 'f1', 'pencil')}${btn(a.yes, 'p f1')}</div></article>`,
            ),
        )
        .join('')}</div></main>`,
    'flex-direction:row',
);
const tInboxLogic = {
    state: `{ i: 0 }`,
    vals: asks.map((_, i) => `a${i}: s.i === ${i}, p${i}: String(s.i === ${i}), open${i}: set({ i: ${i} }), bg${i}: s.i === ${i} ? 'var(--accent)' : 'transparent'`).join(', '),
};

const tTall = nat(
    [820, 1180],
    `${paneHead(link('panel-left', 'Показать чаты', 'TChat'), 'План подготовки', 'Весенняя ярмарка', round('share-2', 'Поделиться') + round('ellipsis', 'Действия с чатом')).replace('padding:14px 16px 10px', 'padding:36px 24px 14px')}
<div class="f1" style="padding:20px 60px 0">${tTalk.replaceAll('max-width:620px', 'max-width:660px')}</div>
${when('isSource', `<button class="n-dim" style="background:none!important" aria-label="Закрыть" onClick="{{close}}"></button><section class="col g16" style="position:absolute;left:180px;top:638px;width:400px;padding:20px;border-radius:30px;background:var(--popover);box-shadow:var(--shadow)"><span aria-hidden="true" style="position:absolute;left:140px;top:-8px;width:18px;height:18px;border-radius:4px;background:var(--popover);transform:rotate(45deg)"></span>${sourceHead(1)}${marked}${sourceActs}</section>`)}
<div class="n-bar" style="left:80px;right:80px;bottom:30px">${composer()}</div>${when('isAdd', `${dim}<section class="n-sheet" style="left:80px;right:auto;bottom:98px;width:400px;border-radius:30px;padding-bottom:20px;box-shadow:var(--shadow)">${addSheet}</section>`)}${when('isReceipt', `${dim}<section class="n-sheet" style="left:80px;right:auto;bottom:98px;width:420px;border-radius:30px;padding-bottom:20px;box-shadow:var(--shadow)">${receiptSheet}</section>`)}`,
    'background:var(--background)',
);

const ph = (id, title, html, logic, more = {}) => ({ id, title, html, logic, size: P, phone: 1, ...more });
const tb = (id, title, html, logic, size = T) => ({ id, title, html, logic, size, radius: 28 });
export const parts = { P, T, nat, round, link, btn, when, ico, pic, row, time, badge, tabs, top, side, runs, tile, doc, loops, arrow, composer, dim, wave, shots };
export const old = Object.fromEntries(
    [
        ph('PHome', 'Чаты', home, homeLogic),
        ph('PPress', 'Долгое нажатие на чат', press, homeLogic),
        ph('PChat', 'Чат', chat, chatLogic()),
        ph('PSource', 'Источник в шторке', chat, chatLogic('source')),
        ph('PAdd', 'Что добавить к вопросу', chat, chatLogic('add')),
        ph('PCover', 'Обложка каталога', cover, coverLogic),
        ph('PInbox', 'Входящие', inbox, inboxLogic),
        ph('PLoops', 'Лупы', loopsM),
        ph('PLibrary', 'Медиа', library),
        ph('PTalk', 'Разговор голосом', voice, undefined, { dark: 1 }),
        ph('PLock', 'Экран блокировки', lock),
        ph('PChatDark', 'Чат, тёмная тема', chat, chatLogic(), { dark: 1 }),
        tb('TChat', 'Чат и источник', tChat, chatLogic('source')),
        tb('TCover', 'Обложка каталога', tCover, coverLogic),
        tb('TInbox', 'Входящие', tInbox, tInboxLogic),
        tb('TTall', 'Чат, вертикально', tTall, chatLogic('source'), [820, 1180]),
    ].map((s) => [s.id, s]),
);
