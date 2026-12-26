import * as L from './lib.mjs';
const { ic, ib, btn, go, tag, av, seg, sw, bare, bar, meter, fld, ring, phone, logo } = L;

const mySide = (pct) =>
    L.side('')
        .replace(/<a class="nav [^>]*href="Connections[\s\S]*?<\/a>/, '')
        .replace(
            /<a class="r g8" href="Usage[\s\S]*?<\/a>/,
            `<a class="r g8" href="Plan.dc.html" style="padding:4px 9px">${av('И', 'i')}<span class="b f1">Ира</span><span class="s m num">${pct ? `${pct} %` : 'свой ключ'}</span>${pct ? ring(pct) : ''}</a>`,
        );
const desk = (body, pct = 62) =>
    `<div class="app desk {{theme}}">${mySide(pct)}<main class="col sheet" style="position:relative">${body}</main></div>`;
const on = 'style="background:var(--accent);color:var(--foreground);font-weight:500"';
const menu = (items, cur, label) =>
    `<nav class="col g4" aria-label="${label}" style="width:216px;flex:none;padding:4px 14px">${items.map(([h, i, t]) => `<a class="nav" ${t === cur ? on : ''} href="${h}.dc.html">${ic(i)}${t}</a>`).join('')}</nav>`;
const mine = (cur, body, pct) =>
    desk(
        `${bar('Настройки', '', '')}<div class="r f1" style="align-items:stretch;min-height:0">${menu(
            [
                ['Plan', 'user', 'Профиль'],
                ['Plan', 'wallet', 'Тариф'],
                ['OwnKey', 'key-round', 'Свой ключ'],
                ['Memory', 'brain', 'Память'],
                ['Skills', 'square-slash', 'Умения'],
                ['Connections', 'plug', 'Подключения'],
                ['Notify', 'bell', 'Уведомления'],
            ],
            cur,
            'Настройки',
        )}<section class="col g32 f1" style="padding:8px 48px 28px 32px;overflow:hidden">${body}</section></div>`,
        pct,
    );

const share = (t, p) =>
    `<div class="col g6"><div class="r sb"><span>${t}</span><span class="num m">${p} %</span></div>${meter(p)}</div>`;
const line = (a, b, c = '') =>
    `<div class="r sb g16" style="padding:13px 0"><span class="col"><span class="b">${a}</span><span class="m s">${b}</span></span>${c}</div>`;
const facts = `<div class="list" style="max-width:640px">${line('Следующая оплата 14 января', '$20 с карты Visa, последние цифры 4242', btn('Сменить карту', 'sm'))}${line('Чеки', 'Последний от 14 декабря', btn('Все чеки', 'sm', 'receipt'))}${line('Закончить подписку', 'Тариф проработает до 14 января, чаты и файлы останутся', btn('Закончить', 'sm'))}</div>`;

const plan = mine(
    'Тариф',
    `<div class="r sb top g32"><div><h2 class="h1">Plus, $20 в месяц</h2><p class="m" style="padding-top:4px">Обновится 14 января, через 19 дней</p></div>${go('Plans', 'Сменить тариф', 'p')}</div>
<div class="col g8" style="max-width:640px"><div class="r sb"><span class="b num" style="font-size:44px;line-height:1;letter-spacing:-.03em">62 %</span><span class="m">использовано в этом месяце</span></div>${meter(62)}<p class="m">Если работать как сейчас, хватит до 11 января. Предупредим на 80 % и на 95 %.</p></div>
<div class="col g12" style="max-width:640px"><h3 class="h2">На что ушло</h3><div style="display:grid;grid-template-columns:1fr 1fr;gap:16px 40px">${share('Чаты', 31)}${share('Картинки', 17)}${share('Лупы', 11)}${share('Звук и видео', 3)}</div></div>
${facts}`,
);

