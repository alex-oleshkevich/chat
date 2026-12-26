import * as L from './lib.mjs';
const { ic, ib, btn, go, tag, av, seg, desk, bar, comp, receipt, acts, model, meter } = L;

const srcPanel = `<aside class="col g24 panel" style="width:380px;padding:18px 20px">
<div class="col g12">
<div class="r sb"><span class="s m">Источник 2 из 2</span><span class="r" style="margin:-6px -8px -6px 0">${ib('chevron-left', 'Предыдущий источник')}${ib('chevron-right', 'Следующий источник')}${ib('x', 'Закрыть')}</span></div>
<div><h2 class="h2">Условия для участников</h2><p class="s m">yarmarka-vesna.example, сегодня в 10:42</p></div>
<div style="font-size:15px;line-height:1.65"><p class="m">Участники размещаются в крытом павильоне. Торговое оборудование можно арендовать.</p>
<p style="margin-top:10px"><span class="mk">Заявки принимаются до 14 марта включительно. Размер одного места 3 на 2 метра.</span></p>
<p class="m" style="margin-top:10px">Завоз товара накануне с 16:00 до 20:00. Въезд для машин со стороны двора.</p></div>
<p class="s m">Копия страницы сохранена, даже если сайт изменится.</p>
<div class="r g8">${btn('Открыть', 'sm', 'globe')}${btn('Перепроверить', 'sm', 'shield-check')}</div></div>
<button class="card r g12" style="padding:13px 16px;margin:0 -4px"><span class="m">${ic('table', 18)}</span><span class="col f1"><span class="b el">Остатки, декабрь.xlsx</span><span class="s m">лист 1, строки 4–31</span></span><span class="m">${ic('chevron-right', 15)}</span></button></aside>`;

export const table = `<table class="t card"><thead><tr><th scope="col" style="width:40%">Изделие</th><th scope="col" class="n" style="width:20%">Есть</th><th scope="col" class="n" style="width:20%">Берём</th><th scope="col" class="n" style="width:20%">Сделать</th></tr></thead><tbody>
<tr><th scope="row">Кружки «Туман»</th><td class="n">64</td><td class="n">40</td><td class="n m">0</td></tr>
<tr><th scope="row">Тарелки синие</th><td class="n">18</td><td class="n">30</td><td class="n b">12</td></tr>
<tr><th scope="row">Миски</th><td class="n">31</td><td class="n">35</td><td class="n b">4</td></tr>
<tr><th scope="row">Вазы «Север»</th><td class="n">22</td><td class="n">15</td><td class="n m">0</td></tr></tbody></table>`;

export const answer = (open) => `<div class="col g12" style="max-width:680px">
<div class="prose"><p>На ярмарку берём 120 изделий. Кружек и ваз хватает, а вот 12 синих тарелок и 4 миски нужно сделать.<button class="cite">1</button></p></div>${table}
<div class="prose"><p>Заявку надо подать до 14 марта, место 3 на 2 метра.<button class="cite on">2</button> На 16 изделий уйдёт один рабочий день, поэтому начинать обжиг можно не позже 12 марта.</p></div>
<div class="r sb top">${receipt({
    open,
    items: [
        ['sparkles', 'Claude Opus 5.6'],
        ['wallet', '$0,07'],
        ['book-open', '2 источника'],
        ['brain', '1 факт'],
    ],
    lines: [
        ['Прочитано 30 страниц, написано полстраницы', '$0,05'],
        ['Поиск в интернете, 2 запроса', '$0,02'],
        ['Из памяти: «16 изделий в день»', '<button class="pri">Исправить</button>'],
        ['Данные ушли в Anthropic, без обучения', '<button class="pri">Подробнее</button>'],
        ['Итого, платит мастерская', '$0,07', 't'],
    ],
})}${acts()}</div></div>`;

export const file = (i, t, d) =>
    `<span class="file"><span>${ic(i, 17)}</span><span class="col"><span class="b" style="font-size:13.5px;line-height:1.3">${t}</span><span class="m" style="font-size:12px;line-height:1.3">${d}</span></span></span>`;
