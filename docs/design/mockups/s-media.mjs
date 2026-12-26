import * as L from './lib.mjs';
const { ic, ib, btn, go, tag, av, seg, desk, bar, comp, receipt, meter, img, fld, model } = L;

export const mug = (o = {}) => {
    const {
        body = '#2f6f9c',
        hi = '#5b98c0',
        ink = 'none',
        bg = '#e9d9b8',
        table = '#c98d5a',
        sw = 0,
        w = '100%',
        h = '100%',
        st = '',
    } = o;
    return `<svg role="img" aria-label="Рисунок кружки" viewBox="0 0 200 150" preserveAspectRatio="xMidYMid slice" width="${w}" height="${h}" style="border-radius:10px;${st}"><rect width="200" height="150" fill="${bg}"></rect><rect y="112" width="200" height="38" fill="${table}"></rect><path d="M124 60h16c14 0 14 34 0 34h-14" fill="none" stroke="${sw ? ink : body}" stroke-width="${sw || 8}"></path><path d="M70 46h58l-5 62c0 6-4 9-9 9H84c-5 0-9-3-9-9z" fill="${body}" stroke="${ink}" stroke-width="${sw}"></path><path d="M78 52l4 54" stroke="${hi}" stroke-width="${sw || 7}" stroke-linecap="round"></path><path d="M88 34c-5-8 5-10 0-18M104 34c-5-8 5-10 0-18" fill="none" stroke="${sw ? ink : hi}" stroke-width="${sw || 3}" stroke-linecap="round"></path></svg>`;
};

const styleBtn = (art, t, on) =>
    `<button class="col g6" style="width:100%"><span style="display:block;height:68px;border-radius:9px;overflow:hidden;${on ? 'outline:2px solid var(--brand);outline-offset:2px' : ''}">${art}</span><span class="${on ? 'b pri' : ''} s">${t}</span></button>`;
const small = 'width:100%;height:68px';
const thumb = (n, alt, i) =>
    `<button class="f1" aria-label="Открыть вариант ${i}" style="min-height:0;position:relative">${img(n, alt, 'width:100%;height:100%;border-radius:14px')}</button>`;