const planFail = mine(
    'Тариф',
    `<div class="r g16 card" style="padding:18px 20px;max-width:760px;align-items:flex-start"><span class="badc" style="padding-top:2px">${ic('circle-alert', 20)}</span><div class="f1"><p class="b">Оплата не прошла: банк отклонил карту 4242</p><p class="m">Всё работает до 21 января. Попробуем ещё раз 17 января, или смените карту сейчас.</p></div>${btn('Сменить карту', 'p sm')}</div>
<div class="r sb top g32"><div><h2 class="h1">Plus, $20 в месяц</h2><p class="m" style="padding-top:4px">Ждёт оплаты, без неё закончится 21 января</p></div>${go('Plans', 'Сменить тариф', '')}</div>
<div class="col g8" style="max-width:640px"><div class="r sb"><span class="b num" style="font-size:44px;line-height:1;letter-spacing:-.03em">8 %</span><span class="m">использовано в этом месяце</span></div>${meter(8)}</div>
<div class="col g8" style="max-width:640px"><h3 class="h2">Если не оплатить</h3><p>Чаты, файлы и артефакты останутся, их можно читать и скачать. Новые ответы и лупы остановятся, пока вы не выберете тариф или не добавите свой ключ.</p></div>`,
    8,
);

const col = (n, price, cur) =>
    `<th scope="col" style="width:17%;padding:20px 18px;vertical-align:top;${cur ? 'background:var(--muted)' : ''}"><span class="col g4" style="font-weight:400"><span class="r g8" style="color:var(--foreground)"><span class="b" style="font-size:16px">${n}</span>${cur ? tag('сейчас', 'a') : ''}</span><span style="color:var(--foreground)"><span class="num b" style="font-size:30px;letter-spacing:-.03em">$${price}</span> <span class="m">в месяц</span></span></span></th>`;
const tr = (t, cells, d = '') =>
    `<tr><th scope="row" style="padding:15px 18px 15px 0"><span class="col"><span class="b">${t}</span>${d ? `<span class="s m" style="font-weight:400">${d}</span>` : ''}</span></th>${cells.map((c, i) => `<td class="num" style="padding:15px 18px;${i === 1 ? 'background:var(--muted)' : ''}">${c}</td>`).join('')}</tr>`;
const yes = `<span aria-label="есть">${ic('check', 17)}</span>`;
const plans = desk(
    `${bar('Выбор тарифа', '', ib('x', 'Закрыть'))}<section class="col g24 f1" style="padding:8px 48px 28px 32px;overflow:hidden"><div style="max-width:640px"><h2 class="h1">Сколько вам нужно работать</h2><p class="m" style="padding-top:6px">Все модели и все функции есть в каждом тарифе. Разница только в объёме.</p></div>
<table class="t" style="table-layout:fixed;width:100%"><thead><tr><th scope="col" style="width:32%"><span class="sk"></span></th>${col('Start', 10)}${col('Plus', 20, 1)}${col('Pro', 50)}${col('Max', 100)}</tr></thead><tbody>
${tr('Ответов в месяц', ['около 400', 'около 900', 'около 2 500', 'около 5 500'], 'Если только переписываться с Claude Sonnet 5.6')}
${tr('Или картинок', ['около 100', 'около 220', 'около 620', 'около 1 370'], 'Объём общий: можно мешать в любых долях')}
${tr('Место для файлов', ['5 ГБ', '20 ГБ', '50 ГБ', '100 ГБ'])}
${tr('Луп одновременно', ['3', '10', '30', '100'])}
${tr('Совместные чаты, артефакты, умения', [yes, yes, yes, yes])}
<tr><td style="padding:18px 0"></td><td style="padding:18px">${btn('Перейти', '')}</td><td style="padding:18px;background:var(--muted)" class="m">Ваш тариф</td><td style="padding:18px">${go('Pay', 'Перейти', 'p')}</td><td style="padding:18px">${btn('Перейти', '')}</td></tr></tbody></table>
<div class="r g16" style="border-top:1px solid var(--border);padding-top:20px;margin-top:auto"><span class="pri">${ic('key-round', 20)}</span><div class="f1"><p class="b">Есть свой ключ OpenRouter, OpenAI, Anthropic, DeepSeek или xAI?</p><p class="m">Тогда тариф не нужен: сервис бесплатный, а за модели вы платите их владельцу напрямую.</p></div>${go('OwnKey', 'Добавить ключ')}</div></section>`,
);

