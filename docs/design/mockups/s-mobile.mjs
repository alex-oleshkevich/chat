import * as L from './lib.mjs';
import { flyer } from './s-artifacts.mjs';
const { ic, ib, btn, go, tag, av, seg, sw, phone, tabs, receipt, meter, img } = L;

const head = (l, t, r) => `<header class="ph-h">${l}<h1 class="f1 el b" style="font-size:17px">${t}</h1>${r}</header>`;
const back = (h) => `<a class="ib" href="${h}.dc.html" aria-label="Назад">${ic('chevron-left', 22)}</a>`;
const mrow = (i, t, d, w, x = '', h = 'MChat') =>
    `<a href="${h}.dc.html" class="r g12" style="padding:11px 0;min-height:44px"><span class="m">${ic(i, 20)}</span><span class="col f1"><span class="r g8"><span class="b el" style="font-size:15.5px">${t}</span>${x}</span><span class="m el s">${d}</span></span><span class="s m num">${w}</span></a>`;
const mcomp = (ph, price) =>
    `<div style="padding:6px 12px 26px;flex:none;background:var(--background)"><div class="comp" style="padding:6px 6px 6px 16px;gap:2px"><div class="r" style="margin:0"><span class="ph f1" style="padding:8px 0 4px">${ph}</span></div><div class="r sb"><span class="r">${ib('plus', 'Добавить')}${ib('globe', 'Интернет', '')}</span><span class="r g4"><span class="s m num" style="padding-right:6px">${price}</span>${ib('mic', 'Диктовать')}<button class="send" aria-label="Отправить" style="width:42px;height:42px">${ic('arrow-up', 20)}</button></span></div></div></div>`;

const home =
    phone(`<header class="ph-h" style="padding:0 6px 0 16px"><h1 class="f1"><button class="r g8" style="height:44px">${L.logo}<span class="b" style="font-size:17px">Глина</span>${ic('chevron-down', 15)}</button></h1><a class="ib" href="MUsage.dc.html" aria-label="Мой расход">${ic('wallet', 21)}</a></header><div class="col f1 g16" style="padding:6px 16px 0;overflow:hidden"><button class="fld m" style="height:44px;border-radius:12px">${ic('search')}Поиск по всем чатам</button><div><div class="r sb" style="height:32px"><h2 class="b">Папки</h2><button class="pri b" style="min-height:44px">Все</button></div><div class="r g8" style="overflow:hidden">${[
        ['Весенняя ярмарка', '11'],
        ['Каталог и фото', '14'],
        ['Поставщики', '6'],
    ]
        .map(
            ([t, n]) =>
                `<a href="MChat.dc.html" class="col sb" style="width:142px;height:88px;padding:12px 13px;flex:none;background:var(--muted);border-radius:16px"><span class="m">${ic('folder', 19)}</span><span><span class="b" style="display:block;line-height:1.2">${t}</span></span></a>`,
        )
        .join('')}</div></div>
<div class="col"><h2 class="b" style="padding-bottom:2px">Недавние</h2><div class="list">${mrow('pin', 'План подготовки', 'Заявку надо подать до 14 марта', '10:44')}${mrow('image', 'Обложка каталога', '4 варианта готовы', '10:31', '', 'MPhoto')}${mrow('users', 'Подарочные наборы', 'Лена печатает…', '09:20', tag('2', 'a'), 'MRoom')}${mrow('message-square', 'Текст для открытки', 'Эту кружку сделали руками…', 'вчера')}${mrow('audio-lines', 'Созвон с поставщиком', 'Глазурь подорожает с апреля', '18 дек')}${mrow('message-square', 'Почему трескается дно', 'Снизьте скорость нагрева', '2 дек')}</div></div></div><a class="send" href="MChat.dc.html" aria-label="Новый чат" style="position:absolute;right:16px;bottom:94px;width:56px;height:56px;box-shadow:var(--shadow)">${ic('plus', 24)}</a>${tabs('chat')}`);