const studio = desk(
    'studio',
    `${bar('Обложка каталога', '', `${go('Library', 'В библиотеку', 'sm', 'library')}${go('Crop', 'Править', 'sm p', 'pencil')}`)}
<div class="r f1" style="align-items:stretch;min-height:0"><section class="col g24" style="width:352px;flex:none;padding:8px 12px 20px 24px">
<div class="comp" style="gap:10px;padding:14px 12px 12px 16px;border-radius:18px"><p style="font-size:15px;line-height:1.5">Наша посуда на простом фоне, мягкий дневной свет, сверху место для заголовка</p><div class="r g6" style="margin:0">${img('cups', 'Образец: чашки мастерской', 'width:44px;height:44px;border-radius:10px')}${img('plates', 'Образец: тарелки мастерской', 'width:44px;height:44px;border-radius:10px')}<button class="ib" aria-label="Добавить образец" style="width:44px;height:44px;background:var(--accent)">${ic('plus')}</button><span class="s m f1" style="line-height:1.3;padding-left:4px">Цвет и форма отсюда</span></div></div>
<div class="col g8"><h2 class="b">Стиль</h2><div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px 10px">${styleBtn(img('mug', 'Фото кружки', small), 'Фото', 1)}${styleBtn(mug(), 'Иллюстрация')}${styleBtn(mug({ body: '#ffffff', hi: '#1d1d28', ink: '#1d1d28', sw: 2.2, bg: '#e9e9ee', table: '#e9e9ee' }), 'Контур')}${styleBtn(mug({ body: '#d8402f', hi: '#f7d9a0', bg: '#f3c64a', table: '#1d1d28' }), 'Плакат')}${styleBtn(mug({ body: '#e59aa5', hi: '#f7d3d6', bg: '#fdf0ed', table: '#f4dcd4', st: 'filter:blur(.7px)' }), 'Акварель')}${styleBtn(`<span class="r" style="height:68px;background:var(--accent);justify-content:center">${ic('ellipsis')}</span>`, 'Ещё 14')}</div></div>
<div class="col g8"><h2 class="b">Формат</h2>${seg(['4:5', '1:1', '16:9', 'A4'])}</div>
<div class="col g8"><h2 class="b">Рисует</h2><button class="fld" style="height:44px"><span class="f1 b">Muse Image 2</span><span class="s m num">$0,02 за черновик</span>${ic('chevron-down', 14)}</button></div>
<div class="col g8" style="margin-top:auto">${btn('Нарисовать ещё 4, ≈ $0,08', 'p block', 'sparkles').replace('btn p', 'btn p" style="height:44px;border-radius:14px')}<p class="s m">Чистовик в 4K стоит $0,12, его делаем только из выбранного.</p></div></section>
<section class="f1 r g12" style="padding:8px 24px 20px 12px;align-items:stretch;justify-content:center"><figure class="f1" style="position:relative;max-width:628px">${img('plates', 'Стопка тарелок на деревянном столе', 'width:100%;height:100%;border-radius:18px')}<figcaption class="r sb" style="position:absolute;left:14px;right:14px;bottom:14px"><span class="tag" style="background:rgba(12,12,16,.72);color:#ffffff;height:32px;border-radius:16px;padding:0 13px">Вариант 1, $0,02</span><span class="r pop g2" style="position:static;padding:4px;border-radius:14px">${ib('star', 'В избранное')}${ib('refresh-cw', 'Похожие')}${ib('pencil', 'Править')}${ib('download', 'Скачать')}</span></figcaption></figure>
<div class="col g12" style="width:148px;flex:none">${thumb('plates', 'Вариант 1, открыт', 1).replace('style="min', 'style="outline:2px solid var(--brand);outline-offset:3px;border-radius:14px;min')}${thumb('cups', 'Чашки на белой полке', 2)}${thumb('flatlay', 'Тарелки на тёмном фоне, вид сверху', 3)}${thumb('vases', 'Вазы у тёмной стены', 4)}</div></section></div>`,
);

const tool = (i, t, on, free) =>
    `<button class="col" style="align-items:center;gap:5px;padding:9px 4px;border-radius:12px;width:76px;${on ? 'background:var(--accent);color:var(--foreground)' : ''}">${ic(i, 20)}<span class="s">${t}</span></button>`;
const rail = (on) =>
    `<div class="col g4" style="width:100px;flex:none;padding:4px 12px">${[
        ['crop', 'Кадр'],
        ['sliders-horizontal', 'Цвет'],
        ['maximize-2', 'Размер'],
        ['type', 'Текст'],
        ['eraser', 'Стереть'],
        ['brush', 'Область'],
        ['scan', 'Фон'],
        ['film', 'Оживить'],
    ]
        .map(
            ([i, t], k) =>
                (k === 4 ? '<div style="border-top:1px solid var(--border);margin:6px 8px"></div>' : '') +
                tool(i, t, t === on),
        )
        .join('')}</div>`;
const ver = (n, l, d, on) =>
    `<button class="col g4" style="width:104px">${img('cups', `Версия ${l}`, `width:104px;height:62px;object-position:${n};${on ? 'outline:2px solid var(--brand);outline-offset:2px' : ''}`)}<span class="s ${on ? 'b' : 'm'} el">${l}, ${d}</span></button>`;
const strip = (on, n = 3) =>
    `<div class="r g12" style="padding:14px 4px 18px;flex:none">${ver('50% 50%', 'Оригинал', 'фото', on === 0)}${ver('20% 60%', 'v2', 'кадр', on === 1)}${n > 2 ? ver('30% 60%', 'v3', 'глазурь', on === 2) : ''}<span class="s m f1" style="text-align:right">Оригинал не меняется. Каждая правка создаёт версию, к любой можно вернуться.</span></div>`;