const pay = desk(
    `${bar('Выбор тарифа', '', '')}<div class="ov" style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center"><section class="pop" aria-label="Оплата" style="display:grid;grid-template-columns:340px 420px;padding:0;overflow:hidden;border-radius:20px;width:760px"><div class="col g24" style="background:var(--muted);padding:32px"><div><h2 class="h2">Переход на Pro</h2><p class="m" style="padding-top:4px">С сегодняшнего дня</p></div><div class="col g12"><div class="r sb"><span>Pro, месяц</span><span class="num">$50,00</span></div><div class="r sb"><span>Остаток Plus за 19 дней</span><span class="num">−$12,26</span></div><div class="r sb"><span>НДС 23 %, Польша</span><span class="num">$8,68</span></div><div class="r sb b" style="border-top:1px solid var(--border);padding-top:12px;font-size:16px"><span>Сегодня</span><span class="num">$46,42</span></div></div><p class="s m" style="margin-top:auto">Дальше $61,50 с налогом каждый месяц, 26-го числа. Закончить можно в любой день.</p></div>
<div class="col g16" style="padding:32px"><div class="r sb"><h2 class="h2">Оплата</h2>${ib('x', 'Закрыть')}</div><div class="col g6"><span class="b">Номер карты</span>${fld('4242 4242 4242 4242', 'credit-card')}</div><div class="r g12"><div class="col g6 f1"><span class="b">До</span>${fld('09 / 28')}</div><div class="col g6 f1"><span class="b">Код</span>${fld('•••')}</div></div><div class="col g6"><span class="b">Имя на карте</span>${fld('IRYNA HLYNA')}</div>${btn('Оплатить $46,42', 'p')}<p class="s m">Платёж принимает Paddle, он же пришлёт чек и посчитает налог. Номер карты к нам не попадает.</p></div></section></div>`,
).replace('<section class="pop"', '<section class="card" ');

const prov = (n, d, state, right) =>
    `<div class="r g16" style="padding:14px 0"><span class="r" style="width:38px;height:38px;border-radius:10px;background:var(--muted);justify-content:center" aria-hidden="true"><b>${n[0]}</b></span><span class="col f1"><span class="b">${n}</span><span class="s ${state === 'bad' ? 'badc' : 'm'}">${d}</span></span>${right}</div>`;
const ownKey = mine(
    'Свой ключ',
    `<div class="r sb top g32"><div style="max-width:600px"><h2 class="h1">Свой ключ</h2><p class="m" style="padding-top:6px">Сервис бесплатный, а за модели вы платите их владельцу по его ценам. Ключ хранится зашифрованным, показать его ещё раз не сможем даже вам.</p></div><div class="r g12" style="padding-top:8px"><span>Работать на своих ключах</span>${sw(1, 'Работать на своих ключах')}</div></div>
<div class="list" style="max-width:760px">${prov('OpenRouter', 'Ключ …c41f, работает, 212 моделей', '', btn('Заменить', 'sm') + btn('Удалить', 'sm bad'))}${prov('OpenAI', 'Ключ …e2b8 не подошёл: у провайдера кончились деньги', 'bad', btn('Проверить снова', 'sm') + btn('Заменить', 'sm'))}
<div class="col g12" style="padding:16px 0"><div class="r g16"><span class="r" style="width:38px;height:38px;border-radius:10px;background:var(--muted);justify-content:center"><b>A</b></span><span class="col f1"><span class="b">Anthropic</span><span class="s m">Ключ начинается с sk-ant-, его создают на platform.claude.com</span></span></div><div class="r g8" style="padding-left:54px"><div class="f1">${fld('Вставьте ключ', 'key-round')}</div>${btn('Проверить и сохранить', 'p')}</div></div>
${prov('DeepSeek', 'Не добавлен', '', btn('Добавить', 'sm'))}${prov('xAI', 'Не добавлен', '', btn('Добавить', 'sm'))}</div>
<div class="r sb g32" style="max-width:760px;border-top:1px solid var(--border);padding-top:20px"><div><p class="b">Останавливать, если за месяц ушло больше</p><p class="s m">Чтобы забытая лупа не потратила лишнего у провайдера</p></div><div style="width:140px">${fld('$30')}</div></div>`,
    0,
);

