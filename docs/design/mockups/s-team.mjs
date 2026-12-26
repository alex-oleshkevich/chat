import * as L from './lib.mjs';
import { table } from './s-chat.mjs';
const { ic, ib, btn, go, tag, av, seg, sw, desk, bare, bar, comp, receipt, meter, img, fld } = L;

const say = (l, c, who, t, body, extra = '') =>
    `<div class="r top g12">${av(l, c)}<div class="col g4 f1"><div class="r g8"><span class="b">${who}</span><span class="s m num">${t}</span>${extra}</div>${body}</div></div>`;
const p = (t) => `<p style="font-size:15.5px;line-height:1.55;max-width:66ch">${t}</p>`;
const roomBar = bar(
    'Подарочные наборы',
    `<span class="r" style="gap:0">${av('И', 'i')}<span style="margin-left:-7px;border-radius:50%;box-shadow:0 0 0 2px var(--background)">${av('М')}</span><span style="margin-left:-7px;border-radius:50%;box-shadow:0 0 0 2px var(--background)">${av('Л', 'l')}</span></span><span class="s m">Лена и Марк здесь</span>`,
    `${go('Share', 'Пригласить', 'sm', 'user-plus')}${ib('ellipsis', 'Ещё')}`,
    'Весенняя ярмарка',
);
const draft = `<section class="card col g12" style="padding:14px 16px;margin-left:40px;max-width:640px;background:var(--muted);box-shadow:none" aria-label="Личный черновик"><div class="r sb"><span class="r g8 b">${ic('eye-off', 16)}Видите только вы</span><span class="s m">из вашей почты</span></div><p style="font-size:15px">Типография ответила 19 декабря: 200 наклеек по 0,90 zł, готовы за 4 рабочих дня.</p><div class="r g8">${btn('Показать всем', 'sm p')}${btn('Изменить', 'sm', 'pencil')}${btn('Не показывать', 'sm')}<span class="s m num" style="margin-left:auto">$0,02, платит мастерская</span></div></section>`;
const roomSide = `<aside class="col g24 panel" style="width:316px;padding:20px 22px"><div class="col g8"><h2 class="b">Кто здесь</h2>${[
    ['И', 'i', 'Ира', 'это вы'],
    ['М', '', 'Марк', 'владелец'],
    ['Л', 'l', 'Лена', 'печатает…'],
]
    .map(
        ([l, c, n, r]) =>
            `<div class="r g8">${av(l, `${c} x`)}<span class="f1">${n}</span><span class="s m">${r}</span></div>`,
    )
    .join(
        '',
    )}<div class="r g8">${av('ai', 'ai x')}<span class="f1">Claude Opus 5.6</span><span class="s m">ответит на @Claude</span></div></div>
<div class="col g8"><h2 class="b">Что чат знает обо мне</h2><p>Ничего личного. Ваша память и почта сюда не попадают, пока вы сами не покажете.</p><div class="r sb"><span>Имя и роль</span>${sw(1, 'Показывать имя и роль')}</div><div class="r sb"><span>Мой календарь</span>${sw(0, 'Показывать календарь')}</div></div>
<div class="col g8"><div class="r sb"><h2 class="b">Платит мастерская</h2><span class="num">$1,12</span></div>${meter(22)}<p class="s m">Лимит этого чата $5 в месяц. Больше всего потратил Марк, $0,61.</p></div>
<div class="col g8"><h2 class="b">Решили</h2><ul class="col g8"><li class="r top g8"><span class="okc">${ic('check', 16)}</span>Два размера наборов</li><li class="r top g8"><span class="okc">${ic('check', 16)}</span>Коробки берём чёрные</li></ul></div></aside>`;
const room = desk(
    'room',
    `${roomBar}<div class="r f1" style="align-items:stretch;min-height:0"><section class="col f1" style="padding:12px 28px 18px 24px"><div class="col g16 f1" style="overflow:hidden">
${say('М', '', 'Марк', '09:02', p('Предлагаю три размера: одна кружка, две кружки, сервиз на четверых.'))}
${say('Л', 'l', 'Лена', '09:12', p('Давайте два размера, а не три. Сервизы на ярмарке почти не берут.'))}
${say('М', '', 'Марк', '09:15', p('<span class="pri b">@Claude</span> посчитай цену двух наборов, если коробка 6 zł, а кружка 45 zł'))}
${say(
    'ai',
    'ai',
    'Claude Opus 5.6',
    '09:15',
    `<div class="col g8">${p('Набор с одной кружкой обходится в 51 zł, с двумя в 96 zł. С вашей обычной наценкой 40% получается 71 и 134 zł.')}${receipt(
        {
            items: [
                ['user', 'Позвал Марк'],
                ['wallet', '$0,03, платит мастерская'],
            ],
        },
    )}</div>`,
)}
<button class="r g8 card" style="margin-left:40px;padding:10px 14px;align-self:flex-start"><span class="pri">${ic('git-branch', 16)}</span><span><b>Ветка Лены:</b> надписи на коробке</span><span class="tag a">итог готов</span></button>
${say('И', 'i', 'Ира', '09:20', p('<span class="pri b">@Claude</span> посмотри в моей почте, что ответила типография про наклейки'))}${draft}</div>
<div class="col g6" style="padding-top:14px"><span class="s m">Лена печатает…</span>${comp('Напишите всем. Чтобы ответил ИИ, поставьте @', 'людям бесплатно', { plug: 'Мои подключения', model: false })}</div></section>${roomSide}</div>`,
);

