import * as L from './lib.mjs';
import { answer, table } from './s-chat.mjs';
import { settings } from './s-admin.mjs';
const { ic, ib, btn, go, tag, av, seg, sw, desk, bar, comp, receipt, phone, img } = L;

const src = (i, t, on) => `<button class="src ${on ? 'on' : ''}">${ic(i, 12)}${t}</button>`;
const ok = (t, d = '') =>
    `<li class="r top g8"><span class="okc" style="padding-top:2px">${ic('circle-check', 16)}</span><span class="f1">${t}${d ? `<span class="s m" style="display:block">${d}</span>` : ''}</span></li>`;
const stage = 'background:var(--muted);border-radius:16px;margin:0 12px 12px 0';
const left = 'width:396px;flex:none;padding:12px 20px 16px 24px';
const grid = (cols, rows, w = []) =>
    `<table class="x"><thead><tr><td class="cr"><br></td>${cols.map((c, i) => `<th scope="col" ${w[i] ? `style="width:${w[i]}"` : ''}>${c}</th>`).join('')}</tr></thead><tbody>${rows
        .map(
            ([n, cells, c = '']) =>
                `<tr class="${c}"><th scope="row">${n}</th>${cells
                    .map((v) => {
                        const [t, k = ''] = Array.isArray(v) ? v : [v];
                        return `<td class="${k}">${t || '<br>'}</td>`;
                    })
                    .join('')}</tr>`,
        )
        .join('')}</tbody></table>`;

const readRow = (i, t, d, right) =>
    `<div class="r g12" style="padding:11px 14px"><span class="pri">${ic(i, 20)}</span><span class="col f1"><span class="b el">${t}</span><span class="s m">${d}</span></span>${right}</div>`;
const fileRead = desk(
    '',
    `${bar('Что заказать у Павла', '', `${go('Share', 'Поделиться', 'sm', 'share-2')}${ib('ellipsis', 'Ещё')}`, 'Поставщики')}
<div class="r f1" style="align-items:stretch;min-height:0"><section class="col f1" style="padding:0 28px 18px 24px"><div class="col g16 f1" style="overflow:hidden;padding:8px 2px 0">
<div class="card list" style="align-self:flex-end;width:560px">${readRow('file-spreadsheet', 'Остатки, декабрь.xlsx', 'Прочитан целиком: 3 листа, формулы и заметки', tag('Готово', 'ok', 'check'))}${readRow('file-text', 'Каталог сырья.pdf', 'Прочитано 40 из 52 страниц, 12 страниц без текста', btn('Распознать, $0,03', 'sm', 'scan-text'))}${readRow('file-text', 'Договор поставки.docx', 'Прочитан целиком, с правками и комментариями', tag('Готово', 'ok', 'check'))}</div>
<div class="me">Сверь остатки, каталог и договор. Что заказать на январь?</div>
<div class="prose"><p>Не хватает двух материалов ${src('table', 'Сырьё, E5 и E7', 1)}. Закажите 22 кг на 522 zł:</p></div>
<table class="t" style="max-width:600px"><thead><tr><th scope="col" style="width:40%">Материал</th><th scope="col" class="n">Заказать</th><th scope="col" class="n">Цена за кг</th><th scope="col" class="n">Сумма</th></tr></thead><tbody><tr><th scope="row">Глазурь белая</th><td class="n">12 кг</td><td class="n">36 zł ${src('file-text', 'стр. 14')}</td><td class="n">432 zł</td></tr><tr><th scope="row">Глина с шамотом</th><td class="n">10 кг</td><td class="n">9 zł ${src('file-text', 'стр. 3')}</td><td class="n">90 zł</td></tr></tbody></table>
<div class="r top g12" style="background:var(--attn-soft);border-radius:14px;padding:13px 16px"><span style="color:var(--attn);padding-top:2px">${ic('triangle-alert', 18)}</span><div class="f1 col g4"><p><b class="b">Файлы противоречат друг другу.</b> Бесплатная доставка в каталоге от 25 кг, в договоре от 20 кг ${src('file-text', 'пункт 3.2')}. Действует договор, 22 кг хватит.</p><p><b class="b">12 страниц каталога не прочитаны.</b> Если там есть цены на эти материалы, ответ может измениться.</p></div></div>
<div class="r sb">${receipt({
        items: [
            ['sparkles', 'Claude Opus 5.6'],
            ['wallet', '$0,11'],
            ['book-open', '5 мест в файлах'],
        ],
    })}${L.acts()}</div></div>
${comp('Спросите о файлах или добавьте ещё', '≈ $0,04', { web: false, plug: 'Подключения' })}</section>
<aside class="col g16 panel" style="width:476px;padding:16px 18px"><div class="r sb"><h2 class="h2 el">Остатки, декабрь.xlsx</h2><span class="r" style="margin-right:-8px">${ib('download', 'Скачать файл')}${ib('x', 'Закрыть')}</span></div>
<div class="card" style="overflow:hidden"><div class="r g12" style="height:36px;padding:0 12px;border-bottom:1px solid var(--border)"><span class="b num">E7</span><span class="m">=МАКС(0; D7 − C7)</span></div>${grid(
        ['A', 'B', 'C', 'D', 'E'],
        [
            [
                '4',
                [
                    ['Материал', 'hd'],
                    ['Ед.', 'hd'],
                    ['Есть', 'hd n'],
                    ['Нужно', 'hd n'],
                    ['Заказать', 'hd n'],
                ],
            ],
            ['5', ['Глина с шамотом', 'кг', ['40', 'n'], ['50', 'n'], ['10', 'n sum']]],
            ['6', ['Фарфоровая масса', 'кг', ['12', 'n'], ['8', 'n'], ['0', 'n m']]],
            [
                '7',
                [
                    ['Глазурь белая', 'hit'],
                    ['кг', 'hit'],
                    ['3', 'hit n'],
                    ['15', 'hit n'],
                    ['12', 'hit n sel sum'],
                ],
            ],
            ['8', ['Глазурь синяя', 'кг', ['9', 'n'], ['4', 'n'], ['0', 'n m']]],
            ['9', ['Ангоб чёрный', 'кг', ['2', 'n'], ['0,5', 'n'], ['0', 'n m']]],
            ['10', ['Пигмент кобальт', 'кг', ['0,4', 'n'], ['0,1', 'n'], ['0', 'n m']]],
        ],
    )}<div class="r g4 s" style="height:38px;padding:0 8px">${['Изделия', 'Сырьё', 'Продажи'].map((t, i) => `<button style="padding:4px 10px;border-radius:8px;${i === 1 ? 'background:var(--accent);font-weight:500' : 'color:var(--muted-foreground)'}">${t}</button>`).join('')}</div></div>
<div class="col g8"><h3 class="b">Другие места из ответа</h3><button class="card col g4" style="padding:13px 16px;width:100%"><span class="s m">Каталог сырья.pdf, страница 14</span><span style="font-size:15px">Глазурь белая глянцевая, 1240 °C, <span class="mk">36 zł за кг</span></span></button><button class="card col g4" style="padding:13px 16px;width:100%"><span class="s m">Договор поставки.docx, пункт 3.2, правку приняли обе стороны</span><span style="font-size:15px">Доставка заказов от <s class="m">30</s> <span class="mk">20 кг</span> за счёт Поставщика</span></button></div>
<p class="s m" style="margin-top:auto">Нажмите на ссылку в ответе, и файл откроется на этом месте.</p></aside></div>`,
);