const editBar = bar(
    'Чашки, белая полка',
    tag('Фото с телефона', '', 'camera'),
    `${btn('До и после', 'sm', 'split')}${btn('Скачать', 'sm', 'download')}${btn('Закрыть', 'sm')}`,
    'Каталог и фото',
);
const handle = (p) =>
    `<span style="position:absolute;${p};width:22px;height:22px;border:solid #ffffff;border-width:0"></span>`;
const crop = desk(
    'f2',
    `${editBar}<div class="r f1" style="align-items:stretch;min-height:0">${rail('Кадр')}<section class="col f1"><div class="f1 r" style="justify-content:center;background:var(--muted);border-radius:16px;min-height:0"><div style="position:relative;width:750px;height:500px">${img('cups', 'Керамические чашки на белой полке', 'width:750px;height:500px;border-radius:0')}
<div style="position:absolute;left:52px;top:104px;width:528px;height:352px;box-shadow:0 0 0 2px #ffffff;outline:1px solid rgba(20,20,30,.5)"><div style="position:absolute;inset:0;display:grid;grid-template-columns:repeat(3,1fr);grid-template-rows:repeat(3,1fr)">${'<i style="border:.5px solid rgba(255,255,255,.65)"></i>'.repeat(9)}</div>${['left:-5px;top:-5px', 'right:-5px;top:-5px', 'left:-5px;bottom:-5px', 'right:-5px;bottom:-5px'].map((p) => `<span style="position:absolute;${p};width:14px;height:14px;background:#ffffff;border:2px solid #2b59f5;border-radius:3px"></span>`).join('')}</div>
<div style="position:absolute;left:0;top:0;width:750px;height:102px;background:rgba(12,12,16,.5)"></div><div style="position:absolute;left:0;top:458px;width:750px;height:42px;background:rgba(12,12,16,.5)"></div><div style="position:absolute;left:0;top:102px;width:50px;height:356px;background:rgba(12,12,16,.5)"></div><div style="position:absolute;left:582px;top:102px;width:168px;height:356px;background:rgba(12,12,16,.5)"></div></div></div>${strip(0, 2)}</section>
<aside class="col g24" style="width:300px;flex:none;padding:8px 24px 20px"><div class="col g4"><div class="r sb"><h2 class="h2">Кадр</h2>${tag('Бесплатно', 'ok', 'check')}</div><p class="s m">Работает на вашем устройстве, без модели.</p></div>
<div class="col g8"><h3 class="b">Для чего фото</h3><div class="col g4">${[
        ['Карточка товара', '3:2', 1],
        ['Пост в Instagram', '4:5'],
        ['Сторис', '9:16'],
        ['Документы', '35×45 мм'],
        ['Свободно', ''],
    ]
        .map(
            ([a, b, on]) =>
                `<button class="r sb" style="height:36px;padding:0 10px;border-radius:8px;${on ? 'background:var(--accent);color:var(--foreground);font-weight:500' : ''}"><span>${a}</span><span class="s num ${on ? '' : 'm'}">${b}</span></button>`,
        )
        .join('')}</div></div>
<div class="col g8"><div class="r sb"><h3 class="b">Наклон</h3><span class="num">1,5°</span></div><div style="position:relative;height:20px"><div style="position:absolute;top:9px;left:0;right:0;height:2px;background:var(--border)"></div><span style="position:absolute;left:55%;top:2px;width:16px;height:16px;border-radius:50%;background:var(--brand)"></span></div><div class="r g8">${btn('Повернуть', 'sm', 'rotate-cw')}${btn('Выровнять', 'sm')}</div></div>
<div class="col g8"><h3 class="b">Результат</h3><p class="m">2 112 × 1 408 точек, хватит для печати 18 × 12 см</p></div><div class="r g8" style="margin-top:auto">${btn('Сбросить', 'f1')}${btn('Применить', 'p f1')}</div></aside></div>`,
);