const main = desk(
    'chat',
    `${bar('План подготовки', '', `${go('Share', 'Поделиться', 'sm', 'share-2')}${ib('ellipsis', 'Ещё')}`, 'Весенняя ярмарка')}
<div class="r f1" style="align-items:stretch;min-height:0"><section class="col f1" style="padding:0 28px 18px">
<div class="col g12 f1" style="overflow:hidden;padding:4px 2px 0;max-width:708px;width:100%;margin:0 auto">
<div class="col g8" style="align-items:flex-end">${file('table', 'Остатки, декабрь.xlsx', '28 строк')}<div class="me">Посмотри условия весенней ярмарки и наши остатки. Что берём и что нужно успеть сделать?</div></div>${answer(true)}</div>
<div style="max-width:720px;width:100%;margin:0 auto">${comp('Спросите или поставьте задачу', '≈ $0,06')}</div></section>${srcPanel}</div>`,
);

const start = (i, t, h) => `<a class="pill l" href="${h}.dc.html"><span class="m">${ic(i, 16)}</span>${t}</a>`;
const again = (art, t, d, h) =>
    `<a class="col g8 f1" href="${h}.dc.html"><span style="display:block;height:132px;border-radius:14px;overflow:hidden;box-shadow:var(--ring);background:var(--muted)">${art}</span><span class="col"><span class="b el">${t}</span><span class="s m el">${d}</span></span></a>`;
const newChat = desk(
    '',
    `<header class="bar"><button class="pill" style="margin-left:-10px">${ic('folder', 15)}Без папки${ic('chevron-down', 13)}</button></header>
<div class="col f1" style="padding:0 40px 24px;align-items:center"><div class="col" style="width:760px;margin:auto 0;gap:28px">
<h1 style="font-size:34px;font-weight:600;letter-spacing:-.035em;line-height:1.15;text-align:center">Чем займёмся, Ира?</h1>${comp('Спросите или поставьте задачу', '≈ $0,01, мой ключ', { model: 'Claude Sonnet 5.6' }).replace('min-height:24px', '').replace('class="ph"', 'class="ph" style="min-height:52px;font-size:16.5px"')}
<div class="r g8 wrap" style="justify-content:center;margin:0 auto">${start('image', 'Картинка', 'Studio')}${start('crop', 'Поправить фото', 'Crop')}${start('scan-text', 'Разобрать файлы', 'FileRead')}${start('file-text', 'PDF или Word', 'DocPdf')}${start('file-spreadsheet', 'Таблица Excel', 'SheetGen')}${start('palette', 'Макет', 'Design')}${start('repeat', 'По расписанию', 'LoopNew')}${start('split', 'Сравнить модели', 'Compare')}${start('square-slash', 'Мои умения', 'Skills')}</div>
<div class="col g12" style="margin-top:28px"><h2 class="s m">Продолжить</h2><div class="r g16 top">${again(L.img('plates', 'Тарелки', 'width:100%;height:132px;border-radius:0'), 'Обложка каталога', '4 варианта готовы', 'Studio')}${again(`<span class="flyer" style="display:block;height:132px;background:#22245c;color:#fbf6ea;padding:16px;font-weight:600;font-size:19px;line-height:1.1;letter-spacing:-.02em">Весенняя<br>ярмарка<br><span style="display:inline-block;background:#f6c945;color:#1d1d28;font-size:11px;padding:5px 8px;margin-top:14px;letter-spacing:0">21 марта</span></span>`, 'Листовка ярмарки', 'Лена оставила правку', 'Design')}${again(
        `<span class="col g6" style="padding:16px;font-size:12.5px"><span class="b" style="font-size:13.5px">План подготовки</span>${[
            ['Тарелки синие', 12],
            ['Миски', 4],
        ]
            .map(([a, n]) => `<span class="r sb"><span class="m">${a}</span><span class="num">ещё ${n}</span></span>`)
            .join(
                '',
            )}<span class="r sb" style="border-top:1px solid var(--border);padding-top:6px"><span class="m">Заявка</span><span>до 14 марта</span></span></span>`,
        'План подготовки',
        'сегодня в 10:44',
        'Main',
    )}</div></div></div></div>`,
);

const cell = (t, body) =>
    `<section class="card col g12" style="padding:16px 18px"><h2 class="b" style="font-size:15px">${t}</h2>${body}</section>`;