const pr = (a, b, c, d) =>
    `<tr>${[a, b, c, d].map((t, i) => `<td style="padding:9px 0;border-bottom:1px solid #e4e4ec;${i ? 'text-align:right' : ''}">${t}</td>`).join('')}</tr>`;
const offer = `<div class="paper" style="width:506px;height:716px;font-size:12px;line-height:1.5"><div style="position:relative;height:246px;background:#22245c;color:#fbf6ea">${img('plates', 'Синие тарелки мастерской', 'position:absolute;right:0;top:0;width:236px;height:246px;border-radius:0')}<div style="position:absolute;left:34px;top:30px;width:230px"><div class="flyer" style="font-weight:600;font-size:14px;letter-spacing:-.04em;display:flex;gap:7px;align-items:center"><span style="width:16px;height:16px;border-radius:50%;background:#fbf6ea"></span>глина</div><h2 class="flyer" style="font-size:25px;line-height:1.12;font-weight:600;letter-spacing:-.045em;margin-top:52px">Посуда<br>для кафе<br>«Маяк»</h2></div></div>
<div style="padding:24px 34px"><p style="font-size:13px;max-width:400px">Мы сделаем 140 предметов из каменной массы. Их можно мыть в посудомойке и ставить в микроволновку.</p><table style="width:100%;border-collapse:collapse;margin-top:14px;font-variant-numeric:tabular-nums"><thead><tr style="color:#5f5f6a">${['Изделие', 'Цена', 'Штук', 'Сумма'].map((t, i) => `<th scope="col" style="font-weight:400;padding:4px 0;border-bottom:1px solid #c9c9d4;text-align:${i ? 'right' : 'left'}">${t}</th>`).join('')}</tr></thead><tbody>${pr('Кружка «Туман», 300 мл', '45 zł', '60', '2 700 zł')}${pr('Тарелка синяя, 24 см', '62 zł', '40', '2 480 zł')}${pr('Миска, 500 мл', '54 zł', '40', '2 160 zł')}</tbody></table>
<div style="display:flex;justify-content:space-between;align-items:baseline;margin-top:16px"><span style="font-size:13px">Всего, доставка по Гданьску бесплатно</span><b class="flyer" style="font-size:21px;letter-spacing:-.04em;font-weight:600">7 340 zł</b></div>
<div style="display:flex;gap:28px;margin-top:26px"><div style="flex:1"><b style="font-weight:600">Срок</b><p>9 рабочих дней после предоплаты</p></div><div style="flex:1"><b style="font-weight:600">Предложение действует</b><p>до 31 января 2027 года</p></div></div></div><div style="position:absolute;left:34px;right:34px;bottom:22px;display:flex;justify-content:space-between;color:#5f5f6a;font-size:11px"><span>Мастерская «Глина», Гданьск</span><span>1 из 2</span></div></div>`;
const mini = (n, on, body) =>
    `<button class="col g6" style="align-items:center" aria-label="Страница ${n}"><span class="paper" style="display:block;width:74px;height:105px;box-shadow:${on ? '0 0 0 2px var(--brand)' : 'var(--lift)'}">${body}</span><span class="s ${on ? 'b' : 'm'}">${n}</span></button>`;
const bars = (w) =>
    w
        .map(
            (x) =>
                `<span style="display:block;height:3px;width:${x}%;background:#d6d6e0;border-radius:2px;margin:5px 8px"></span>`,
        )
        .join('');
const docPdf = desk(
    '',
    `${bar('Предложение для кафе «Маяк»', tag('PDF, 2 страницы', '', 'file-text'), `${btn('Версия 1', 'sm', 'history')}${btn('Скачать Word', 'sm', 'file-down')}${btn('Скачать PDF', 'sm p', 'download')}`)}
<div class="r f1" style="align-items:stretch;min-height:0"><section class="col g16" style="${left}"><div class="me">Сделай PDF с предложением для кафе «Маяк»: 60 кружек, 40 тарелок, 40 мисок. Возьми цены из прайса.</div><div class="prose" style="font-size:15px"><p>Готово, две страницы A4 в вашем фирменном стиле. Первая про посуду и цены, вторая про условия и уход.</p></div>
<div class="card col g12" style="padding:15px 16px"><h2 class="b">Проверено перед выдачей</h2><ul class="col g8">${ok('Суммы сошлись', '2 700 + 2 480 + 2 160 = 7 340 zł')}${ok('Цены из «Прайс 2026.xlsx»', 'лист 1, строки 3, 7 и 9')}${ok('Срок посчитан', '140 изделий по 16 в день')}${ok('Ничего не обрезано, шрифты вложены')}</ul></div>${receipt(
        {
            items: [
                ['sparkles', 'Claude Opus 5.6'],
                ['wallet', '$0,08'],
            ],
        },
    )}<div style="margin-top:auto">${comp('Что изменить?', '≈ $0,05', { min: 1 })}</div></section>
<section class="f1 r top g24" style="${stage};justify-content:center;padding:28px 24px;position:relative"><div class="col g12">${mini(1, 1, `<span style="display:block;height:36px;background:#22245c"></span>${bars([70, 84, 84, 84, 40])}`)}${mini(2, 0, bars([50, 84, 80, 84, 66, 0, 45, 84, 78, 84]))}</div>${offer}
<div class="pop r g8" style="left:50%;transform:translateX(-50%);bottom:18px;padding:8px 16px;border-radius:14px;white-space:nowrap"><span class="m">${ic('type', 15)}</span><span class="s">Правьте текст прямо на странице, это бесплатно. Суммы проверим заново.</span></div></section></div>`,
);

