import * as L from './lib.mjs';
const { ic, ib, btn, go, tag, av, seg, sw, desk, bar, comp, receipt, meter, fld } = L;

const st = {
    done: tag('Сделано', 'ok', 'check'),
    same: tag('Без изменений'),
    part: tag('Частично', 'a', 'circle-dashed'),
    need: tag('Нужны вы', 'need'),
    fail: tag('Сбой', 'bad', 'triangle-alert'),
    pause: tag('Пауза', '', 'pause'),
};
const dots = (s) =>
    `<span class="r g4" role="img" aria-label="Последние запуски">${[...s].map((c) => `<span style="width:6px;height:20px;border-radius:3px;background:${{ d: 'var(--brand-mid)', s: 'var(--accent)', f: 'var(--bad)', n: 'var(--attn-solid)', p: 'var(--brand)' }[c]}"></span>`).join('')}</span>`;
const lr = (t, d, when, hist, s, cost, who) =>
    `<tr><th scope="row"><a href="LoopRun.dc.html" class="col"><span class="b">${t}</span><span class="s m" style="font-weight:400">${d}</span></a></th><td>${when}</td><td>${dots(hist)}</td><td>${st[s]}</td><td class="n">${cost}</td><td>${who}</td></tr>`;
const loops = desk(
    'loops',
    `${bar('Лупы', '<span class="m">задачи, которые повторяются сами</span>', go('LoopNew', 'Новая лупа', 'sm p', 'plus'))}<div class="col g24" style="padding:12px 24px"><div class="r sb">${seg(['Все, 6', 'Мои, 3', 'Мастерской, 3'])}<span class="r g24 s"><span class="m">Декабрь: <b class="num" style="color:var(--foreground)">$2,69</b> из $8</span><span class="m">Следующий запуск завтра в 08:00</span></span></div>
<table class="t card"><thead><tr><th scope="col" style="width:35%">Что делает</th><th scope="col" style="width:17%">Когда</th><th scope="col" style="width:16%">14 запусков</th><th scope="col" style="width:14%">Сейчас</th><th scope="col" class="n" style="width:9%">За месяц</th><th scope="col" style="width:9%">Чья</th></tr></thead><tbody>
${lr('Ответы на отзывы', 'Готовит черновики, отправляет после вашего «да»', 'каждый день, 09:00', 'ddsddnddsddddn', 'need', '$0,94', av('И', 'i x'))}${lr('Следить за страницей ярмарки', 'Пишет, только если изменились условия или даты', 'каждый день, 08:00', 'ssssdsssssssss', 'same', '$0,02', av('М', 'x'))}${lr('Сводка продаж за неделю', 'Собирает из магазина и таблицы остатков', 'понедельник, 08:30', 'ddddddddddddpd', 'done', '$0,51', av('М', 'x'))}${lr('Посты в Instagram', 'Три варианта с фото из библиотеки', 'вторник и пятница', 'dddddddpdddddp', 'part', '$1,04', av('Л', 'l x'))}${lr('Цены на глазурь', 'Два сбоя подряд, поэтому остановлена', 'первое число', 'ddddddddddddff', 'fail', '$0,18', av('И', 'i x'))}${lr('Напомнить про печь', 'Ждёт 6 января, мастерская закрыта', 'среда, 07:30', 'dddddddddddddd', 'pause', '$0', av('И', 'i x'))}</tbody></table>
<div style="display:grid;grid-template-columns:1fr 1fr;gap:16px"><div class="card r top g12" style="padding:16px 18px"><span class="badc">${ic('triangle-alert', 19)}</span><div class="col g8"><div><p class="b">«Цены на глазурь» не может войти в почту</p><p class="m">Доступ истёк 28 октября. Два запуска не сделаны, пропущенное можно догнать.</p></div><div class="r g8">${btn('Войти в почту', 'sm p')}${btn('Продолжить и догнать 2 запуска', 'sm')}</div></div></div><div class="card r top g12" style="padding:16px 18px"><span class="pri">${ic('wallet', 19)}</span><div class="col g8"><div><p class="b">«Посты в Instagram» можно удешевить</p><p class="m">Проверку дат может делать обычное правило, без модели. Это сэкономит примерно $0,30 в месяц.</p></div><div>${btn('Посмотреть правило', 'sm')}</div></div></div></div></div>`,
);