const chatM = phone(
    `<header class="ph-h">${back('MHome')}<div class="col f1"><h1 class="b el" style="font-size:16px">План подготовки</h1><button class="s m r g4">Claude Opus 5.6 ${ic('pin', 12)}</button></div>${ib('share-2', 'Поделиться')}</header><div class="col f1 g12" style="padding:8px 16px;overflow:hidden"><div class="me" style="max-width:310px">Посмотри условия весенней ярмарки и наши остатки. Что берём и что нужно успеть сделать?</div><div class="prose"><p>На ярмарку берём 120 изделий. Кружек и ваз хватает, а вот 12 синих тарелок и 4 миски нужно сделать.<button class="cite">1</button></p></div><div class="card list" style="padding:0 14px"><div class="r sb s m" style="height:32px"><span class="f1">Изделие</span><span style="width:60px;text-align:right">Берём</span><span style="width:74px;text-align:right">Сделать</span></div>${[
        ['Тарелки синие', '30', '12'],
        ['Миски', '35', '4'],
        ['Кружки «Туман»', '40', ''],
        ['Вазы «Север»', '15', ''],
    ]
        .map(
            ([a, b, c]) =>
                `<div class="r g8" style="height:42px;gap:0"><span class="f1">${a}</span><span class="num" style="width:60px;text-align:right">${b}</span><span class="num ${c ? 'b' : 'm'}" style="width:74px;text-align:right">${c || 0}</span></div>`,
        )
        .join(
            '',
        )}</div><div class="prose"><p>Заявку надо подать до 14 марта, место 3 на 2 метра.<button class="cite">2</button></p></div>${receipt(
        {
            items: [
                ['wallet', '$0,07'],
                ['book-open', '2 источника'],
                ['brain', '1 факт'],
            ],
        },
    )}<div class="r g8"><button class="btn sm">${ic('repeat', 16)}Повторять</button><button class="btn sm">${ic('volume-2', 16)}Слушать</button></div></div>${mcomp('Спросите', '≈ $0,06')}`,
);

const roomM = phone(
    `<header class="ph-h">${back('MHome')}<div class="col f1"><h1 class="b el" style="font-size:16px">Подарочные наборы</h1><span class="s m">Марк и Лена здесь</span></div>${ib('user-plus', 'Пригласить')}</header><div class="col f1 g16" style="padding:8px 16px;overflow:hidden">${[
        [
            'М',
            '',
            'Марк',
            '<span class="pri b">@Claude</span> посчитай цену двух наборов, если коробка 6 zł, а кружка 45 zł',
        ],
        [
            'ai',
            'ai',
            'Claude Opus 5.6',
            'Набор с одной кружкой обходится в 51 zł, с двумя в 96 zł. С наценкой 40% это 71 и 134 zł.',
        ],
        ['И', 'i', 'Ира', '<span class="pri b">@Claude</span> посмотри в моей почте, что ответила типография'],
    ]
        .map(
            ([l, c, n, t]) =>
                `<div class="r top g8">${av(l, c)}<div class="f1"><span class="b">${n}</span><p style="font-size:15.5px;line-height:1.45">${t}</p></div></div>`,
        )
        .join(
            '',
        )}<section class="card col g12" style="padding:14px;background:var(--muted);box-shadow:none"><span class="r g8 b">${ic('eye-off', 17)}Видите только вы</span><p style="font-size:15.5px">200 наклеек по 0,90 zł, готовы за 4 рабочих дня.</p>${btn('Показать всем', 'p block')}<div class="r g8">${btn('Изменить', 'f1')}${btn('Не показывать', 'f1')}</div></section></div>${mcomp('Напишите всем, @ зовёт ИИ', '')}`,
);

const inboxM = phone(
    `<header class="ph-h" style="padding:0 6px 0 16px"><h1 class="f1 h1">Входящие</h1>${ib('settings', 'Настройки уведомлений')}</header><div class="col f1 g16" style="padding:8px 16px;overflow:hidden"><article class="card col g12" style="padding:16px"><div class="r sb">${tag('Нужны вы', 'need')}<span class="s m">1 из 3</span></div><h2 class="h2">Отправить ответ Томашу?</h2><div class="doc" style="background:var(--muted);border-radius:10px;padding:12px 14px;font-size:16px;line-height:1.5">Томаш, вы правы, посылка задержалась на четыре дня. Мы сменили службу доставки, такого больше быть не должно.</div><p class="m">Ответ увидят все покупатели, отозвать его нельзя.</p>${btn('Отправить', 'p block')}<div class="r g8">${btn('Изменить', 'f1')}${btn('Не отправлять', 'f1')}</div></article><div><h2 class="b">Остальное</h2><div class="list">${mrow('film', 'Сцена 1 готова', 'Ролик для ярмарки', '10:12', '', 'MPhoto')}${mrow('at-sign', 'Марк упомянул вас', 'План подготовки', '20 дек')}${mrow('circle-check', 'Сводка продаж готова', '47 заказов на 3 180 zł', '21 дек', '', 'MLoops')}</div></div></div>${tabs('inbox')}`,
);

