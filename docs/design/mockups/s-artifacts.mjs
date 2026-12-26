import * as L from './lib.mjs';
import { mug } from './s-media.mjs';
const { ic, ib, btn, go, tag, av, seg, desk, bar, comp, receipt, img, fld } = L;

const vrow = (v, t, who, p, on) =>
    `<button class="r g12" style="padding:9px 10px;border-radius:8px;width:100%;${on ? 'background:var(--accent)' : ''}"><span class="b num" style="width:26px">v${v}</span><span class="f1 el">${t}</span><span class="s m">${who}</span><span class="s m num" style="width:44px;text-align:right">${p}</span></button>`;
const inp = (l, v, u) =>
    `<div class="col g6"><span class="s m">${l}</span><div class="fld" style="height:44px;font-size:16px"><span class="f1">${v}</span><span class="m">${u}</span></div></div>`;
const artifact = desk(
    'artifact',
    `${bar('Калькулятор глазури', tag('Видна только вам', '', 'lock'), `${seg(['Просмотр', 'Код'])}${btn('Версия 6', 'sm', 'history')}${btn('Скачать', 'sm', 'download')}${go('Share', 'Поделиться', 'sm p', 'share-2')}`)}
<div class="r f1" style="align-items:stretch;min-height:0"><section class="col g16" style="width:408px;flex:none;padding:12px 20px 16px 24px"><div class="me">Сделай калькулятор: сколько глазури нужно на партию и сколько это стоит</div><div class="prose" style="font-size:15px"><p>Готово. Вводите количество изделий, расход и цену, итог считается сразу. Данные остаются в браузере.</p></div>
<div class="me">Добавь запас на брак</div><div class="prose" style="font-size:15px"><p>Поле «Запас» добавлено, по умолчанию 10%.</p></div>${receipt(
        {
            items: [
                ['sparkles', 'Claude Opus 5.6'],
                ['wallet', '$0,09'],
            ],
        },
    )}
<div class="card col" style="padding:8px;margin-top:auto"><div class="r sb" style="padding:4px 10px 6px"><h2 class="b">Версии</h2><button class="pri s">Сравнить</button></div>${vrow(6, 'Запас на брак', 'Claude', '$0,09', 1)}${vrow(5, 'Заголовок', 'Ира', '$0')}${vrow(4, 'Цена за килограмм', 'Claude', '$0,07')}</div>${comp('Что изменить?', '≈ $0,08', { min: 1 })}</section>
<section class="f1 r top" style="background:var(--muted);border-radius:16px;margin:0 12px 12px 0;justify-content:center;padding:44px 36px"><div class="card col g24" style="width:620px;padding:32px 36px;border-radius:16px"><div><h2 class="h1">Сколько глазури на партию</h2><p class="m">Цена обновлена 18 декабря</p></div><div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px">${inp('Изделий в партии', '120', 'шт.')}${inp('Расход на одно', '85', 'г')}${inp('Цена глазури', '36', 'zł за кг')}${inp('Запас на брак', '10', '%')}</div>
<div style="background:var(--accent);border-radius:12px;padding:22px 24px" class="r sb"><div><p class="m">Понадобится</p><p style="font-size:34px;font-weight:600;letter-spacing:-.02em" class="num">11,2 кг</p></div><div style="text-align:right"><p class="m">Стоимость</p><p style="font-size:34px;font-weight:600;letter-spacing:-.02em" class="num">404 zł</p></div></div><p class="m">120 × 85 г = 10,2 кг, с запасом 10% получается 11,22 кг.</p></div></section></div>`,
);