const step = (i, c, t, d, w, last) =>
    `<li class="r top g12"><span class="col" style="align-items:center;align-self:stretch"><span class="${c}">${ic(i, 19)}</span>${last ? '' : '<span style="width:1px;flex:1;background:var(--border);margin:4px 0;min-height:16px"></span>'}</span><div class="f1" style="padding-bottom:14px"><p class="b">${t}</p><p class="m">${d}</p></div><span class="s m num">${w}</span></li>`;
const loopRun = desk(
    'loops',
    `${bar('Сводка продаж за неделю', st.done, `${btn('Репетиция', 'sm', 'flask-conical')}${btn('Запустить сейчас', 'sm', 'play')}${ib('settings', 'Настройки лупы')}`, 'Лупы')}<div class="r f1" style="align-items:stretch;min-height:0"><section class="col g4" style="width:256px;flex:none;padding:4px 14px"><div class="lbl"><span>Запуски</span></div>${[
        ['21 декабря', 'done', 1],
        ['14 декабря', 'part'],
        ['7 декабря', 'done'],
        ['30 ноября', 'done'],
        ['23 ноября', 'done'],
        ['16 ноября', 'done'],
    ]
        .map(
            ([d, s, on]) =>
                `<button class="r sb" style="height:40px;padding:0 10px;border-radius:8px;${on ? 'background:var(--accent)' : ''}"><span class="${on ? 'b' : ''}">${d}</span>${st[s]}</button>`,
        )
        .join('')}</section>
<section class="col g24 f1" style="padding:8px 32px 24px 20px"><div class="col g8"><h2 class="h2">Результат от 21 декабря</h2><div class="prose"><p>Пришло 47 заказов на 3 180 zł, на 9 больше, чем неделей раньше. Лучше всего шли кружки «Туман», 21 штука. Синих тарелок осталось 18, для ярмарки нужно 30.</p></div></div>
<div class="col g12"><div><h2 class="h2">Почему это «сделано»</h2><p class="m">Статус ставит сервер по этим проверкам, а не сама модель.</p></div><ul>${step('circle-check', 'okc', 'Прочитан магазин', '47 заказов за 14–20 декабря, номера 1182–1228', '08:30:04')}${step('circle-check', 'okc', 'Прочитаны «Остатки, декабрь.xlsx»', '28 строк, файл обновлён 20 декабря', '08:30:07')}${step('circle-check', 'okc', 'Сумма сошлась', '3 180 zł в заказах и в сводке', '08:30:21')}${step('circle-check', 'okc', 'Сообщение отправлено в «Продажи»', '<button class="pri">Открыть сообщение</button>', '08:30:22', 1)}</ul></div></section>
<aside class="col g24 panel" style="width:308px;padding:22px 22px"><div class="col g8"><h2 class="b">Когда</h2><p>Каждый понедельник в 08:30 по Варшаве</p><p class="s m">Следующий запуск 28 декабря</p></div><div class="col g8"><h2 class="b">Что можно</h2><ul class="col g8"><li class="r g8"><span class="okc">${ic('check', 16)}</span>Читать магазин</li><li class="r g8"><span class="okc">${ic('check', 16)}</span>Читать одну таблицу</li><li class="r g8"><span class="okc">${ic('check', 16)}</span>Писать в чат «Продажи»</li><li class="r g8 m">${ic('x', 16)}Всё остальное</li></ul></div><div class="col g8"><div class="r sb"><h2 class="b">Расход</h2><span class="num">$0,17 за запуск</span></div>${meter(26)}<p class="s m">$0,51 из $2 в месяц. Когда лимит кончится, лупа остановится и сообщит.</p></div><div class="col g8"><h2 class="b">При сбое</h2><p>Написать Ире на телефон. После двух сбоев подряд остановиться.</p></div></aside></div>`,
);