const gb = (x, a, b, t) =>
    `<rect x="${x}" y="${108 - a * 1.4}" width="26" height="${a * 1.4}" rx="3" fill="var(--brand-mid)"></rect><rect x="${x + 30}" y="${108 - b * 1.4}" width="26" height="${b * 1.4}" rx="3" fill="var(--brand)"></rect><text x="${x + 13}" y="${102 - a * 1.4}" text-anchor="middle" font-size="11" fill="var(--muted-foreground)">${a}</text><text x="${x + 43}" y="${102 - b * 1.4}" text-anchor="middle" font-size="11" fill="var(--foreground)">${b}</text><text x="${x + 28}" y="126" text-anchor="middle" font-size="12" fill="var(--foreground)">${t}</text>`;
const sheetGen = desk(
    '',
    `${bar('План ярмарки', tag('Excel, 3 листа', '', 'file-spreadsheet'), `${btn('Версия 2', 'sm', 'history')}${btn('Этот лист в CSV', 'sm', 'file-down')}${btn('Скачать Excel', 'sm p', 'download')}`, 'Весенняя ярмарка')}
<div class="r f1" style="align-items:stretch;min-height:0"><section class="col g16" style="${left}"><div class="me">Сделай из плана Excel с формулами. Хватит ли изделий и какая будет выручка?</div><div class="prose" style="font-size:15px"><p>Готово. Поменяйте «Берём» или цену, и остальное пересчитается само, здесь и в Excel.</p></div><div class="me">Добавь итог и график</div><div class="prose" style="font-size:15px"><p>Добавил строку «Всего» и график под таблицей.</p></div>
<div class="card col g12" style="padding:15px 16px"><h2 class="b">Что в файле</h2><ul class="col g8">${ok('План', 'изделия, цены, выручка')}${ok('Расходы', 'место, дорога, упаковка')}${ok('Календарь', 'обжиги до 12 марта')}${ok('Все формулы пересчитаны, ошибок нет')}</ul></div>${receipt(
        {
            items: [
                ['sparkles', 'Claude Opus 5.6'],
                ['wallet', '$0,06'],
            ],
        },
    )}<div style="margin-top:auto">${comp('Что изменить?', '≈ $0,05', { min: 1 })}</div></section>
<section class="f1 col" style="${stage};padding:16px;min-width:0"><div class="card col f1" style="overflow:hidden"><div class="r g4" style="height:46px;padding:0 10px;border-bottom:1px solid var(--border)">${ib('undo-2', 'Отменить')}${ib('redo-2', 'Вернуть')}<span style="width:1px;height:20px;background:var(--border);margin:0 6px"></span><span class="b num" style="width:38px">F7</span><span class="m" style="font-style:italic;padding-right:8px">fx</span><span class="f1">=СУММ(F3:F6)</span><span class="s m">сумма выручки по всем изделиям</span></div>
${grid(
    ['A', 'B', 'C', 'D', 'E', 'F'],
    [
        ['1', [['План на 21 марта', 'sum'], '', '', '', '', '']],
        [
            '2',
            [
                ['Изделие', 'hd'],
                ['Есть', 'hd n'],
                ['Берём', 'hd n'],
                ['Сделать', 'hd n'],
                ['Цена, zł', 'hd n'],
                ['Выручка, zł', 'hd n'],
            ],
        ],
        ['3', ['Кружки «Туман»', ['64', 'n'], ['40', 'n'], ['0', 'n'], ['45', 'n'], ['1 800', 'n']]],
        ['4', ['Тарелки синие', ['18', 'n'], ['30', 'n'], ['12', 'n'], ['62', 'n'], ['1 860', 'n']]],
        ['5', ['Миски', ['31', 'n'], ['35', 'n'], ['4', 'n'], ['54', 'n'], ['1 890', 'n']]],
        ['6', ['Вазы «Север»', ['22', 'n'], ['15', 'n'], ['0', 'n'], ['120', 'n'], ['1 800', 'n']]],
        ['7', [['Всего', 'sum'], ['135', 'n sum'], ['120', 'n sum'], ['16', 'n sum'], '', ['7 350', 'n sum sel']]],
        ['8', ['', '', '', '', '', '']],
    ],
    ['28%'],
)}
<div class="f1" style="padding:20px 24px;position:relative;background:var(--card)"><div class="col g8" style="width:560px;padding:16px 20px;border-radius:12px;box-shadow:var(--ring)"><div class="r sb"><span class="b">Хватает ли изделий</span><span class="r g12 s m"><span class="r g6"><span style="width:10px;height:10px;border-radius:3px;background:var(--brand-mid)"></span>есть</span><span class="r g6"><span style="width:10px;height:10px;border-radius:3px;background:var(--brand)"></span>берём</span></span></div><svg role="img" aria-label="Есть и берём: кружки 64 и 40, тарелки 18 и 30, миски 31 и 35, вазы 22 и 15" width="520" height="134" viewBox="0 0 520 134"><line x1="0" x2="520" y1="108" y2="108" stroke="var(--border)"></line>${gb(36, 64, 40, 'Кружки')}${gb(166, 18, 30, 'Тарелки')}${gb(296, 31, 35, 'Миски')}${gb(426, 22, 15, 'Вазы')}</svg></div></div>
<div class="r g4" style="height:44px;padding:0 10px;border-top:1px solid var(--border)">${['План', 'Расходы', 'Календарь'].map((t, i) => `<button style="padding:5px 13px;border-radius:8px;${i === 0 ? 'background:var(--accent);font-weight:500' : 'color:var(--muted-foreground)'}">${t}</button>`).join('')}${ib('plus', 'Новый лист')}<span class="s m" style="margin-left:auto">Ручные правки бесплатны</span></div></div></section></div>`,
);

const fmt = (i, t, d, on) =>
    `<button class="r g12" style="padding:10px 12px;border-radius:12px;width:100%;${on ? 'background:var(--accent)' : ''}"><span class="${on ? 'pri' : 'm'}">${ic(i, 19)}</span><span class="col f1"><span class="b">${t}</span><span class="s m">${d}</span></span>${on ? `<span class="pri">${ic('check', 17)}</span>` : ''}</button>`;