const lm = (t, w, s) =>
    `<div class="r g12" style="padding:13px 0"><div class="col f1"><span class="b el" style="font-size:15.5px">${t}</span><span class="s m">${w}</span></div>${s}</div>`;
const loopsM = phone(
    `<header class="ph-h" style="padding:0 6px 0 16px"><h1 class="f1 h1">Лупы</h1>${ib('plus', 'Новая лупа')}</header><div class="col f1 g16" style="padding:8px 16px;overflow:hidden"><div class="list">${lm('Ответы на отзывы', 'каждый день, 09:00', tag('Нужны вы', 'need'))}${lm('Следить за страницей ярмарки', 'каждый день, 08:00', tag('Без изменений'))}${lm('Сводка продаж за неделю', 'понедельник, 08:30', tag('Сделано', 'ok', 'check'))}${lm('Посты в Instagram', 'вторник и пятница', tag('Частично', 'a', 'circle-dashed'))}${lm('Цены на глазурь', 'первое число', tag('Сбой', 'bad', 'triangle-alert'))}${lm('Напомнить про печь', 'среда, 07:30', tag('Пауза', '', 'pause'))}</div><section class="card col g12" style="padding:16px"><div><p class="b" style="font-size:15.5px">«Цены на глазурь» не может войти в почту</p><p class="m">Два запуска не сделаны, их можно догнать.</p></div>${btn('Войти в почту', 'p block')}</section><div class="col g8"><div class="r sb"><span class="b">Декабрь</span><span class="num">$2,69 из $8</span></div>${meter(34)}</div></div>${tabs('loops')}`,
);

const photoM = `<div class="app phone dark"><header class="ph-h">${back('MHome')}<h1 class="f1 b el" style="font-size:16px">Чашки, белая полка</h1><button class="btn p sm">Готово</button></header><div class="f1 r" style="justify-content:center;min-height:0;position:relative">${img('cups', 'Чашки, одна закрашена пальцем', 'width:390px;height:440px;border-radius:0;object-position:42% 50%')}<svg aria-hidden="true" width="390" height="440" viewBox="0 0 390 440" style="position:absolute;top:50%;left:0;transform:translateY(-50%)"><path transform="translate(-66 3)" d="M210 268c18-12 102-12 118 0 8 34-2 74-20 98-18 12-62 12-78 0-16-22-26-62-20-98z" fill="#86a5ff" fill-opacity=".5" stroke="#ffffff" stroke-width="2.5" stroke-dasharray="7 5"></path></svg><span class="tag" style="position:absolute;left:12px;top:12px">${ic('shield-check', 13)}Остальное защищено</span></div><div class="col g12" style="padding:12px 16px;border-top:1px solid var(--border)"><div class="fld" style="height:48px;border-radius:12px;padding-right:4px"><span class="f1" style="font-size:15.5px">Синяя глазурь<span class="caret"></span></span><span class="s m num">$0,04</span><button class="btn p sm" style="height:40px">Заменить</button></div></div><nav class="r" aria-label="Инструменты" style="padding:4px 8px 26px;justify-content:space-between">${[
    ['crop', 'Кадр'],
    ['sliders-horizontal', 'Цвет'],
    ['eraser', 'Стереть'],
    ['brush', 'Область', 1],
    ['scan', 'Фон'],
    ['history', 'Версии'],
]
    .map(
        ([i, t, on]) =>
            `<button class="col g4 s" style="align-items:center;justify-content:center;width:60px;height:52px;border-radius:10px;${on ? 'background:var(--accent);color:var(--foreground)' : ''}">${ic(i, 21)}${t}</button>`,
    )
    .join('')}</nav></div>`;