const blocked = (small) =>
    `<section class="card col g12" aria-label="Тариф закончился" style="padding:${small ? '16px' : '20px 22px'};box-shadow:0 0 0 1px var(--border),0 12px 32px -12px rgb(20 20 30 / 18%);background:var(--card)"><div><h2 class="b" style="font-size:16px">Тариф на этот месяц закончился</h2><p class="m" style="padding-top:2px">Вопрос сохранён и уйдёт сам, как только появится объём. Читать, искать и скачивать можно как обычно.</p></div><div class="${small ? 'col' : 'r'} g8">${go('Plans', 'Перейти на Pro', 'p')}${go('OwnKey', 'Поставить свой ключ')}${small ? '' : '<span class="m s" style="margin-left:auto">Обновится 14 января</span>'}</div></section>`;
const limitChat = desk(
    `${bar('План подготовки', '', ib('share-2', 'Поделиться') + ib('ellipsis', 'Ещё'), 'Весенняя ярмарка')}<div class="col f1" style="align-items:center;min-height:0"><div class="col g24 f1" style="width:720px;padding-top:28px"><div class="me">Сколько наборов взять на ярмарку, если в прошлом году продали 140 за два дня?</div><div class="col g12" style="font-size:15.5px;line-height:1.65"><p>Берите 180. В прошлом году наборы закончились в воскресенье к двум часам дня, то есть спрос был выше 140.</p><p>Разложите так: 110 на субботу, 70 на воскресенье. Если к вечеру субботы останется больше 30, на воскресенье можно сделать скидку на пару наборов.</p></div><div class="me" style="opacity:.65">Составь список, что докупить для 180 наборов</div><p class="s m" style="text-align:right;margin-top:-16px">Ждёт, ответа ещё не было</p></div><div style="width:720px;padding-bottom:28px">${blocked()}</div></div>`,
    100,
);

const adm = (cur, title, right, body) =>
    `<div class="app desk {{theme}}"><nav class="side" aria-label="Админка"><div class="r g8" style="padding:4px 4px 12px">${logo.replace('Гл', 'Ch')}<span class="b">Админка</span></div><div class="col g2">${[
        ['AProfit', 'chart-column', 'Обзор'],
        ['APerson', 'users', 'Люди'],
        ['APlans', 'wallet', 'Тарифы'],
        ['AProfit', 'chart-no-axes-column', 'Прибыль'],
        ['Models', 'sparkles', 'Модели'],
        ['Connections', 'plug', 'Сервисы'],
        ['APerson', 'shield', 'Сотрудники'],
    ]
        .map(
            ([h, i, t]) =>
                `<a class="nav ${t === cur ? 'on' : ''}" href="${h}.dc.html">${ic(i)}<span class="el">${t}</span></a>`,
        )
        .join('')}</div><div class="f1"></div><div class="r g8" style="padding:4px 9px">${av('А')}<span class="b f1">Алекс</span>${ib('log-out', 'Выйти')}</div></nav><main class="col sheet">${bar(title, '', right)}<section class="col g24 f1" style="padding:8px 28px 24px 24px;overflow:hidden">${body}</section></main></div>`;

const inp = (v, w = 92) => `<div style="width:${w}px;margin-left:auto" class="num">${fld(v)}</div>`;
const prow = (n, price, inside, files, loops, people, full, half) =>
    `<tr><th scope="row" class="b">${n}</th><td class="n">${inp(price)}</td><td class="n">${inp(inside)}</td><td class="n">${inp(files)}</td><td class="n">${inp(loops, 72)}</td><td class="n num">${people}</td><td class="n num">${half} %</td><td class="n num">${full} %</td></tr>`;