export const flyer = (k, w, h, extra = '') => {
    const s = w / 420;
    const f = (n) => (n * s).toFixed(1) + 'px';
    if (k === 'a')
        return `<div class="flyer" style="position:relative;width:${w}px;height:${h}px;overflow:hidden;background:#22245c;color:#fbf6ea">${img('plates', 'Тарелки мастерской', `position:absolute;inset:auto 0 0 0;width:${w}px;height:${(h * 0.6).toFixed(0)}px;border-radius:0`)}<div style="position:absolute;left:${f(30)};top:${f(30)};right:${f(24)}"><div style="font-size:${f(47)};line-height:1.06;font-weight:600;letter-spacing:-.045em">Весенняя<br>ярмарка</div><div style="font-family:Geist;font-size:${f(18)};margin-top:${f(16)}">Посуда, которую сделали мы сами</div></div><div style="position:absolute;right:${f(24)};bottom:${f(24)};background:#f6c945;color:#1d1d28;padding:${f(12)} ${f(18)};font-weight:600;letter-spacing:-.03em;font-size:${f(22)}">21 марта</div>${extra}</div>`;
    if (k === 'b')
        return `<div class="flyer" style="position:relative;width:${w}px;height:${h}px;overflow:hidden;background:#f3c64a;color:#1d1d28"><div style="position:absolute;left:0;right:0;bottom:0;height:62%">${mug({ body: '#d8402f', hi: '#f7d9a0', bg: '#f3c64a', table: '#1d1d28', st: 'border-radius:0' })}</div><div style="position:absolute;left:${f(28)};top:${f(26)};font-size:${f(20)};font-weight:600;line-height:1.05">21 марта</div><div style="position:absolute;left:${f(28)};top:${f(66)};font-size:${f(38)};line-height:1.06;font-weight:600;letter-spacing:-.045em">Кружки<br>выходят<br>в люди</div></div>`;
    return `<div class="flyer" style="position:relative;width:${w}px;height:${h}px;overflow:hidden;background:#ffd8c9;color:#6a1f0c"><div class="doc" style="position:absolute;left:${f(28)};top:${f(24)};right:${f(28)};font-family:Geist;font-size:${f(21)};line-height:1.35">Мастерская «Глина» приглашает на весеннюю ярмарку</div><div style="position:absolute;left:${f(20)};bottom:${f(104)};font-size:${f(212)};line-height:.8;font-weight:700;letter-spacing:-.07em">21</div><div style="position:absolute;left:${f(28)};bottom:${f(34)};font-size:${f(25)};font-weight:600;letter-spacing:-.03em">марта, воскресенье</div></div>`;
};
const layer = (i, t, on, pad = 0, lock = '') =>
    `<button class="r g8" style="height:32px;padding:0 10px 0 ${10 + pad}px;border-radius:7px;width:100%;${on ? 'background:var(--accent);color:var(--foreground);font-weight:500' : ''}">${ic(i, 15)}<span class="f1 el">${t}</span>${lock ? ic('lock', 13) : ''}</button>`;
const sel = `<span style="position:absolute;left:23px;top:23px;width:326px;height:114px;border:1.5px solid #7f9dff;border-radius:3px"></span>`;
const pin = (n, x, y, done) =>
    `<button aria-label="Комментарий ${n}${done ? ', решён' : ''}" style="position:absolute;left:${x}px;top:${y}px;width:28px;height:28px;border-radius:14px 14px 14px 3px;${done ? 'background:#ececf0;color:#55555f' : 'background:var(--brand);color:var(--brand-foreground)'};box-shadow:0 0 0 2px #ffffff;font-weight:600;text-align:center">${n}</button>`;
const swatch = (c, on) =>
    `<button aria-label="Цвет ${c}" style="width:30px;height:30px;border-radius:8px;background:${c};box-shadow:0 0 0 1px color-mix(in srgb,var(--foreground) 22%,transparent);${on ? 'outline:2px solid var(--brand);outline-offset:2px' : ''}"></button>`;