const states =
    L.bare(`<div class="col g24" style="padding:28px 40px;width:100%"><div><h1 class="h1">Состояния ответа</h1><p class="m">Ввод и уже полученный текст не теряются ни в одном из них</p></div>
<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;grid-auto-rows:minmax(0,1fr)" class="f1">
${cell('Пишет', `<div class="prose"><p>Сначала сверю остатки с прошлой ярмаркой. Кружки ушли быстрее всего, поэтому<span class="caret"></span></p></div><div class="r g8 s m">${ic('globe', 15)}Читаю yarmarka-vesna.example</div><div class="r sb" style="margin-top:auto"><span class="s m num">пока $0,02</span>${btn('Стоп', 'sm', 'circle-stop')}</div>`)}
${cell('Пропала связь', `<div class="r g8">${tag('Нет сети', '', 'wifi-off')}</div><div class="prose"><p>Ответ продолжает писаться на сервере. Когда связь вернётся, он появится целиком.</p></div><p class="s m" style="margin-top:auto">Ваше сообщение сохранено на этом устройстве и отправится само.</p>`)}
${cell('Модель недоступна', `<div class="prose"><p>Claude Opus 5.6 не отвечает уже 40 секунд. Модель закреплена, поэтому сами мы её не меняем.</p></div><div class="col g8" style="margin-top:auto">${btn('Ответить через GPT-6.3 Astra, примерно $0,11', 'p')}${btn('Подождать и повторить')}</div>`)}
${cell('Лимит почти исчерпан', `<div class="r sb"><span>Осталось <b>$0,04</b> из $20</span><span class="s m">сброс 1 января</span></div>${meter(96, 3.8)}<p>Этот ответ стоит примерно $0,06.</p><div class="col g8" style="margin-top:auto">${btn('Ответить через Claude Sonnet 5.6, $0,02', 'p')}${btn('Попросить Марка поднять лимит')}</div>`)}
${cell('Модель отказалась', `<div class="prose"><p>Отказала сама модель, а не наш фильтр. Она посчитала вопрос медицинским советом.</p></div><p class="s m">Списано $0,01 за чтение вопроса.</p><div class="r g8" style="margin-top:auto">${btn('Уточнить вопрос')}${btn('Спросить другую модель')}</div>`)}
${cell('Длинный чат сжат', `<p>Сообщения 1–84 модель теперь видит как краткий пересказ. Сами сообщения на месте.</p><div class="doc" style="background:var(--muted);border-radius:8px;padding:10px 12px;font-size:14px">Ярмарка 21 марта, место 3 на 2 м. Берём 120 изделий, синие тарелки в приоритете. Скидки не делаем.</div><div class="r g8" style="margin-top:auto">${btn('Исправить пересказ', 'sm', 'pencil')}${btn('Показать сообщения', 'sm')}</div>`)}
${cell('Чат открывается', `<div class="col g12"><div class="sk" style="width:85%"></div><div class="sk" style="width:70%"></div><div class="sk" style="width:78%"></div></div><p class="s m" style="margin-top:auto">Видно только дольше 200 мс. Обычно чат открывается сразу из памяти устройства, писать можно уже сейчас.</p>`)}
${cell('Файл не прочитан', `<div class="r g8">${ic('file-text')}<span class="f1 el">Прайс поставщика.pdf</span>${tag('Нет текста', 'bad', 'circle-alert')}</div><p>В файле только снимки страниц. Можно распознать текст, 14 страниц примерно за $0,03.</p><div class="r g8" style="margin-top:auto">${btn('Распознать', 'p')}${btn('Убрать файл')}</div>`)}
${cell('Нет доступа', `<div class="prose"><p>Эту папку видят только участники. Попросите владельца, Марка, открыть её для вас.</p></div><div class="r g8" style="margin-top:auto">${btn('Попросить доступ', 'p')}${btn('К своим чатам')}</div>`)}
</div></div>`);

const hit = (i, t, p, w, on) =>
    `<button class="r g12 top" style="padding:11px 14px;border-radius:9px;width:100%;${on ? 'background:var(--accent)' : ''}"><span class="m" style="padding-top:2px">${ic(i)}</span><span class="col f1"><span class="r sb g12"><span class="b el">${t}</span><span class="s m num">${w}</span></span><span class="m el">${p}</span></span></button>`;