const wordPage = `<div class="paper" style="width:392px;height:520px;padding:34px 36px;font-size:11.5px;line-height:1.55"><p style="font-size:18px;font-weight:600;letter-spacing:-.02em">План подготовки</p><p style="margin-top:10px">На ярмарку берём 120 изделий. Кружек и ваз хватает, а вот 12 синих тарелок и 4 миски нужно сделать.<sup>1</sup></p><table style="width:100%;border-collapse:collapse;margin-top:12px">${[
    ['Изделие', 'Есть', 'Берём', 'Сделать'],
    ['Кружки «Туман»', 64, 40, 0],
    ['Тарелки синие', 18, 30, 12],
    ['Миски', 31, 35, 4],
    ['Вазы «Север»', 22, 15, 0],
]
    .map(
        (r, i) =>
            `<tr>${r.map((c, j) => `<td style="border:1px solid #c9c9d4;padding:5px 8px;${j ? 'text-align:right' : ''};${i ? '' : 'font-weight:600;background:#f1f1f5'}">${c}</td>`).join('')}</tr>`,
    )
    .join(
        '',
    )}</table><p style="margin-top:12px">Заявку надо подать до 14 марта, место 3 на 2 метра.<sup>2</sup> На 16 изделий уйдёт один рабочий день, поэтому начинать обжиг можно не позже 12 марта.</p><div style="position:absolute;left:36px;right:36px;bottom:30px;border-top:1px solid #c9c9d4;padding-top:8px;font-size:10px;color:#5f5f6a"><p>1. Остатки, декабрь.xlsx, лист 1, строки 4–31</p><p>2. Условия для участников, yarmarka-vesna.example, 25.12.2026</p></div></div>`;
const exportD = desk(
    'chat',
    `${bar('План подготовки', '', '', 'Весенняя ярмарка')}<div style="padding:12px 40px;opacity:.5;max-width:760px">${table}</div>`,
).replace(
    '</main></div>',
    `</main><div class="ov"></div><div class="pop r" role="dialog" aria-label="Скопировать или скачать" style="left:270px;top:70px;width:960px;height:740px;align-items:stretch;overflow:hidden"><section class="col g16" style="width:440px;padding:24px 24px 22px"><div class="r sb"><h2 class="h2">Скопировать или скачать</h2></div>${seg(['Этот ответ', 'Весь чат'])}
<div class="col g2" style="margin:0 -8px">${fmt('file-text', 'Word', 'Таблицы и формулы можно править', 1)}${fmt('file-text', 'PDF', 'Для отправки и печати')}${fmt('file-spreadsheet', 'Excel', 'Только таблицы, числа остаются числами')}${fmt('hash', 'Markdown', 'Для заметок и сайтов')}<div class="m">${fmt('archive', 'Архив чата', 'Доступен, если выбрать «Весь чат»')}</div></div>
<div class="list"><div class="r sb" style="padding:11px 0"><span>Источники сносками</span>${sw(1, 'Источники сносками')}</div><div class="r sb" style="padding:11px 0"><span>Мой вопрос перед ответом</span>${sw(0, 'Мой вопрос перед ответом')}</div><div class="r sb" style="padding:11px 0"><span>Модель и цена</span>${sw(0, 'Модель и цена')}</div></div>
<div class="col g8" style="margin-top:auto"><div class="r g8">${btn('Скопировать', 'f1', 'copy')}${btn('Скачать .docx', 'p f1', 'download')}</div><p class="s m">Кнопка копирования под ответом сразу копирует в таком виде, без этого окна.</p></div></section>
<section class="f1 col" style="background:var(--muted);align-items:center;justify-content:center;position:relative"><div style="position:absolute;right:14px;top:14px">${ib('x', 'Закрыть')}</div>${wordPage}<p class="s m" style="margin-top:16px">Так это выглядит в Word</p></section></div></div>`,
);

const ol = (t, w, k = '') =>
    `<button class="r g12" style="padding:8px 12px;border-radius:10px;width:100%;${k === 'on' ? 'background:var(--accent);font-weight:500' : ''}"><span class="f1 el ${k === 'dim' ? 'm' : ''}">${t}</span><span class="s m num" style="font-weight:400">${w}</span></button>`;
const q = (n, t) =>
    `<li class="r g12" style="padding:7px 6px 7px 10px"><span class="m" title="Перетащить">${ic('grip-vertical', 15)}</span><span class="f1 el">${t}</span><span class="r">${ib('pencil', `Изменить вопрос ${n}`)}${ib('x', `Убрать вопрос ${n}`)}</span></li>`;