const design = desk(
    'design',
    `${bar('Листовка ярмарки', tag('Версия 4'), `<span class="r">${av('Л', 'l')}${av('И', 'i')}</span>${go('Variants', 'Варианты', 'sm', 'layers')}${btn('Экспорт', 'sm', 'download')}${go('Share', 'Поделиться', 'sm p', 'share-2')}`, 'Весенняя ярмарка')}
<div class="r f1" style="align-items:stretch;min-height:0"><section class="col g4" style="width:224px;flex:none;padding:6px 14px"><div class="lbl"><span>Слои</span>${ic('plus', 14)}</div>${layer('smartphone', 'Листовка, A5')}${layer('type', 'Заголовок', 1, 16)}${layer('type', 'Подзаголовок', 0, 16)}${layer('image', 'Фото тарелок', 0, 16)}${layer('square', 'Плашка с датой', 0, 16)}${layer('store', 'Логотип', 0, 16, 1)}<p class="s m" style="padding:6px 10px">Логотип вставлен как есть. Модель его не перерисует.</p><div class="lbl" style="margin-top:12px"><span>Ещё размеры</span></div>${layer('square', 'Пост, 4:5')}${layer('smartphone', 'Сторис, 9:16')}${layer('monitor', 'Обложка, 16:9')}</section>
<section class="f1 col dotted" style="border-radius:16px;margin:0 0 12px;align-items:center;justify-content:center;position:relative">${`<div style="position:relative;box-shadow:var(--shadow)">${flyer('a', 420, 594, sel)}<div style="position:absolute;left:30px;top:552px;font-family:Unbounded;font-weight:600;color:#fbf6ea;font-size:13px;display:flex;gap:7px;align-items:center"><span style="width:20px;height:20px;border-radius:50%;background:#fbf6ea"></span>глина</div>${pin(1, 372, 92, 1)}${pin(2, 372, 420)}</div>`}
<div class="pop col g8" style="left:calc(50% - 60px);top:300px;width:244px;padding:12px 14px"><div class="r g8">${av('Л', 'l x')}<span class="b">Лена</span><span class="s m">09:20</span></div><p><span class="pri b">@Claude</span> заголовок крупнее, но в две строки</p><div class="r g8" style="border-top:1px solid var(--border);padding-top:8px">${av('ai', 'ai x')}<span class="s">Готово в версии 4, $0,01</span></div></div>
<div class="pop r g4" style="bottom:20px;left:50%;transform:translateX(-50%);padding:5px">${ib('mouse-pointer-2', 'Выбрать', 'on')}${ib('hand', 'Двигать')}${ib('type', 'Текст')}${ib('image', 'Картинка')}${ib('message-circle', 'Комментарий')}<span style="width:1px;height:20px;background:var(--border)"></span>${ib('undo-2', 'Отменить')}${ib('redo-2', 'Вернуть')}<span class="s num m" style="padding:0 8px">92%</span></div></section>
<aside class="col g24" style="width:292px;flex:none;padding:8px 24px 20px"><div class="r sb"><h2 class="h2">Заголовок</h2>${tag('Бесплатно', 'ok', 'check')}</div><div class="col g8"><h3 class="b">Текст</h3><div class="card" style="padding:10px 12px;border-radius:8px">Весенняя<br>ярмарка</div></div>
<div class="col g8"><h3 class="b">Размер</h3><div class="r g12"><div style="position:relative;height:20px" class="f1"><div style="position:absolute;top:9px;left:0;right:0;height:2px;background:var(--border)"></div><span style="position:absolute;left:62%;top:2px;width:16px;height:16px;border-radius:50%;background:var(--brand)"></span></div><span class="num">47</span></div></div>
<div class="col g8"><h3 class="b">Цвет мастерской</h3><div class="r g8">${swatch('#fbf6ea', 1)}${swatch('#22245c')}${swatch('#f6c945')}${swatch('#d8402f')}${swatch('#a9b8ee')}</div></div><div class="col g8"><h3 class="b">Шрифт мастерской</h3><button class="fld"><span class="f1">Unbounded, полужирный</span>${ic('chevron-down', 15)}</button></div>
<div class="col g8" style="margin-top:auto"><h3 class="b">Попросить Claude</h3><div class="comp" style="padding:10px 10px 8px 12px;gap:8px"><span class="ph" style="font-size:14px;min-height:20px">Изменить только заголовок…</span><div class="r sb" style="margin:0"><span class="s m num">≈ $0,01</span><button class="send" aria-label="Отправить" style="width:28px;height:28px">${ic('arrow-up', 16)}</button></div></div><p class="s m">Остальные слои останутся как есть.</p></div></aside></div>`,
);

const varc = (k, m, p, note, on) =>
    `<article class="col g12" style="align-items:flex-start"><div style="box-shadow:var(--shadow);${on ? 'outline:3px solid var(--brand);outline-offset:4px' : ''}">${flyer(k, 330, 467)}</div><div class="r sb" style="width:330px"><span class="b">${m}</span><span class="s m num">${p}</span></div><p class="s m" style="width:330px">${note}</p><div class="r g8">${btn(on ? 'Выбран' : 'Выбрать', on ? 'p sm' : 'sm', on ? 'check' : '')}${btn('Взять отсюда элемент', 'sm')}</div></article>`;
const variants = desk(
    'design',
    `${bar('Листовка ярмарки', tag('Одна задача, три модели', 'a'), go('Design', 'Вернуться к правке', 'sm', 'pencil'), 'Весенняя ярмарка')}<div class="col f1 g24" style="padding:12px 28px 18px;margin:0 12px 12px;border-radius:16px;background:var(--muted)"><div class="r sb"><p style="font-size:15.5px;max-width:70ch">Листовка A5 на весеннюю ярмарку 21 марта. Наши цвета и логотип.</p><span class="s m num">всего $0,31</span></div><div class="r g32 top">${varc('a', 'Claude Opus 5.6', '$0,09', 'Фото из библиотеки, крупная дата', 1)}${varc('b', 'GPT-6.3 Astra', '$0,14', 'Рисованная кружка, шутливый заголовок')}${varc('c', 'Gemini 4 Neon', '$0,08', 'Только шрифт, лучше всего видно издалека')}</div><div class="col g8" style="margin-top:auto">${comp('Уточнить все три сразу, например «дату ещё крупнее»', '≈ $0,10 за три', { web: false, plug: 'Фирменный набор', model: false })}<p class="s m">Невыбранные варианты остаются в истории версий.</p></div></div>`,
);