const opt = (on, t, d, x = '') =>
    `<button class="r top g12" style="padding:12px 14px;width:100%;border-radius:10px;${on ? 'background:var(--accent)' : ''}"><span style="width:18px;height:18px;border-radius:50%;border:${on ? '5px solid var(--brand)' : '1.5px solid var(--muted-foreground)'};margin-top:1px;flex:none;background:var(--card)"></span><span class="col f1"><span class="b">${t}</span><span class="s m">${d}</span></span>${x}</button>`;
const person = (l, c, n, e, r) =>
    r === 'Владелец'
        ? `<div class="r g12" style="padding:9px 0">${av(l, c)}<span class="col f1"><span class="b">${n}</span><span class="s m">${e}</span></span><span class="m" style="padding-right:10px">${r}</span></div>`
        : `<div class="r g12" style="padding:9px 0">${av(l, c)}<span class="col f1"><span class="b">${n}</span><span class="s m">${e}</span></span><button class="btn sm">${r}${ic('chevron-down', 13)}</button></div>`;
const share = desk(
    'chat',
    `${bar('План подготовки', '', '', 'Весенняя ярмарка')}<div style="padding:24px 40px;opacity:.5;max-width:760px">${table}</div>`,
).replace(
    '</main></div>',
    `</main><div class="ov"></div><div class="pop r" role="dialog" aria-label="Поделиться чатом" style="left:300px;top:84px;width:880px;align-items:stretch;overflow:hidden"><section class="col g24" style="width:500px;padding:24px 26px"><div class="r sb"><h2 class="h2">Поделиться чатом</h2></div><div class="col g8"><div class="r g8">${fld('Имя или почта', 'user-plus')}${btn('Пригласить', 'p')}</div><div class="list col">${person('М', '', 'Марк', 'платит за мастерскую', 'Владелец')}${person('Л', 'l', 'Лена', 'в мастерской', 'Участник')}${person('П', 'k', 'Павел, поставщик', 'гость без аккаунта, до 31 декабря', 'Читает и пишет')}</div></div>
<div class="col g8"><h3 class="b">По ссылке</h3><div class="col g4">${opt(0, 'Закрыта', 'Открыть могут только люди выше')}${opt(1, 'Только копия', 'Увидит чат как сейчас, без новых сообщений')}${opt(0, 'Можно отвечать и согласовать', 'Ответы попадут сюда, платит мастерская, лимит $1 на гостя')}</div></div></section>
<aside class="col g16 f1" style="background:var(--muted);padding:24px 26px"><div class="r sb"><h3 class="h2">Что увидит гость</h3>${ib('x', 'Закрыть')}</div><ul class="col g12"><li class="r top g8"><span class="okc">${ic('check')}</span><span>2 сообщения, без новых</span></li><li class="r top g8"><span class="okc">${ic('check')}</span><span>Страница ярмарки с выделенным отрывком</span></li><li class="r top g8"><span class="badc">${ic('eye-off')}</span><span>«Остатки, декабрь.xlsx» не откроется: файл виден только мастерской. <button class="pri b">Приложить копию</button></span></li><li class="r top g8"><span class="badc">${ic('eye-off')}</span><span>Факты из памяти и чеки скрыты</span></li></ul>
<div class="col g8" style="margin-top:auto"><div class="fld"><span class="f1 el m">chat.glina.example/s/7Kd2…</span>${ic('copy', 16)}</div><div class="r g8">${btn('Действует 30 дней', 'sm')}${btn('Открыть как гость', 'sm', 'eye')}</div><p class="s m">Закрыть ссылку можно в любой момент, она перестанет работать сразу.</p>${btn('Готово', 'p block')}</div></aside></div></div>`,
);