const longChat = desk(
    'f2',
    `${bar('Тексты каталога', tag('214 сообщений'), `${go('Export', 'Скопировать весь чат', 'sm', 'copy')}${ib('ellipsis', 'Ещё')}`, 'Каталог и фото')}
<div class="r f1" style="align-items:stretch;min-height:0"><section class="col f1" style="padding:0 28px 18px 24px"><div class="col g16 f1" style="overflow:hidden;width:100%;max-width:704px;margin:0 auto;padding:4px 2px 0">
<div class="r g12 s m"><span class="f1" style="height:1px;background:var(--border)"></span>Сообщения 1–160 модель читает в пересказе<button class="pri b">Открыть пересказ</button><span class="f1" style="height:1px;background:var(--border)"></span></div>
<div class="col g4" style="align-items:flex-end"><div class="me">Опиши вазу «Север» для каталога, до 50 слов. Упомяни, что <span class="mk">глазурь</span> матовая.</div><div class="r s m"><button class="ib" aria-label="Предыдущий вариант вопроса" style="width:26px">${ic('chevron-left', 15)}</button><span class="num">2 из 3</span><button class="ib" aria-label="Следующий вариант вопроса" style="width:26px">${ic('chevron-right', 15)}</button>${ib('pencil', 'Изменить вопрос')}</div></div>
<div class="prose"><p>Высокая ваза с узким горлом. Матовая <span class="mk">глазурь</span> цвета зимнего моря ложится неровно, поэтому у каждой свой рисунок. Держит воду, подходит и для сухих веток. Высота 28 см.</p></div>
<div class="r sb">${receipt({
        items: [
            ['sparkles', 'Claude Opus 5.6'],
            ['wallet', '$0,02'],
        ],
    })}${L.acts()}</div>
<div class="me">Теперь короткая версия для ценника</div>
<div class="prose" aria-live="polite"><p>Ваза «Север», 28 см. Каменная масса, матовая<span class="caret"></span></p></div></div>
<div style="max-width:720px;width:100%;margin:0 auto"><div style="background:var(--muted);border-radius:20px 20px 0 0;margin:0 14px;padding:10px 10px 12px"><div class="r sb s" style="padding:0 6px 4px 10px"><span class="b">Дальше в очереди</span><span class="m">по одному, «Стоп» ставит на паузу</span></div><ol style="list-style:none">${q(1, 'Сделай то же для кружек «Туман»')}${q(2, 'Собери все описания в одну таблицу')}</ol></div>
<div class="comp"><div class="ph">Пишите дальше, вопрос встанет в очередь</div><div class="r sb g8"><div class="r g2">${ib('plus', 'Добавить файл или фото')}<button class="pill">${ic('globe')}Интернет</button></div><div class="r g8">${L.model()}${btn('Стоп', 'sm', 'circle-stop')}<button class="btn sm" style="background:var(--brand);color:var(--brand-foreground);box-shadow:none;border-radius:16px">${ic('plus', 15)}В очередь</button></div></div></div></div></section>
<aside class="col g12 panel" style="width:332px;padding:16px 12px"><div class="r g8" style="padding:0 4px"><div class="fld f1" style="padding-right:4px">${ic('search', 15)}<span class="f1">глазурь</span><span class="s m num">3 из 12</span></div><span class="r"><button class="ib" style="width:26px" aria-label="Предыдущее совпадение">${ic('chevron-up')}</button><button class="ib" style="width:26px" aria-label="Следующее совпадение">${ic('chevron-down')}</button></span></div>
<div class="col g2"><div class="lbl"><h2>Закреплено</h2></div>${ol('Правила описаний: до 50 слов', '18 дек')}</div>
<div class="col g2"><div class="lbl"><h2>Модель помнит пересказ</h2></div>${ol('Составь список изделий', '18 дек')}${ol('Какой тон взять для каталога', '18 дек')}${ol('Опиши кружку «Туман»', '19 дек')}</div><div class="col g2"><div class="lbl"><h2>Модель помнит дословно</h2></div>${ol('Сделай короче и без «уникальный»', '22 дек')}${ol('Опиши синюю тарелку', '22 дек')}${ol('Чем отличается каменная масса', '23 дек')}${ol('Опиши вазу «Север»', '10:31', 'on')}${ol('Короткая версия для ценника', '10:33')}</div>
<div style="margin-top:auto;padding:0 4px">${btn('Вниз, к новому', 'block', 'arrow-down')}</div></aside></div>`,
);

const mh = (i, t, p, w, on) =>
    `<button class="r top g12" style="padding:12px 14px;border-radius:12px;width:100%;${on ? 'background:var(--accent)' : ''}"><span class="m" style="padding-top:2px">${ic(i)}</span><span class="col f1"><span class="r sb g12"><span class="b el">${t}</span><span class="s m num">${w}</span></span><span style="line-height:1.45">${p}</span></span></button>`;
const meaning = desk(
    'chat',
    `${bar('План подготовки', '', '', 'Весенняя ярмарка')}<div style="padding:12px 40px;opacity:.6">${answer(false)}</div>`,
).replace(
    '</main></div>',
    `</main><div class="ov"></div><div class="pop col" style="left:230px;top:70px;width:1040px;height:720px;overflow:hidden" role="dialog" aria-label="Поиск по смыслу"><div class="r g12" style="padding:18px 20px 14px">${ic('search', 19)}<span style="font-size:18px" class="f1">почему мы решили не снижать цены<span class="caret"></span></span><span class="kbd">Esc</span></div>
<div class="r g8" style="padding:0 20px 14px;border-bottom:1px solid var(--border)"><span class="seg"><a href="Search.dc.html">По словам</a><button class="on">По смыслу</button></span>${tag('Все папки')}${tag('Чаты, файлы, записи')}${tag('Любая дата')}<span class="s m" style="margin-left:auto">Точных совпадений нет, но нашли 5 похожих мест</span></div>
<div class="r f1" style="align-items:stretch;min-height:0"><div class="col g2" style="width:560px;flex:none;padding:10px;overflow:hidden">${mh('users', 'Подарочные наборы', 'Лена: лучше положим открытку, чем <span class="mk">скидка</span>. Иначе потом никто не купит за полную', '22 дек', 1)}${mh('audio-lines', 'Созвон с поставщиком', 'Марк: материалы дорожают, <span class="mk">дешевле продавать не можем</span>', '18 дек, 14:20')}${mh('folder', 'Правила папки «Весенняя ярмарка»', '<span class="mk">Не предлагай скидки.</span> Срок всегда называй датой', '16 дек')}${mh('file-text', 'Итоги ярмарки 2025.docx', 'Распродажа в последний час <span class="mk">съела почти всю прибыль</span>', 'страница 2')}${mh('message-square', 'Сколько стоит кружка', 'Себестоимость 27 zł, при цене ниже 40 zł <span class="mk">работаем впустую</span>', '3 дек')}<div style="padding:12px 14px;margin-top:auto" class="r g8"><span class="pri">${ic('sparkles', 17)}</span><span class="f1">Собрать из этих мест ответ со ссылками</span>${btn('Ответить, ≈ $0,02', 'sm')}</div></div>
<div class="col g16 f1" style="background:var(--muted);padding:20px 22px"><div class="r sb"><div><h2 class="h2">Подарочные наборы</h2><p class="s m">Весенняя ярмарка, 22 декабря</p></div>${go('Room', 'Открыть здесь', 'sm')}</div>${[
        ['М', '', 'Марк', 'Может, сделаем минус 10% на два набора?'],
        [
            'Л',
            'l',
            'Лена',
            '<span class="mk">Лучше положим открытку, чем скидка. Иначе потом никто не купит за полную.</span>',
        ],
        ['И', 'i', 'Ира', 'Согласна. В прошлом году после распродажи неделю спрашивали старую цену.'],
        ['М', '', 'Марк', 'Хорошо, цену держим.'],
    ]
        .map(
            ([l, c, n, t]) =>
                `<div class="r top g12">${av(l, c)}<div class="f1"><span class="b">${n}</span><p>${t}</p></div></div>`,
        )
        .join(
            '',
        )}<p class="s m" style="margin-top:auto">Ищем только там, куда у вас есть доступ. Поиск работает на этом сервере.</p></div></div></div></div>`,
);

const kr = (n, k, d, st, i = 'key-round') =>
    `<div class="r g12" style="padding:8px 0"><span class="r" style="width:38px;height:38px;border-radius:10px;background:var(--accent);justify-content:center">${ic(i, 17)}</span><span class="col f1"><span class="b">${n}</span><span class="s m">${k}</span></span><span class="m">${d}</span>${st}${ib('ellipsis', `Действия с ключом ${n}`)}</div>`;