const brand = desk(
    'design',
    `${bar('Фирменный набор', tag('Для всех в мастерской', '', 'users'), btn('Проверить на примере', 'sm', 'sparkles'))}<div class="r f1 top" style="padding:14px 24px;gap:56px"><section class="col g32 f1"><div class="col g12"><div class="r g8"><h2 class="h2">Логотип</h2>${tag('Не перерисовывать', '', 'lock')}</div><div class="r g16"><div class="r" style="width:260px;height:130px;background:#22245c;color:#fbf6ea;border-radius:12px;justify-content:center;gap:12px;font-family:Unbounded;letter-spacing:-.04em;font-size:27px;font-weight:600"><span style="width:38px;height:38px;border-radius:50%;background:#fbf6ea"></span>глина</div><div class="r" style="width:260px;height:130px;background:#fbf6ea;color:#22245c;border-radius:12px;justify-content:center;gap:12px;font-family:Unbounded;letter-spacing:-.04em;font-size:27px;font-weight:600;border:1px solid var(--border)"><span style="width:38px;height:38px;border-radius:50%;background:#22245c"></span>глина</div><button class="col g6" style="width:130px;height:130px;background:var(--accent);border-radius:12px;align-items:center;justify-content:center">${ic('upload', 20)}<span class="s">Загрузить</span></button></div></div>
<div class="col g12"><h2 class="h2">Цвета</h2><div class="r" style="height:104px;border-radius:12px;overflow:hidden;align-items:stretch;border:1px solid var(--border)">${[
        ['#22245c', 'Печь', 5, '#fbf6ea'],
        ['#fbf6ea', 'Бисквит', 3, '#22245c'],
        ['#a9b8ee', 'Туман', 2, '#1c2450'],
        ['#f6c945', 'Огонь', 1.4, '#2b2000'],
        ['#cf3a2a', 'Сурик', 1.4, '#ffffff'],
    ]
        .map(
            ([c, n, f, t]) =>
                `<div style="flex:${f};background:${c};color:${t};padding:12px 14px;display:flex;flex-direction:column;justify-content:flex-end"><span class="b">${n}</span><span class="s">${c}</span></div>`,
        )
        .join('')}</div><p class="s m">Ширина полосы показывает, сколько цвета брать в макете.</p></div>
<div class="col g12"><h2 class="h2">Удачные примеры</h2><div class="r g16 top"><div>${flyer('a', 130, 184)}</div><div>${flyer('b', 130, 184)}</div>${img('cups', 'Чашки на полке', 'width:250px;height:184px;border-radius:0')}<button class="col g6" style="width:130px;height:184px;background:var(--accent);border-radius:12px;align-items:center;justify-content:center">${ic('plus', 20)}<span class="s">Добавить</span></button></div></div></section>
<aside class="col g32" style="width:340px;flex:none"><div class="col g12"><h2 class="h2">Шрифты</h2><div><p style="font-family:Unbounded;font-size:29px;font-weight:600;letter-spacing:-.045em;line-height:1.1">Unbounded</p><p class="s m">Заголовки и кнопки</p></div><div><p class="doc" style="font-size:26px;line-height:1.2">Geist</p><p class="s m">Длинные тексты</p></div></div><div class="col g12"><h2 class="h2">Как мы пишем</h2><ul class="col g8"><li>Просто, как говорим с покупателем за прилавком</li><li>Называем материал и температуру обжига</li><li>Не пишем «уникальный» и «премиальный»</li></ul></div><div class="col g8"><h2 class="b">До и после</h2><p class="m doc" style="text-decoration:line-through">Премиальная посуда ручной работы для ценителей уюта</p><p class="doc">Кружка на 300 мл. Обожгли при 1240 градусах, можно в посудомойку.</p></div></aside></div>`,
);

export const artifacts = {
    id: 'artifacts',
    name: '3. Артефакты и Design',
    screens: [
        { id: 'Artifact', title: 'Артефакт рядом с чатом', html: artifact },
        { id: 'Design', title: 'Design: холст и правки', html: design },
        { id: 'Variants', title: 'Design: три модели рядом', html: variants },
        { id: 'Brand', title: 'Фирменный набор', html: brand },
    ],
};