const search = desk(
    'chat',
    `${bar('План подготовки', '', model(), 'Весенняя ярмарка')}<div style="padding:28px 40px;opacity:.6">${answer(false)}</div>`,
).replace(
    '</main></div>',
    `</main><div class="ov"></div><div class="pop col" style="left:360px;top:96px;width:720px;padding:8px" role="dialog" aria-label="Поиск"><div class="r g12" style="padding:10px 14px 14px;border-bottom:1px solid var(--border)">${ic('search', 19)}<span style="font-size:17px" class="f1">глазурь<span class="caret"></span></span><span class="kbd">Esc</span></div>
<div class="r g8 wrap" style="padding:12px 14px 8px"><span class="seg"><button class="on">По словам</button><a href="Meaning.dc.html">По смыслу</a></span>${tag('Все папки')}${tag('Любая дата')}${tag('Любая модель')}<span class="s m" style="margin-left:auto">23 сообщения в 7 чатах</span></div>
<div class="col">${hit('message-square', 'Созвон с поставщиком', '…белая <span class="mk">глазурь</span> подорожает с апреля, взять запас на два месяца…', '18 дек', 1)}${hit('layers', 'Калькулятор глазури', 'Артефакт, версия 6. Считает расход <span class="mk">глазури</span> на партию', '15 дек')}${hit('message-square', 'Почему трескается дно', '…если <span class="mk">глазурь</span> легла толще, чем обычно, снизьте скорость нагрева…', '2 дек')}${hit('image', 'Обложка каталога', 'Картинка, «синяя <span class="mk">глазурь</span> крупным планом»', '28 ноя')}</div>
<div class="lbl" style="margin-top:8px;padding:0 14px">Действия</div>${hit('repeat', 'Создать лупу «глазурь»', 'Повторять запрос по расписанию', '')}${hit('plus', 'Новый чат со словом «глазурь»', 'Начать с этого вопроса', '')}
<div class="r g16 s m" style="padding:12px 14px 6px;border-top:1px solid var(--border);margin-top:8px"><span class="r g6"><span class="kbd">↑↓</span>выбрать</span><span class="r g6"><span class="kbd">Enter</span>открыть на нужном месте</span><span class="r g6"><span class="kbd">Ctrl Enter</span>рядом с текущим чатом</span></div></div></div>`,
);

const row = (i, t, d, who, w, extra = '') =>
    `<a class="r g12" style="padding:12px 0" href="Main.dc.html"><span class="m">${ic(i)}</span><span class="col f1"><span class="r g8"><span class="b el">${t}</span>${extra}</span><span class="m el s">${d}</span></span>${who}<span class="s m num" style="width:64px;text-align:right">${w}</span></a>`;
const folder = desk(
    'folder',
    `${bar('Весенняя ярмарка', tag('Видят все в мастерской', '', 'users'), `${btn('Пригласить', 'sm', 'user-plus')}${go('NewChat', 'Новый чат здесь', 'sm p', 'plus')}`)}
<div class="r f1 top" style="padding:12px 24px;gap:40px;min-height:0"><section class="col f1 g12">${seg(['Всё, 11', 'Чаты, 6', 'Файлы, 3', 'Артефакты, 1', 'Лупы, 1'])}
<div class="list">${row('pin', 'План подготовки', 'Заявку надо подать до 14 марта, место 3 на 2 метра', av('И', 'i x'), '10:44')}${row('users', 'Подарочные наборы', 'Ира: @Claude, посмотри в моей почте…', av('И', 'i x') + av('М', 'x') + av('Л', 'l x'), '09:20', tag('2 новых', 'a'))}${row('message-square', 'Обжиг к ярмарке', 'Свободны вторник 9, четверг 11 и пятница 12 марта', av('И', 'i x'), '10:52')}${row('message-square', 'Заявка на ярмарку', 'Место в ряду, стеллаж и свет, 570 zł', av('И', 'i x'), '10:58')}${row('message-square', 'Тексты на ценники', 'Коротко: материал, объём, можно ли в посудомойку', av('Л', 'l x'), 'вчера')}${row('layers', 'Листовка ярмарки', 'Дизайн, версия 4', av('Л', 'l x'), 'вчера')}${row('repeat', 'Следить за страницей ярмарки', 'Без изменений 6 дней', av('М', 'x'), '08:00')}${row('table', 'Остатки, декабрь.xlsx', '28 строк, обновлён Марком', av('М', 'x'), '20 дек')}${row('image', 'Фото стола 2025', '12 снимков', av('Л', 'l x'), '19 дек')}${row('message-square', 'Что взять из упаковки', 'Коробок на 120 изделий хватит впритык', av('М', 'x'), '18 дек')}${row('file-text', 'Договор аренды.pdf', '4 страницы', av('И', 'i x'), '17 дек')}</div></section>
<aside class="col g24" style="width:300px;flex:none"><div class="col g8"><div class="r sb"><h2 class="b">Правила папки</h2>${ib('pencil', 'Изменить правила')}</div><p class="m">Пиши просто и коротко. Цены в злотых. Не предлагай скидки. Срок всегда называй датой.</p><div class="r sb g12" style="padding-top:4px"><span>Если ответа нет в файлах, так и говорить</span>${L.sw(1, 'Говорить, если ответа нет в файлах')}</div></div>
<div class="col g8"><div class="r sb"><h2 class="b">Память папки</h2><span class="s m">3 факта</span></div><ul class="col g8 m"><li>Мастерская делает 16 изделий в день</li><li>Печь занята по средам</li><li>На ярмарку едут Ира и Лена</li></ul><p class="s m">Используется только здесь и не попадает в другие папки.</p><button class="pri" style="font-weight:500">Добавить факт</button></div>
<div class="col g8"><h2 class="b">Модель по умолчанию</h2><p>Claude Opus 5.6</p></div><div class="col g8"><div class="r sb"><h2 class="b">Расход за месяц</h2><span class="num">$3,18</span></div>${meter(32)}<p class="s m">Лимит папки $10</p></div></aside></div>`,
);