const pay = (t, d, r) =>
    `<div class="r sb g16" style="padding:8px 0"><span class="col"><span class="b">${t}</span><span class="s m">${d}</span></span>${r}</div>`;
const keys = settings(
    'Свои ключи',
    `<section class="col g24 f1" style="padding:8px 32px 22px 16px"><div class="col g4"><h2 class="h2">Свои ключи</h2><p class="m" style="max-width:62ch">Подключите свой счёт у провайдера, и ваши личные чаты перестанут тратить лимит мастерской.</p></div>
<div class="list">${kr('OpenRouter', 'ключ …7d2e, на счёте $12,40', '$1,92 за декабрь', tag('Работает', 'ok', 'check'))}${kr('Anthropic', 'ключ …51c8, остаток скрыт провайдером', '$1,20 за декабрь', tag('Работает', 'ok', 'check'))}${kr('Мой компьютер', '3 локальные модели, ira-laptop:11434', 'бесплатно', tag('Не в сети', '', 'wifi-off'), 'laptop')}</div>
<div class="card col g8" style="padding:14px 18px"><h3 class="b">Добавить ключ</h3><div class="r g8"><button class="fld" style="width:128px;flex:none"><span class="f1">OpenAI</span>${ic('chevron-down', 14)}</button><label class="f1"><span style="position:absolute;width:1px;height:1px;overflow:hidden">Ключ OpenAI</span><input class="fld" type="password" placeholder="Вставьте ключ" style="font:inherit;color:inherit"></label>${btn('Проверить и сохранить', 'p')}</div><p class="s m">Для совместимого сервера выберите в списке «Другой адрес». Ключ шифруется, показать его потом нельзя, только заменить.</p></div>
<div><h3 class="b">Чем платить</h3><div class="list">${pay('Личные чаты и картинки', 'У цены будет пометка «мой ключ»', seg(['Мой ключ', 'Мастерская']))}${pay('Мои лупы', 'Работают, даже когда вы не в сети', seg(['Мой ключ', 'Мастерская'], 1))}${pay('Общие чаты и папки', 'Ваш ключ туда не попадает', `<span class="r g6 m">${ic('lock', 14)}Всегда мастерская</span>`)}${pay('Если модель есть на двух счетах', 'Сначала Anthropic, потом OpenRouter', btn('Изменить порядок', 'sm'))}${pay('Если на моём счёте кончились деньги', 'Ответ не начнётся, пока вы не решите', seg(['Спросить меня', 'За счёт мастерской']))}</div></div></section>
<aside class="col g24 panel" style="width:308px;padding:22px"><div class="col g12"><h3 class="b">Своими ключами в декабре</h3><span class="h1 num">$3,12</span><div><div class="ln"><span class="m">OpenRouter</span><span class="num">$1,92</span></div><div class="ln"><span class="m">Anthropic</span><span class="num">$1,20</span></div><div class="ln"><span class="m">Мой компьютер</span><span class="num">$0</span></div></div><p class="s m">Не входит в ваш лимит $20.</p></div><div class="col g8"><h3 class="b">Мой предел</h3><div class="fld"><span class="f1">$15 в месяц</span>${ic('pencil', 14)}</div><p class="s m">Остановим платные ответы, даже если на счёте ещё есть деньги.</p></div><div class="col g8"><h3 class="b">Что видит Марк</h3><ul class="col g8"><li class="r top g8"><span class="okc">${ic('eye', 16)}</span>У вас есть свои ключи</li><li class="r top g8 m">${ic('eye-off', 16)}Сами ключи, суммы и чаты</li></ul></div></aside>`,
);

const nr = (t, d, a) =>
    `<tr><th scope="row"><span class="col"><span class="b">${t}</span><span class="s m" style="font-weight:400">${d}</span></span></th>${['Телефон', 'Браузер', 'Почта'].map((c, i) => `<td style="text-align:center">${sw(a[i], `${t}: ${c.toLowerCase()}`)}</td>`).join('')}</tr>`;
const dev = (i, t, d, st) =>
    `<div class="r g12" style="padding:10px 0"><span class="m">${ic(i, 19)}</span><span class="col f1"><span class="b">${t}</span><span class="s m">${d}</span></span>${st}</div>`;
const notify = settings(
    'Уведомления',
    `<section class="col g24 f1" style="padding:8px 32px 22px 16px"><div class="col g4"><h2 class="h2">Уведомления</h2><p class="m" style="max-width:62ch">Пишем, только когда от вас что-то нужно или готово то, чего вы ждали. Нажатие открывает нужное место, а не главный экран.</p></div>
<table class="t"><thead><tr><th scope="col">О чём</th>${['Телефон', 'Браузер', 'Почта'].map((t) => `<th scope="col" style="width:104px;text-align:center">${t}</th>`).join('')}</tr></thead><tbody>${nr('Нужно моё решение', 'Отправить письмо, оплатить, войти снова', [1, 1, 0])}${nr('Лупа сломалась', 'Что случилось и как починить', [1, 1, 1])}${nr('Готово то, что я ждал', 'Видео, картинки, PDF, большие ответы', [1, 1, 0])}${nr('Меня позвали в чат', 'Упоминание через @ или ответ мне', [1, 1, 0])}${nr('Лупа принесла новое', 'Без изменений не пишем', [0, 1, 0])}${nr('Расход', 'На 75% и 90% лимита', [1, 0, 1])}${nr('Новости о программе', 'Обновления и новые модели', [0, 0, 0])}</tbody></table>
<div class="r top" style="gap:40px"><div class="col g8 f1"><h3 class="b">Тихие часы</h3><div class="r g8">${`<span class="fld" style="width:96px">21:00</span>`}<span class="m">до</span>${`<span class="fld" style="width:96px">08:00</span>`}</div><p class="s m">Всё придёт утром одним списком.</p><div class="r sb"><span>Сбой лупы может разбудить</span>${sw(0, 'Сбой лупы может разбудить')}</div></div><div class="col g8 f1"><h3 class="b">Когда показывать текст</h3>${seg(['После разблокировки', 'Никогда'])}<p class="s m">До неё видно только «Нужны вы». Отправка и оплата тоже ждут отпечатка или лица.</p></div></div></section>
<aside class="col g24 panel" style="width:308px;padding:22px"><div class="col"><h3 class="b">Мои устройства</h3><div class="list">${dev('smartphone', 'Телефон Иры', 'дошло сегодня в 10:12', `<span class="okc">${ic('circle-check', 17)}</span>`)}${dev('laptop', 'Chrome, ноутбук', 'дошло сегодня в 09:40', `<span class="okc">${ic('circle-check', 17)}</span>`)}${dev('monitor', 'Компьютер', 'запрещены', btn('Как разрешить', 'sm'))}</div></div>${btn('Отправить пробное', 'block', 'bell')}<div class="col g8"><h3 class="b">Молчат</h3><div class="r sb"><span>Подарочные наборы</span><span class="s m">до завтра</span></div><button class="pri b">Добавить чат или лупу</button></div></aside>`,
);