const aplans = adm(
    'Тарифы',
    'Тарифы',
    btn('Отменить', 'sm') + btn('Сохранить', 'sm p'),
    `<table class="t card"><thead><tr><th scope="col" style="width:12%">Тариф</th><th scope="col" class="n">Цена, $</th><th scope="col" class="n">Моделей внутри, $</th><th scope="col" class="n">Файлы, ГБ</th><th scope="col" class="n">Лупы</th><th scope="col" class="n">Людей</th><th scope="col" class="n">Прибыль, если потратят половину</th><th scope="col" class="n">Если потратят всё</th></tr></thead><tbody>${prow('Start', '10', '4', '5', '3', 28, 48, 69)}${prow('Plus', '20', '9', '20', '10', 22, 45, 69)}${prow('Pro', '50', '25', '50', '30', 11, 41, 68)}${prow('Max', '100', '55', '100', '100', 3, 36, 65)}</tbody></table>
<p class="m" style="max-width:760px">Прибыль посчитана после комиссии Paddle (5 % и $0,50) и OpenRouter (5,5 %). Новая цена действует для новых подписок, у остальных останется прежняя, пока вы не решите иначе. Новый объём действует сразу для всех.</p>
<div style="display:grid;grid-template-columns:1fr 1fr;gap:20px"><section class="card col g16" style="padding:20px 22px"><h2 class="h2">Проба для новых</h2><div class="r sb"><span>Моделей на человека, один раз</span>${inp('$0,30')}</div><div class="r sb"><span>Доступные модели</span><button class="btn sm">Все, кроме видео ${ic('chevron-down', 13)}</button></div><div class="r sb"><span>Пускать без тарифа и ключа после пробы</span>${sw(0, 'Пускать без тарифа')}</div></section>
<section class="card col g16" style="padding:20px 22px"><h2 class="h2">Свой ключ</h2><div class="r sb"><span>Разрешить всем</span>${sw(1, 'Разрешить всем')}</div><div class="r sb"><span>Плата за работу на своём ключе</span>${inp('$0')}</div><div class="r sb"><span>Файлы, ГБ</span>${inp('5')}</div></section></div>`,
);

const aperson = adm(
    'Люди',
    'Ира Глина',
    btn('Закрыть доступ', 'sm bad'),
    `<p class="m">ira@glina.example, с нами с 3 ноября, последний вход сегодня в 10:44</p>
<div style="display:grid;grid-template-columns:1.25fr 1fr;gap:20px"><section class="card col g16" style="padding:20px 22px"><div class="r sb"><h2 class="h2">Plus, $20</h2>${tag('оплачен до 14 января', 'ok', 'check')}</div><div class="col g8"><div class="r sb"><span>Потрачено на модели</span><span class="num b">$5,58 из $9,00</span></div>${meter(62)}</div><div class="r sb"><span>Осталось нам после комиссий</span><span class="num b">$12,61</span></div><div class="r g8 wrap" style="border-top:1px solid var(--border);padding-top:16px">${btn('Сменить тариф', 'sm')}${btn('Вернуть деньги', 'sm')}${btn('Открыть в Paddle', 'sm', 'external-link')}</div></section>
<section class="card col g16" style="padding:20px 22px"><h2 class="h2">Добавить объём</h2><div class="r g12"><div class="col g6" style="width:120px"><span class="b">Сколько, $</span>${fld('3')}</div><div class="col g6 f1"><span class="b">Почему</span>${fld('Сбой 20 декабря, извинились')}</div></div><p class="s m">Действует до обновления тарифа 14 января. Человек увидит, что объёма стало больше, сумму не увидит.</p>${btn('Добавить $3', 'p sm')}</section></div>
<div class="col g8"><h2 class="h2">Расход в декабре</h2><table class="t card"><thead><tr><th scope="col" style="width:34%">На что</th><th scope="col">Модель</th><th scope="col" class="n">Запросов</th><th scope="col" class="n">Цена</th></tr></thead><tbody>${[
        ['Чаты', 'Claude Sonnet 5.6', '241', '$2,79'],
        ['Картинки', 'GPT Image 2.6 Flare', '14', '$1,53'],
        ['Лупы', 'Claude Sonnet 5.6', '52', '$0,99'],
        ['Расшифровка речи', 'Scribe v3', '3', '$0,27'],
    ]
        .map(
            ([a, b, c, d]) =>
                `<tr><th scope="row" class="b">${a}</th><td>${b}</td><td class="n num">${c}</td><td class="n num">${d}</td></tr>`,
        )
        .join('')}</tbody></table></div>
<div class="col g4"><h2 class="h2">История</h2><div class="list">${[
        ['14 декабря', 'Оплата $20, Paddle'],
        ['14 ноября', 'Перешла со Start на Plus'],
        ['5 ноября', 'Проба закончилась, выбрала Start'],
    ]
        .map(([a, b]) => `<div class="r g16" style="padding:9px 0"><span class="m" style="width:110px">${a}</span><span>${b}</span></div>`)
        .join('')}</div></div>`,
);