const area = desk(
    'f2',
    `${editBar}<div class="r f1" style="align-items:stretch;min-height:0">${rail('Область')}<section class="col f1"><div class="f1 r" style="justify-content:center;background:var(--muted);border-radius:16px;min-height:0"><div style="position:relative;width:750px;height:500px">${img('cups', 'Чашки, одна закрашена кистью', 'width:750px;height:500px;border-radius:0')}
<svg aria-hidden="true" width="750" height="500" viewBox="0 0 750 500" style="position:absolute;inset:0"><path d="M294 302c20-14 112-14 132 0 8 40-4 86-22 112-20 14-70 14-88 0-18-26-28-72-22-112z" fill="#2b59f5" fill-opacity=".5" stroke="#ffffff" stroke-width="2.5" stroke-dasharray="7 5"></path><circle cx="420" cy="322" r="24" fill="none" stroke="#ffffff" stroke-width="2"></circle></svg>
<div class="pop r g8" style="left:236px;top:436px;width:470px;padding:8px 8px 8px 14px"><span class="f1" style="font-size:15px">Синяя глазурь, как на тарелках<span class="caret"></span></span><span class="s m num">$0,04</span>${btn('Заменить', 'sm p')}</div></div></div>${strip(1, 2)}</section>
<aside class="col g24" style="width:300px;flex:none;padding:8px 24px 20px"><div class="col g4"><h2 class="h2">Изменить область</h2><p class="s m">Закрасьте место и напишите, что там должно быть.</p></div>
<div class="col g8"><h3 class="b">Выделение</h3>${seg(['Кисть', 'Предмет', 'Рамка'])}<div class="r g12"><span class="s m">Размер</span><div style="position:relative;height:20px" class="f1"><div style="position:absolute;top:9px;left:0;right:0;height:2px;background:var(--border)"></div><span style="position:absolute;left:40%;top:2px;width:16px;height:16px;border-radius:50%;background:var(--brand)"></span></div></div></div>
<div class="r g12 top"><span class="okc">${ic('shield-check', 20)}</span><div><p class="b">Остальное защищено</p><p class="s m">Всё вне закрашенного места вернём из исходного фото, точка в точку.</p></div></div>
<div class="col g8"><h3 class="b">Образец</h3><div class="r g8">${img('plates', 'Синие тарелки', 'width:64px;height:48px')}<span class="s m">Цвет и фактура возьмутся отсюда</span></div></div>
<div class="col g8" style="margin-top:auto"><h3 class="b">Правит</h3><button class="r sb"><span>FLUX 3.1</span>${ic('chevron-down', 15)}</button><p class="s m">Если модель откажет или сломается, версия не создастся, а деньги вернутся в лимит.</p></div></aside></div>`,
);

const scene = (n, i, t, d, st, on) =>
    `<article class="col g8" style="width:214px;flex:none"><div style="position:relative">${img(n, t, `width:214px;height:120px;${on ? 'outline:2px solid var(--brand);outline-offset:2px' : ''}`)}<span class="tag" style="position:absolute;left:8px;bottom:8px;background:rgba(12,12,16,.75);color:#ffffff">${d}</span></div><div class="r sb"><span class="b el">${i}. ${t}</span></div>${st}</article>`;