const setr = (t, d, r) =>
    `<div class="r sb g16" style="padding:12px 0"><span class="col"><span class="b">${t}</span>${d ? `<span class="s m">${d}</span>` : ''}</span>${r}</div>`;
const kk = (t, ...k) =>
    `<div class="r sb" style="padding:6px 0"><span>${t}</span><span class="r g4">${k.map((x) => `<span class="key">${x}</span>`).join('')}</span></div>`;
const access = settings(
    'Вид и клавиши',
    `<section class="col g24 f1" style="padding:8px 32px 22px 16px"><div><h2 class="h2">Как набирать</h2><div class="list">${setr('Клавиша Enter', 'Второе действие работает через Shift', seg(['Отправляет', 'Новая строка']))}${setr('Не отправлять, пока выбираю иероглиф или подсказку', 'Для японского, китайского и корейского ввода', sw(1, 'Не отправлять, пока выбираю иероглиф'))}${setr('Направление письма', 'Определяем у каждого абзаца отдельно', seg(['Само', 'Слева направо', 'Справа налево']))}</div></div>
<div><h2 class="h2">Как выглядит</h2><div class="list">${setr('Тема', '', seg(['Как в системе', 'Светлая', 'Тёмная']))}${setr('Размер текста', 'Меняет и чат, и кнопки', `<span class="r g12"><span style="font-size:13px">А</span><span style="position:relative;width:170px;height:20px"><span style="position:absolute;top:9px;left:0;right:0;height:2px;background:var(--input)"></span><span style="position:absolute;left:44%;top:2px;width:16px;height:16px;border-radius:50%;background:var(--brand)"></span></span><span style="font-size:20px">А</span><span class="num m">110%</span></span>`)}${setr('Больше контраста', 'Тёмный текст и видимые границы', sw(0, 'Больше контраста'))}${setr('Меньше движения', 'Взято из настроек системы', sw(1, 'Меньше движения'))}</div></div>
<div><h2 class="h2">Экранный диктор</h2><div class="list">${setr('Как читать ответ, пока он пишется', 'Абзац целиком, без повторов по слову', seg(['По абзацам', 'Только готовый']))}${setr('Звук, когда ответ готов', '', sw(1, 'Звук, когда ответ готов'))}</div></div></section>
<aside class="col g24 panel" style="width:348px;padding:22px"><div class="col g12"><h3 class="b">Так это выглядит</h3><div class="card col g12" style="padding:16px"><div class="me" dir="rtl" lang="ar" style="max-width:230px;padding:9px 15px">متى يبدأ المعرض؟</div><p dir="rtl" lang="ar" style="font-size:15.5px;line-height:1.7">يبدأ المعرض يوم الأحد 21 مارس 2027.</p><p style="font-size:15.5px">Ярмарка начнётся в воскресенье, 21 марта 2027 года.</p></div></div>
<div class="col"><h3 class="b" style="padding-bottom:4px">Клавиши</h3>${kk('Отправить', 'Enter')}${kk('Новая строка', 'Shift', 'Enter')}${kk('Поиск и команды', 'Ctrl', 'K')}${kk('Новый чат', 'Ctrl', 'Shift', 'O')}${kk('Остановить ответ', 'Esc')}${kk('Прошлый мой вопрос', 'Alt', '↑')}${kk('Скопировать ответ', 'Ctrl', 'Shift', 'C')}${kk('Все клавиши', '?')}</div>
<p class="s m" style="margin-top:auto">Всё в программе можно сделать без мыши.</p></aside>`,
);

const push = (t, b, w, x = '') =>
    `<section style="background:rgba(250,250,252,.94);color:#18181c;border-radius:22px;padding:13px 14px;width:100%"><div class="r top g12"><span class="av w" style="width:36px;height:36px;background:#18181c;color:#fff;border-radius:10px">Гл</span><div class="f1"><div class="r sb g8"><span class="b el">${t}</span><span class="s" style="color:#5f5f6a;flex:none">${w}</span></div><p style="line-height:1.4">${b}</p></div></div>${x}</section>`;
const pb = (t, p) =>
    `<button style="flex:1;height:44px;border-radius:13px;text-align:center;font-weight:500;background:${p ? '#18181c' : '#e4e4e9'};color:${p ? '#fff' : '#18181c'}">${t}</button>`;
const mpush = `<div class="app phone" style="background:#17171b;color:#fff">${img('vases', '', 'position:absolute;inset:0;width:390px;height:844px;border-radius:0')}<div style="position:absolute;inset:0;background:rgba(12,12,16,.34)"></div><div class="col" style="position:relative;height:100%;padding:64px 12px 28px;align-items:center"><p style="font-size:17px;font-weight:500">Пятница, 25 декабря</p><h1 style="font-size:84px;line-height:1;font-weight:600;letter-spacing:-.05em;font-variant-numeric:tabular-nums">10:12</h1><p class="r g6" style="margin-top:14px;font-size:14px">${ic('eye', 15)}Телефон узнал вас, текст виден</p><div class="col g8" style="width:100%;margin-top:auto">
${push('Нужны вы: ответ Томашу', '«Томаш, вы правы, посылка задержалась на четыре дня. Мы сменили службу доставки, такого больше быть не должно.»', 'сейчас', `<div class="r g8" style="margin-top:12px">${pb('Отправить', 1)}${pb('Изменить')}</div>`)}
${push('Сцена 1 готова', 'Ролик для ярмарки. Сцена 2 ещё рисуется.', '1 мин')}
${push('Лена позвала вас', '«Ира, глянь надписи на коробке» в чате «Подарочные наборы»', '32 мин')}
${push('Цены на глазурь: сбой', 'Лупа не может войти в почту. Войдите, и она догонит два запуска.', '1 ч')}</div></div></div>`;