const artM = phone(
    `<header class="ph-h">${back('MHome')}<div class="col f1"><h1 class="b el" style="font-size:16px">Листовка ярмарки</h1><span class="s m">Версия 4, правила Лена</span></div>${ib('share-2', 'Поделиться')}</header><div class="f1 r" style="background:var(--muted);justify-content:center;position:relative;min-height:0"><div style="box-shadow:var(--shadow);position:relative">${flyer('a', 310, 438)}<span style="position:absolute;left:14px;top:14px;width:228px;height:96px;border:2px solid #86a5ff"></span></div></div><div class="col g12" style="padding:14px 16px;border-top:1px solid var(--border)"><div class="r sb"><h2 class="b">Заголовок</h2>${tag('Бесплатно', 'ok', 'check')}</div><div class="r g8">${btn('Текст', 'f1', 'type')}${btn('Цвет', 'f1', 'palette')}${btn('Размер', 'f1', 'maximize-2')}</div></div>${mcomp('Изменить заголовок…', '≈ $0,01')}`,
);

const usageM = phone(
    `<header class="ph-h">${back('MHome')}<h1 class="f1 b" style="font-size:17px">Мой расход</h1></header><div class="col f1 g24" style="padding:12px 16px;overflow:hidden"><div class="col g12"><div class="r sb"><span class="h1 num">$6,40 из $20</span></div>${meter(32)}<p class="m">Сброс 1 января. При таком темпе выйдет примерно $8.</p></div><div class="col g12">${[
        ['Чат', '$3,38', 53],
        ['Картинки', '$1,42', 22],
        ['Лупы', '$1,12', 17],
        ['Видео', '$0,48', 7],
    ]
        .map(
            ([t, v, w]) =>
                `<div class="col g4"><div class="r sb"><span>${t}</span><span class="num">${v}</span></div>${meter(w)}</div>`,
        )
        .join(
            '',
        )}</div><div><h2 class="b">Последнее</h2><div class="list">${mrow('message-square', 'План подготовки', 'Claude Opus 5.6', '$0,07')}${mrow('image', 'Обложка каталога', '4 черновика', '$0,08', '', 'MPhoto')}${mrow('film', 'Ролик, сцена 1', '6 секунд', '$0,48', '', 'MPhoto')}${mrow('repeat', 'Ответы на отзывы', '2 черновика', '$0,03', '', 'MLoops')}</div></div></div>${btn('Попросить больше').replace('class="btn "', 'class="btn" style="margin:0 16px 34px"')}`,
);

const rec = phone(
    `<header class="ph-h">${back('MChat')}<h1 class="f1 b" style="font-size:17px">Диктовка</h1></header><div class="col f1" style="padding:16px 20px;justify-content:space-between"><div class="col g16"><p style="font-size:22px;line-height:1.4;font-weight:500">Напомни Павлу про счёт и спроси, можно ли привезти глину вместе с глазурью<span class="caret"></span></p><p class="m">Запись хранится, пока вы не отправите текст. Если связь пропадёт, ничего не потеряется.</p></div><div class="col g24" style="align-items:center;padding-bottom:40px"><svg role="img" aria-label="Громкость голоса" width="260" height="64" viewBox="0 0 260 64">${Array.from(
        { length: 32 },
        (_, i) => {
            const h = 8 + Math.abs(Math.sin(i * 0.7) * Math.cos(i * 0.19)) * 50;
            return `<rect x="${i * 8.2}" y="${(64 - h) / 2}" width="4.6" height="${h.toFixed(1)}" rx="2.3" fill="var(--brand)"></rect>`;
        },
    ).join(
        '',
    )}</svg><span class="num m">0:08</span><div class="r g24"><button class="btn" style="border-radius:26px;height:52px;width:112px">Отмена</button><button class="btn p" style="border-radius:26px;height:52px;width:150px">${ic('check')}В текст</button></div></div></div>`,
);

export const mobile = {
    id: 'mobile',
    name: '8. Мобильное приложение',
    screens: [
        { id: 'MHome', title: 'Чаты и папки', html: home, phone: 1 },
        { id: 'MChat', title: 'Чат', html: chatM, phone: 1 },
        { id: 'MRoom', title: 'Общий чат', html: roomM, phone: 1 },
        { id: 'MInbox', title: 'Решение в одно касание', html: inboxM, phone: 1 },
        { id: 'MLoops', title: 'Лупы', html: loopsM, phone: 1 },
        { id: 'MPhoto', title: 'Правка фото', html: photoM, phone: 1, dark: 1 },
        { id: 'MArt', title: 'Листовка', html: artM, phone: 1 },
        { id: 'MVoice', title: 'Диктовка', html: rec, phone: 1 },
        { id: 'MUsage', title: 'Мой расход', html: usageM, phone: 1 },
    ],
};