const kv = (k, v) =>
    `<div class="r top" style="padding:12px 0"><span class="m" style="width:150px;flex:none">${k}</span><div class="f1">${v}</div><button class="pri s">Изменить</button></div>`;
const loopNew = desk(
    'loops',
    `${bar('Новая лупа', '', '', 'Лупы')}<div class="r f1" style="align-items:stretch;min-height:0"><section class="col g24 f1" style="padding:12px 36px 24px 24px"><div class="me" style="align-self:flex-start;max-width:640px;border-radius:20px">Каждый день в девять смотри новые отзывы в магазине и готовь ответы. Без моего «да» ничего не отправляй.</div>
<div><h2 class="h2">Вот что будет делать лупа</h2><div class="list" style="margin-top:6px">${kv('Что делает', 'Читает новые отзывы и пишет черновик ответа на каждый')}${kv('Когда', 'Каждый день в 09:00 по Варшаве')}${kv('Подключения', `<span class="r g8">${tag('Магазин, мастерская', '', 'store')}</span><p class="s m" style="margin-top:4px">Почта и календарь не нужны, доступа к ним не будет</p>`)}${kv('Без вопросов', 'Читать отзывы')}${kv('После «да»', 'Отправить ответ покупателю')}${kv('Когда писать вам', `<span class="r g12">Только если есть новые отзывы ${sw(1, 'Только при изменениях')}</span>`)}${kv('Лимит', '$0,10 за запуск и $2 в месяц')}</div></div><div class="r g8"><button class="btn p" disabled="disabled" style="opacity:.45">Включить</button>${btn('Отрепетировать ещё раз', '', 'flask-conical')}<span class="m s">Сначала решите, можно ли обещать доставку</span></div></section>
<aside class="col g16 panel" style="width:460px;padding:22px 24px"><div class="r sb"><h2 class="h2">Репетиция</h2>${tag('Ничего не отправлено', 'ok', 'shield-check')}</div><p class="m">Прошли тем же путём, что и настоящий запуск, но отправку перехватили.</p><div class="col g12"><div style="background:var(--card);box-shadow:var(--ring);border-radius:14px;padding:14px 16px" class="col g8"><p class="s m">Отзыв Анны, 5 из 5</p><p class="doc">Кружка чудесная, но пришла без открытки.</p><div style="border-top:1px solid var(--border);padding-top:10px" class="col g4"><p class="s b">Ушёл бы такой ответ</p><p>Анна, спасибо! За открытку извините, забыли положить. Отправим её письмом на этой неделе.</p></div></div><div style="background:var(--card);box-shadow:var(--ring);border-radius:14px;padding:14px 16px" class="col g8"><p class="s m">Отзыв Томаша, 3 из 5</p><p class="doc">Долго ехала.</p><div style="border-top:1px solid var(--border);padding-top:10px" class="col g4"><p class="s b">Ушёл бы такой ответ</p><p>Томаш, вы правы, посылка задержалась на четыре дня. Следующую отправим курьером за наш счёт.</p></div></div></div><div class="col g8"><div>${tag('Нужны вы', 'need')}</div><p>Во втором ответе лупа обещает доставку за ваш счёт.</p><div class="r g8">${btn('Запретить обещать', 'sm p')}${btn('Можно обещать', 'sm')}</div></div><div style="margin-top:auto"><div class="ln"><span class="m">Репетиция</span><span>$0,03</span></div><div class="ln t"><span>Прогноз на месяц</span><span>$0,90–1,20</span></div></div></aside></div>`,
);