const income = [30, 10, 50, 40, 20, 80, 70, 40, 100, 60, 30, 90, 70, 120, 50, 40, 60, 110, 90, 30, 70, 80, 60, 100, 40, 30];
const spent = [12, 14, 17, 15, 19, 16, 11, 18, 21, 20, 23, 19, 14, 12, 22, 24, 21, 25, 23, 15, 13, 26, 24, 22, 27, 13.25];
const bars = `<svg role="img" aria-label="Поступления и расход по дням, 1–26 декабря" width="100%" height="180" viewBox="0 0 1080 180" preserveAspectRatio="none">${[0, 60, 120].map((v) => `<line x1="0" x2="1080" y1="${170 - v * 1.3}" y2="${170 - v * 1.3}" stroke="var(--border)"></line>`).join('')}${income.map((v, i) => `<rect x="${i * 41.5 + 4}" y="${170 - v * 1.3}" width="15" height="${v * 1.3}" rx="3" fill="var(--brand)"></rect><rect x="${i * 41.5 + 21}" y="${170 - spent[i] * 1.3}" width="15" height="${spent[i] * 1.3}" rx="3" fill="var(--muted-foreground)" opacity=".55"></rect>`).join('')}</svg>`;
const big = (t, v, d) =>
    `<div class="col f1"><span class="m">${t}</span><span class="num b" style="font-size:30px;letter-spacing:-.03em;line-height:1.3">${v}</span><span class="s m">${d}</span></div>`;
const gain = (n, ppl, inc, fee, mod, left, pct) =>
    `<tr><th scope="row" class="b">${n}</th><td class="n num">${ppl}</td><td class="n num">${inc}</td><td class="n num">${fee}</td><td class="n num">${mod}</td><td class="n num b">${left}</td><td class="n num">${pct}</td></tr>`;
const aprofit = adm(
    'Прибыль',
    'Прибыль',
    btn('Декабрь 2026', 'sm', 'calendar') + btn('Скачать CSV', 'sm', 'download'),
    `<div class="r g32" style="padding:4px 0">${big('Осталось нам', '$952', '61 % от поступлений')}${big('Поступило', '$1 570', '64 подписки')}${big('Модели', '$507', 'с комиссией OpenRouter и пробами')}${big('Комиссия Paddle', '$111', '5 % и $0,50 с платежа')}</div>
<div class="col g8"><div class="r g16 s m"><span class="r g6"><i style="width:10px;height:10px;border-radius:3px;background:var(--brand)"></i>Поступило за день</span><span class="r g6"><i style="width:10px;height:10px;border-radius:3px;background:var(--muted-foreground);opacity:.55"></i>Ушло на модели</span></div>${bars}<div class="r sb s m"><span>1 декабря</span><span>13</span><span>26</span></div></div>
<table class="t card"><thead><tr><th scope="col" style="width:22%">Тариф</th><th scope="col" class="n">Людей</th><th scope="col" class="n">Поступило</th><th scope="col" class="n">Комиссия</th><th scope="col" class="n">Модели</th><th scope="col" class="n">Осталось</th><th scope="col" class="n">Доля</th></tr></thead><tbody>${gain('Start', 28, '$280', '$28', '$62', '$190', '68 %')}${gain('Plus', 22, '$440', '$33', '$121', '$286', '65 %')}${gain('Pro', 11, '$550', '$33', '$186', '$331', '60 %')}${gain('Max', 3, '$300', '$17', '$130', '$154', '51 %')}${gain('Проба, 41 человек', '', '$0', '$0', '$9', '−$9', '')}</tbody></table>
<div class="r g16 card" style="padding:14px 18px"><div class="f1"><p class="b">7 человек уже истратили больше 80 % тарифа</p><p class="m">Обычно такие переходят на тариф выше или ставят свой ключ.</p></div>${btn('Посмотреть', 'sm')}</div>`,
);