const guest =
    bare(`<main class="col f1"><header class="bar" style="padding:0 32px"><span class="r g8 f1">${L.logo}<span class="b">Мастерская «Глина»</span></span><span class="s m">Вы вошли как Павел, гость до 31 декабря</span>${btn('Выйти', 'sm')}</header><div class="r f1 top" style="justify-content:center;gap:56px;padding:36px 32px"><article class="col g24" style="width:660px"><div><h1 class="h1">Заказ глазури и глины</h1><p class="m">Ира просит проверить количество и подтвердить до 30 декабря</p></div><table class="t card"><thead><tr><th scope="col" style="width:46%">Материал</th><th scope="col" class="n" style="width:18%">Вес</th><th scope="col" class="n" style="width:18%">Цена</th><th scope="col" class="n" style="width:18%">Сумма</th></tr></thead><tbody><tr><th scope="row">Глазурь белая</th><td class="n">12 кг</td><td class="n">36 zł</td><td class="n">432 zł</td></tr><tr><th scope="row">Глина с шамотом</th><td class="n">10 кг</td><td class="n">9 zł</td><td class="n">90 zł</td></tr></tbody><tfoot><tr><th scope="row" class="b" style="color:var(--foreground)">Всего</th><td class="n b">22 кг</td><td class="n"><br></td><td class="n b">522 zł</td></tr></tfoot></table>
<div class="col g16">${say('И', 'i', 'Ира', 'вчера', p('Павел, глина та же, что в октябре? И подтвердите бесплатную доставку, пожалуйста.'))}${say('П', 'k', 'Павел', '10:05', p('Да, та же. Доставка бесплатная, привезём 8 января.'))}</div><div class="comp"><div class="ph">Написать Ире…</div><div class="r sb" style="margin:0"><span class="s m">Ответ увидят Ира и Марк</span><button class="send" aria-label="Отправить">${ic('arrow-up', 18)}</button></div></div></article>
<aside class="col g24" style="width:300px"><div class="col g12"><h2 class="h2">Подтвердить заказ</h2><p>22 кг на 522 zł, доставка 8 января.</p>${btn('Подтверждаю', 'p block', 'check')}${btn('Предложить изменение', 'block')}<p class="s m">Запишется от имени Павла по его личной ссылке. Ира и Марк сразу получат уведомление, отменить можно до 30 декабря.</p></div><div class="col g8"><h2 class="b">Спросить об этом заказе</h2><p class="m">ИИ ответит только по этой странице. Осталось 9 вопросов из 10, платит мастерская.</p><div class="fld m">Например: какая фасовка?</div></div><p class="s m">Другие чаты, файлы и память мастерской вам не видны.</p></aside></div></main>`);

export const team = {
    id: 'team',
    name: '4. Вместе',
    screens: [
        { id: 'Room', title: 'Общий чат и личный черновик', html: room },
        { id: 'Share', title: 'Поделиться', html: share },
        { id: 'Guest', title: 'Страница для клиента или поставщика', html: guest },
    ],
};