const back = (h) => `<a class="ib" href="${h}.dc.html" aria-label="Назад">${ic('chevron-left', 22)}</a>`;
const sheetM = (body, h) =>
    `<div style="position:absolute;inset:0;background:rgba(16,16,22,.4)"></div><section role="dialog" aria-label="${h}" class="col" style="position:absolute;left:0;right:0;bottom:0;background:var(--popover);border-radius:28px 28px 0 0;padding:10px 20px 30px"><span style="width:38px;height:5px;border-radius:3px;background:var(--input);align-self:center;margin-bottom:14px"></span>${body}</section>`;
const will = (i, t, d) =>
    `<li class="r top g12"><span class="r" style="width:40px;height:40px;border-radius:12px;background:var(--accent);justify-content:center;flex:none">${ic(i, 19)}</span><span class="col"><span class="b" style="font-size:15.5px">${t}</span><span class="m">${d}</span></span></li>`;
const mask = phone(
    `<header class="ph-h">${back('MLoops')}<h1 class="f1 b" style="font-size:17px">Ответы на отзывы</h1></header><div class="col g16" style="padding:12px 20px"><p class="r g8 b" style="font-size:16px"><span class="pri">${ic('circle-check', 20)}</span>Лупа включена</p><p class="m">Первый запуск завтра в 09:00</p></div>${sheetM(`<h2 style="font-size:23px;line-height:1.2;font-weight:600;letter-spacing:-.03em">Позвать вас, когда понадобится решение?</h2><p class="m" style="margin-top:8px;font-size:15.5px">Эта лупа не отправляет ответы без вашего «да». Без уведомлений они будут ждать во «Входящих».</p><ul class="col g16" style="margin:22px 0 24px">${will('inbox', 'Когда нужно «да»', 'Ответить можно прямо из уведомления')}${will('triangle-alert', 'Когда лупа сломалась', 'С объяснением, что починить')}${will('moon', 'Ночью молчим', 'С 21:00 до 08:00, можно поменять')}</ul><div class="col g8">${btn('Включить уведомления', 'p block')}${btn('Не сейчас', 'block q')}</div>`, 'Включить уведомления')}`,
);

const olm = (t, w, on) =>
    `<button class="r g12" style="min-height:46px;padding:0 12px;border-radius:12px;width:100%;font-size:15.5px;${on ? 'background:var(--accent);font-weight:500' : ''}"><span class="f1 el">${t}</span><span class="s m num" style="font-weight:400">${w}</span></button>`;
const mlong = phone(
    `<header class="ph-h">${back('MHome')}<div class="col f1"><h1 class="b el" style="font-size:16px">Тексты каталога</h1><span class="s m">214 сообщений</span></div>${ib('list-tree', 'Оглавление')}</header><div class="col g12" style="padding:8px 16px"><div class="me" style="max-width:310px">Опиши вазу «Север» для каталога, до 50 слов.</div><div class="prose"><p>Высокая ваза с узким горлом. Матовая глазурь цвета зимнего моря ложится неровно, поэтому у каждой свой рисунок.</p></div></div>${sheetM(`<div class="r g8"><div class="fld f1" style="height:46px;border-radius:14px">${ic('search', 17)}<span class="f1 m">Найти в этом чате</span></div>${ib('x', 'Закрыть')}</div><div class="lbl" style="padding:0 12px;margin-top:12px"><h2>Закреплено</h2></div>${olm('Правила описаний: до 50 слов', '18 дек')}<div class="lbl" style="padding:0 12px;margin-top:8px"><h2>Мои вопросы</h2><span class="num">64</span></div>${olm('Опиши кружку «Туман»', '19 дек')}${olm('Сделай короче', '22 дек')}${olm('Опиши синюю тарелку', '22 дек')}${olm('Опиши вазу «Север»', '10:31', 1)}${olm('Короткая версия для ценника', '10:33')}<div class="r g8" style="margin-top:16px"><a class="btn f1" href="Export.dc.html">${ic('copy', 16)}Скопировать</a>${btn('К новому', 'p f1', 'arrow-down')}</div>`, 'Оглавление')}`,
);

const mdoc = phone(
    `<header class="ph-h">${back('MHome')}<div class="col f1"><h1 class="b el" style="font-size:16px">Предложение для «Маяка»</h1><span class="s m">PDF, 2 страницы, 1,4 МБ</span></div>${ib('ellipsis', 'Ещё')}</header><div class="f1 r top" style="background:var(--muted);justify-content:center;overflow:hidden;padding-top:16px"><div style="width:350px;height:495px;flex:none"><div style="transform:scale(.6917);transform-origin:0 0;width:506px">${offer}</div></div></div><div class="col g12" style="padding:14px 16px 30px"><div class="r sb"><p class="r g8"><span class="okc">${ic('circle-check', 17)}</span>Проверено</p><span class="r"><button class="ib" aria-label="Предыдущая страница">${ic('chevron-left')}</button><span class="num">1 из 2</span><button class="ib" aria-label="Следующая страница">${ic('chevron-right')}</button></span></div><div class="r g8">${btn('Отправить', 'p f1', 'send')}${btn('Скачать', 'f1', 'download')}</div><p class="s m">Отправится файл, а не ссылка. Получателю не нужен аккаунт.</p></div>`,
);

export const docs = {
    id: 'docs',
    name: '10. Документы, ключи, пуши',
    screens: [
        { id: 'FileRead', title: 'Чтение Excel, PDF и Word', html: fileRead },
        { id: 'DocPdf', title: 'Создание PDF и Word', html: docPdf },
        { id: 'SheetGen', title: 'Создание Excel', html: sheetGen },
        { id: 'Export', title: 'Копирование в Word и скачивание', html: exportD },
        { id: 'LongChat', title: 'Длинный чат: оглавление и очередь', html: longChat },
        { id: 'Meaning', title: 'Поиск по смыслу', html: meaning },
        { id: 'Keys', title: 'Свои ключи (BYOK)', html: keys },
        { id: 'Notify', title: 'Уведомления и пуши', html: notify },
        { id: 'Access', title: 'Enter, направление письма, доступность', html: access },
        { id: 'MPush', title: 'Пуши на заблокированном экране', html: mpush, phone: 1 },
        { id: 'MAsk', title: 'Когда просим включить пуши', html: mask, phone: 1 },
        { id: 'MLong', title: 'Оглавление чата', html: mlong, phone: 1 },
        { id: 'MDoc', title: 'Готовый PDF', html: mdoc, phone: 1 },
    ],
};