const ask = (title, from, body, why, acts, on) =>
    `<article class="card col g12" style="padding:18px 20px;"><div class="col g4"><div class="r sb g12"><h2 class="h2 el">${title}</h2>${tag('Нужны вы', 'need')}</div><span class="s m">${from}</span></div>${body}<div class="r top g8 m">${ic('circle-alert', 16)}<p class="f1">${why}</p></div><div class="r g8 wrap">${acts}</div></article>`;
const old = (i, c, t, d, w) =>
    `<a href="LoopRun.dc.html" class="r g12" style="padding:11px 0"><span class="${c}">${ic(i, 18)}</span><span class="col f1"><span class="el" style="font-weight:500">${t}</span><span class="s m el">${d}</span></span><span class="s m num">${w}</span></a>`;
const inbox = desk(
    'inbox',
    `${bar('Входящие', '', `${btn('Уведомления', 'sm', 'bell')}`)}<div class="r f1 top" style="padding:12px 24px;gap:40px"><section class="col g16" style="width:720px"><h2 class="h2">Ждут вашего решения</h2>
${ask('Отправить ответ Томашу в магазине', 'Ответы на отзывы, 09:01', `<div class="doc" style="background:var(--muted);border-radius:9px;padding:12px 16px;font-size:15.5px;line-height:1.55">Томаш, вы правы, посылка задержалась на четыре дня. Мы сменили службу доставки, такого больше быть не должно.</div>`, 'Спрашиваем, потому что ответ увидят все покупатели и его нельзя отозвать.', `${btn('Отправить', 'p')}${btn('Изменить', '', 'pencil')}${btn('Не отправлять')}`, 1)}
${ask('Написать новому адресату: sklep@pracownia.example', 'Папка «Поставщики», 08:47', '<p>Запрос цены на 200 коробок. Письмо от вашего имени, без вложений.</p>', 'Спрашиваем, потому что перед этим ИИ прочитал чужую веб-страницу, а этому адресу вы ещё не писали.', `${btn('Прочитать письмо', 'p')}${btn('Отклонить')}`)}
${ask('Снова войти в почту zakaz@glina.example', 'Цены на глазурь, 1 декабря', '<p>Вход истёк 28 октября. Лупа остановлена, не сделано два запуска.</p>', 'После входа пропущенные запуски можно догнать.', `${btn('Войти в почту', 'p')}${btn('Выключить лупу')}`)}
</section><section class="col g8 f1"><h2 class="h2">Остальное</h2><div class="list">${old('film', 'pri', 'Сцена 1 готова', 'Ролик для ярмарки', '10:12')}${old('git-branch', 'pri', 'Лена вернула итог ветки', 'Подарочные наборы', '09:40')}${old('circle-check', 'okc', 'Сводка продаж готова', '47 заказов на 3 180 zł', '21 дек')}${old('at-sign', 'pri', 'Марк упомянул вас', 'План подготовки', '20 дек')}${old('wallet', 'm', 'Потрачено 25% лимита', 'сброс 1 января', '14 дек')}</div><p class="s m" style="padding-top:8px">Лупы без изменений сюда не попадают.</p><div class="tint col g8" style="margin-top:20px;padding:16px 18px;border-radius:16px"><h2 class="b">Письмо можно переслать сюда</h2><p class="m">Из него получится личный чат с вложениями. Ответ никому не уйдёт без вас.</p><div class="fld"><span class="f1 el">ira-7k2@chat.glina.example</span><button class="ib" aria-label="Скопировать адрес" style="margin-right:-8px">${ic('copy')}</button></div><p class="s m">Принимаем только письма с ваших адресов. <button class="pri">Сменить адрес</button></p></div></section></div>`,
);

export const loopsPage = {
    id: 'loops',
    name: '5. Лупы и входящие',
    screens: [
        { id: 'Loops', title: 'Все лупы', html: loops },
        { id: 'LoopNew', title: 'Новая лупа и репетиция', html: loopNew },
        { id: 'LoopRun', title: 'Запуск с доказательствами', html: loopRun },
        { id: 'Inbox', title: 'Входящие: решения', html: inbox },
    ],
};