const video = desk(
    'f2',
    `${bar('Ролик для ярмарки', tag('0:18', ''), `${btn('Озвучить', 'sm', 'audio-lines')}${btn('Скачать черновик', 'sm', 'download')}`, 'Каталог и фото')}
<div class="r f1" style="align-items:stretch;min-height:0"><section class="col f1" style="min-width:0"><div class="r f1" style="justify-content:center;background:var(--muted);border-radius:16px;margin-left:16px;min-height:0"><div style="position:relative">${img('wheel', 'Руки мастера за гончарным кругом', 'width:704px;height:396px')}<div class="r g12" style="position:absolute;left:0;right:0;bottom:0;padding:12px 16px;color:#ffffff;background:rgba(12,12,16,.6);border-radius:0 0 10px 10px">${ic('play', 20)}<div class="f1" style="height:4px;border-radius:2px;background:rgba(255,255,255,.35)"><div style="width:24%;height:4px;border-radius:2px;background:#ffffff"></div></div><span class="num s">0:04 / 0:18</span></div></div></div>
<div class="col g12" style="padding:16px 4px 18px 20px"><div class="r sb"><h2 class="b">Сцены</h2><span class="s m">Каждая сцена отдельно, переделать можно одну</span></div><div class="r g16 top" style="padding:4px">${scene('wheel', 1, 'Руки и круг', '0:06', `<span class="r sb">${tag('Готово', 'ok', 'check')}<span class="s m num">$0,48</span></span>`, 1)}${scene('plates', 2, 'Стол с посудой', '0:06', `<span class="r sb"><span class="tag a"><span class="spin">${ic('refresh-cw', 13)}</span>Рисуется, 2-я минута</span><span class="s m num">$0,48</span></span>`)}${scene('gifts', 3, 'Подарки', '0:06', `<span class="r sb">${tag('Раскадровка')}<button class="pri b num s">Оживить, $0,48</button></span>`)}<button class="col g6" style="width:112px;height:120px;background:var(--accent);border-radius:12px;align-items:center;justify-content:center;flex:none">${ic('plus', 20)}<span class="s">Сцена</span></button></div>
<div class="col g6"><div class="r g4" style="height:44px">${[
        ['wheel', 33],
        ['plates', 33],
        ['gifts', 33],
    ]
        .map(
            ([n, w]) =>
                `<div class="r f1" style="height:44px;border-radius:6px;overflow:hidden">${Array(3)
                    .fill(img(n, '', 'width:34%;height:44px;border-radius:0;flex:1 1 0;min-width:0'))
                    .join('')}</div>`,
        )
        .join(
            '',
        )}</div><div class="r g8 s m">${ic('audio-lines', 15)}<div class="f1" style="height:20px;border-radius:5px;background:var(--accent)"></div>Тихая гитара, своя запись</div></div></div></section>
<aside class="col g24" style="width:316px;flex:none;padding:8px 24px 20px"><div class="col g8"><h2 class="h2">Сцена 1</h2><p>Крупно руки мастера, кувшин растёт на круге, камера медленно приближается.</p>${btn('Переделать сцену, $0,48', '', 'refresh-cw')}</div>
<div class="col g8"><h3 class="b">Обрезать</h3><p class="s m">Обрезка, склейка и звук бесплатны.</p><div class="r g8">${fld('0:00,0')}<span class="m">до</span>${fld('0:06,0')}</div></div><div class="col g8"><h3 class="b">Титр</h3>${fld('Каждую делаем руками', 'type')}</div>
<div class="col g4" style="margin-top:auto"><span class="b">Вкладку можно закрыть</span><span class="m">Ролик собирается на сервере. Придёт уведомление, когда сцена 2 будет готова.</span></div><div><div class="ln"><span class="m">Уже потрачено</span><span>$0,48</span></div><div class="ln"><span class="m">Зарезервировано</span><span>$0,48</span></div><div class="ln t"><span>Весь ролик</span><span>примерно $1,44</span></div></div></aside></div>`,
);