const login = bare(
    `<div style="margin:auto;width:392px" class="col g24"><span>${logo.replace('Гл', 'Ch')}</span><div><h1 class="h1">Войти в Chat</h1><p class="m" style="padding-top:4px">Или создать аккаунт: форма одна</p></div><button class="btn" style="height:44px;justify-content:center">Продолжить с Google</button><div class="r g12 m s"><span class="f1" style="border-top:1px solid var(--border)"></span>или по почте<span class="f1" style="border-top:1px solid var(--border)"></span></div><div class="col g6"><span class="b">Почта</span>${fld('ira@glina.example')}</div>${btn('Продолжить', 'p').replace('class="btn p"', 'class="btn p" style="height:44px;justify-content:center"')}<p class="s m">Пришлём код из шести цифр. Если у аккаунта есть пароль, можно войти и с ним.</p></div>`,
    'display:flex',
);

const mhead = (t) =>
    `<header class="r g8" style="padding:54px 14px 8px">${ib('chevron-left', 'Назад')}<h1 class="h2 f1">${t}</h1></header>`;
const mplan = phone(
    `${mhead('Тариф')}<div class="col g24 f1" style="padding:12px 20px 28px"><div><h2 class="h1">Plus, $20 в месяц</h2><p class="m">Обновится 14 января</p></div><div class="col g8"><div class="r sb"><span class="b num" style="font-size:44px;line-height:1;letter-spacing:-.03em">62 %</span><span class="m">использовано</span></div>${meter(62)}<p class="m">Если работать как сейчас, хватит до 11 января.</p></div><div class="col g16">${share('Чаты', 31)}${share('Картинки', 17)}${share('Лупы', 11)}${share('Звук и видео', 3)}</div><div class="list"><a class="r sb" href="Pay.dc.html" style="padding:15px 0"><span>Карта</span><span class="m r g4">Visa 4242 ${ic('chevron-right', 16)}</span></a><a class="r sb" href="Plan.dc.html" style="padding:15px 0"><span>Чеки</span><span class="m">${ic('chevron-right', 16)}</span></a><a class="r sb" href="OwnKey.dc.html" style="padding:15px 0"><span>Свой ключ</span><span class="m">${ic('chevron-right', 16)}</span></a></div><div style="margin-top:auto" class="col">${go('Plans', 'Сменить тариф', 'p').replace('class="btn p"', 'class="btn p" style="height:48px;justify-content:center"')}</div></div>`,
);
const mlimit = phone(
    `${mhead('План подготовки')}<div class="col g24 f1" style="padding:16px 18px 0"><p style="font-size:16px;line-height:1.6">Берите 180. В прошлом году наборы закончились в воскресенье к двум часам дня, то есть спрос был выше 140.</p><div class="me" style="opacity:.65">Составь список, что докупить для 180 наборов</div><p class="s m" style="text-align:right;margin-top:-16px">Ждёт, ответа ещё не было</p></div><div style="padding:12px 12px 30px">${blocked(1)}</div>`,
);

export const plansPage = {
    id: 'plans',
    name: '12. Тарифы, свой ключ, прибыль',
    screens: [
        { id: 'Plan', title: 'Мой тариф', html: plan },
        { id: 'Plans', title: 'Выбор тарифа', html: plans },
        { id: 'Pay', title: 'Оплата через Paddle', html: pay },
        { id: 'LimitChat', title: 'Тариф закончился посреди чата', html: limitChat },
        { id: 'OwnKey', title: 'Свой ключ вместо тарифа', html: ownKey },
        { id: 'PlanFail', title: 'Оплата не прошла', html: planFail },
        { id: 'APlans', title: 'Админка: настройка тарифов', html: aplans },
        { id: 'APerson', title: 'Админка: тариф человека', html: aperson },
        { id: 'AProfit', title: 'Админка: прибыль', html: aprofit },
        { id: 'LoginClerk', title: 'Вход через Clerk', html: login },
        { id: 'MPlan', title: 'Мой тариф, телефон', html: mplan, phone: 1 },
        { id: 'MLimit', title: 'Тариф закончился, телефон', html: mlimit, phone: 1 },
    ],
};