const variant = (m, price, time, text, best) =>
    `<article class="col g12 f1" style="padding:20px 24px"><div class="r sb"><span class="b">${m}</span><span class="s m num">${price}, ${time}</span></div><div class="doc" style="font-size:17px;line-height:1.6">${text}</div><div class="r g8" style="margin-top:auto">${btn('Выбрать этот ответ', best ? 'p' : '')}${btn('Скопировать', '', 'copy')}</div></article>`;
const branch = (t, d, on, pad) =>
    `<button class="col" style="padding:8px 10px;border-radius:8px;margin-left:${pad}px;${on ? 'background:var(--accent)' : ''}"><span class="${on ? 'b' : ''} el">${t}</span><span class="s m el">${d}</span></button>`;
const compare = desk(
    'compare',
    `${bar('Текст для открытки', '', `${btn('Ветки', 'sm', 'git-branch')}${ib('ellipsis', 'Ещё')}`)}
<div class="r f1" style="align-items:stretch;min-height:0"><section class="col f1 g16" style="padding:12px 28px 18px 24px"><div class="me">Напиши текст для открытки, которую кладём в коробку с кружкой. До 40 слов.</div>
<div class="card r" style="align-items:stretch;">${variant('Claude Opus 5.6', '$0,02', '4 с', 'Эту кружку сделали руками: сначала на круге, потом в печи при 1240 градусах. Маленькие точки на глазури не брак, а след огня. Мойте её как обычную посуду и пейте из неё каждый день.', 1)}<div style="width:1px;background:var(--border)"></div>${variant('GPT-6.3 Astra', '$0,03', '6 с', 'Спасибо, что выбрали нашу кружку! Она прошла через два обжига и три пары рук. Второй такой нет: рисунок глазури каждый раз ложится по-своему. Пусть в ней всегда будет что-нибудь тёплое.')}</div>
<p class="m s">Модель увидит дальше только выбранный ответ. Второй останется в ветке.</p><div style="margin-top:auto">${comp('Уточните оба ответа сразу или выберите один', '≈ $0,05 за два', { web: false, plug: 'Подключения', model: false })}</div></section>
<aside class="col g4 panel" style="width:300px;padding:18px 12px"><div class="r sb" style="padding:0 8px 8px"><h2 class="b">Ветки чата</h2><span class="s m">4</span></div>${branch('Открытка, 40 слов', 'сейчас открыта', 1, 0)}${branch('Вариант на польском', 'от сообщения 3', 0, 18)}${branch('С просьбой об отзыве', 'от сообщения 3', 0, 18)}${branch('Первая попытка', 'до правки вопроса', 0, 0)}<p class="s m" style="padding:12px 10px">Правка сообщения создаёт ветку. Старый вариант не пропадает.</p></aside></div>`,
);

export const chat = {
    id: 'chat',
    name: '1. Чат',
    screens: [
        { id: 'Main', title: 'Чат с источником и чеком', html: main },
        { id: 'NewChat', title: 'Новый чат', html: newChat },
        { id: 'States', title: 'Состояния ответа', html: states },
        { id: 'Search', title: 'Поиск и команды', html: search },
        { id: 'Folder', title: 'Папка', html: folder },
        { id: 'Compare', title: 'Сравнение моделей и ветки', html: compare },
    ],
};