const wave = (() => {
    let s = '';
    for (let i = 0; i < 150; i++) {
        const h = 6 + Math.abs(Math.sin(i * 0.9) * Math.cos(i * 0.23)) * 40;
        s += `<rect x="${i * 6}" y="${(52 - h) / 2}" width="3.4" height="${h.toFixed(1)}" rx="1.7" fill="${i < 52 ? 'var(--brand)' : 'var(--muted-foreground)'}" opacity="${i < 52 ? 1 : 0.4}"></rect>`;
    }
    return `<svg role="img" aria-label="Дорожка записи" width="100%" height="52" viewBox="0 0 900 52" preserveAspectRatio="none">${s}</svg>`;
})();
const said = (who, c, t, text, on) =>
    `<div class="r top g16" style="padding:11px 14px;border-radius:9px;${on ? 'background:var(--accent)' : ''}"><span class="s m num" style="width:40px;padding-top:3px">${t}</span><span class="b" style="width:84px;padding-top:1px">${who}</span><p class="f1" style="font-size:15px;line-height:1.55">${text}</p></div>`;
const audio = desk(
    'audio',
    `${bar('Созвон с поставщиком', tag('32 минуты'), `${btn('Скачать текст', 'sm', 'download')}${go('Share', 'Поделиться', 'sm', 'share-2')}`)}
<div class="r f1" style="align-items:stretch;min-height:0"><section class="col f1"><div class="r g16" style="padding:12px 24px 20px"><button class="send" aria-label="Слушать" style="border-radius:50%;width:44px;height:44px">${ic('pause', 20)}</button><div class="f1">${wave}</div><span class="num m">11:08 / 32:14</span><button class="btn sm">1,5×</button></div>
<div class="col" style="padding:0 10px;overflow:hidden"><p class="s m" style="padding:0 14px 6px">минуты и секунды записи</p>${said('Ира', '', '10:31', 'А что с белой глазурью, цена та же?')}${said('Павел', '', '10:36', 'До конца марта та же. С апреля поднимем примерно на двенадцать процентов, сырьё подорожало.')}${said('Ира', '', '10:52', 'Тогда лучше взять запас. Сколько она хранится?')}${said('Павел', '', '11:02', 'Сухая спокойно лежит два года. Главное, чтобы не было сырости. Если возьмёте от двадцати килограммов, доставка за наш счёт.', 1)}${said('Марк', '', '11:24', 'Двадцать нам много, а если вместе с глиной?')}${said('Павел', '', '11:30', 'Можно вместе, считаем общий вес.')}${said('Ира', '', '11:41', 'Отлично, пришлите счёт на двенадцать глазури и десять глины.')}</div><div style="padding:0 24px 18px;margin-top:auto">${comp('Спросите о записи', '≈ $0,01', { web: false, plug: 'Подключения' })}</div></section>
<aside class="col g24 panel" style="width:340px;padding:20px 22px"><div class="col g8"><h2 class="h2">Итог</h2><p>Белая глазурь подорожает с апреля примерно на 12%. Договорились взять 12 кг глазури и 10 кг глины, доставка бесплатная.</p></div><div class="col g8"><h2 class="b">Что сделать</h2>${[
        ['Дождаться счёта от Павла', '11:41'],
        ['Найти сухое место для запаса', '11:02'],
        ['Обновить цену глазури в калькуляторе', '10:36'],
    ]
        .map(
            ([a, b]) =>
                `<div class="r g8 top"><button aria-label="Отметить" style="width:18px;height:18px;border:1.5px solid var(--muted-foreground);border-radius:5px;margin-top:1px;flex:none"></button><span class="f1">${a}</span><button class="pri s num">${b}</button></div>`,
        )
        .join('')}<p class="s m">Нажмите на время, чтобы услышать этот момент.</p></div>
<div class="col g8"><h2 class="b">Кто говорит</h2><div class="r g8 wrap">${tag('Ира')}${tag('Павел')}${tag('Марк')}</div><button class="pri" style="font-weight:500">Исправить имена</button></div><div style="margin-top:auto">${receipt(
        {
            items: [
                ['sparkles', 'Scribe v3'],
                ['wallet', '$0,21'],
            ],
        },
    )}</div></aside></div>`,
);

const lib = (n, h, t, d, i = 'image', badge = '') =>
    `<a href="Crop.dc.html" class="col g6" style="break-inside:avoid;margin-bottom:18px"><span style="position:relative;display:block">${n.startsWith('<') ? `<span style="display:block;height:${h}px">${n}</span>` : img(n, t, `width:100%;height:${h}px`)}${badge ? `<span class="tag" style="position:absolute;right:8px;top:8px;background:rgba(12,12,16,.75);color:#ffffff">${badge}</span>` : ''}</span><span class="r g6">${ic(i, 15)}<span class="b el">${t}</span></span><span class="s m el">${d}</span></a>`;
const paper = (t, s) =>
    `<span class="col g8 doc" style="height:100%;background:var(--card);border:1px solid var(--border);border-radius:10px;padding:16px;font-size:13px;overflow:hidden"><b>${t}</b><span class="m">${s}</span></span>`;
const library = desk(
    'library',
    `${bar('Библиотека', '', `${btn('Загрузить', 'sm', 'upload')}${btn('Скачать всё', 'sm', 'download')}`)}<div class="r g12" style="padding:10px 24px 18px"><div style="width:320px">${fld('Поиск по названию, описанию и тексту', 'search')}</div>${seg(['Всё', 'Картинки', 'Видео', 'Звук', 'Документы', 'Артефакты']).replace('</div>', '<a href="Skills.dc.html">Умения</a></div>')}<span class="f1"></span>${btn('Все папки', 'sm')}${btn('Избранное', 'sm', 'star')}</div>
<div style="padding:0 24px;columns:4;column-gap:20px;overflow:hidden" class="f1">${lib('plates', 210, 'Обложка каталога', 'Каталог и фото, сегодня', 'image', '4 версии')}${lib('wheel', 150, 'Ролик для ярмарки', 'Каталог и фото, сегодня', 'film', '0:18')}${lib('mug', 170, 'Кружка на белом', 'Фон убран, 20 декабря', 'image', '2 версии')}${lib('cups', 170, 'Чашки, белая полка', 'Каталог и фото, вчера', 'image', '3 версии')}${lib(paper('Договор аренды', 'Участнику предоставляется место размером 3 на 2 метра в крытом павильоне на один день…'), 170, 'Договор аренды.pdf', '4 страницы, 17 декабря', 'file-text')}${lib(mug({ body: '#d8402f', hi: '#f7d9a0', bg: '#f3c64a', table: '#1d1d28' }), 190, 'Плакат, первый набросок', 'Листовка ярмарки, 19 декабря')}${lib('vases', 240, 'Вазы «Север»', 'Каталог и фото, 18 декабря')}${lib(`<span class="r" style="height:100%;background:var(--accent);border-radius:10px;padding:0 14px">${wave}</span>`, 110, 'Созвон с поставщиком', '32 минуты, 18 декабря', 'audio-lines')}${lib('gifts', 180, 'Подарочные коробки', 'Подарочные наборы, 16 декабря')}${lib('flatlay', 200, 'Тарелки сверху', 'Каталог и фото, 15 декабря', 'image', '6 версий')}${lib(paper('Остатки, декабрь', 'Кружки «Туман» 64, тарелки синие 18, миски 31, вазы «Север» 22'), 130, 'Остатки, декабрь.xlsx', '28 строк, 20 декабря', 'table')}${lib('kitchen', 180, 'Кухня для сцены', 'Образец, 12 декабря')}</div>`,
);

export const media = {
    id: 'media',
    name: '2. Медиа',
    screens: [
        { id: 'Studio', title: 'Создание картинок', html: studio },
        { id: 'Crop', title: 'Обрезка фото', html: crop },
        { id: 'Area', title: 'Правка области кистью', html: area },
        { id: 'Video', title: 'Видео по сценам', html: video },
        { id: 'Audio', title: 'Расшифровка записи', html: audio },
        { id: 'Library', title: 'Библиотека', html: library },
    ],
};
