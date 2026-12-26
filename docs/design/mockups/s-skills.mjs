import * as L from './lib.mjs';
import { file } from './s-chat.mjs';
const { ic, ib, btn, go, tag, av, seg, sw, desk, bare, bar, comp, receipt, acts, phone, img, fld } = L;

const terms = `<a class="src" href="Main.dc.html">${ic('globe', 13)}Условия для участников</a>`;
const lab = (t, extra = '') =>
    `<span class="r sb"><span class="b">${t}</span>${extra ? `<span class="s m">${extra}</span>` : ''}</span>`;
const box = (on, t, d = '', p = '') =>
    `<button role="checkbox" aria-checked="${on ? 'true' : 'false'}" class="r g12" style="width:100%;min-height:${d ? 56 : 40}px;padding:4px 2px"><span class="r" style="width:18px;height:18px;border-radius:6px;justify-content:center;flex:none;${on ? 'background:var(--brand);color:var(--brand-foreground)' : 'box-shadow:inset 0 0 0 1.5px var(--muted-foreground)'}">${on ? ic('check', 13) : ''}</span><span class="col f1"><span class="b">${t}</span>${d ? `<span class="s m">${d}</span>` : ''}</span>${p ? `<span class="num m">${p}</span>` : ''}</button>`;
const pick = (on, t, d, p) =>
    `<button role="radio" aria-checked="${on ? 'true' : 'false'}" class="col g4 f1" style="padding:13px 16px;border-radius:14px;background:var(--card);box-shadow:${on ? '0 0 0 1.5px var(--brand)' : 'var(--ring)'}"><span class="r sb g8"><span class="b">${t}</span><span class="num ${on ? 'b' : 'm'}">${p}</span></span><span class="s m">${d}</span></button>`;
const slash = (s = 16) =>
    `<span class="r" style="width:${s * 2}px;height:${s * 2}px;border-radius:${s * 0.6}px;background:var(--accent);justify-content:center;flex:none">${ic('square-slash', s)}</span>`;

const mi = (t, d, w, on) =>
    `<button role="option" aria-selected="${on ? 'true' : 'false'}" class="r g12" style="padding:9px 12px;border-radius:12px;width:100%;${on ? 'background:var(--accent)' : ''}">${slash(16).replace('var(--accent)', on ? 'var(--card)' : 'var(--accent)')}<span class="col f1"><span class="b el">${t}</span><span class="s m el">${d}</span></span><span class="s m">${w}</span></button>`;
const need = (i, t, d) =>
    `<li class="r g8"><span class="m">${ic(i, 16)}</span><span class="f1">${t}</span><span class="s m">${d}</span></li>`;
const skillPick = desk(
    '',
    `<header class="bar"><button class="pill" style="margin-left:-10px">${ic('folder', 15)}Каталог и фото${ic('chevron-down', 13)}</button></header>
<div class="col f1" style="padding:0 40px;align-items:center"><div class="col g12" style="width:760px;margin-top:96px"><h1 style="font-size:34px;font-weight:600;letter-spacing:-.035em;line-height:1.15;text-align:center;margin-bottom:16px">Чем займёмся, Ира?</h1>
${comp('<span style="color:var(--foreground)"><span class="pri b">/</span>ка<span class="caret"></span></span>', '≈ $0,05', { web: false, plug: 'Подключения' }).replace('class="ph"', 'class="ph" style="min-height:52px;font-size:16.5px"')}
<div class="r" role="dialog" aria-label="Умения" style="align-items:stretch;background:var(--popover);border-radius:20px;box-shadow:var(--shadow);overflow:hidden"><div class="col f1" style="padding:10px"><div role="listbox" aria-label="Найденные умения" class="col g2">${mi('Карточка изделия', 'Описание, ценник и пост по фото', 'моё', 1)}${mi('Калькуляция набора', 'Цена набора с коробкой и наценкой', 'от Марка')}${mi('Краткий пересказ', 'Файл, ссылка или длинное письмо', 'готовое')}</div><div class="r sb" style="margin-top:auto;padding:12px 12px 4px"><a class="pri b" href="Skills.dc.html">Все умения, 8</a><span class="r g6 s m"><span class="kbd">↑↓</span>выбрать<span class="kbd" style="margin-left:6px">Enter</span>открыть</span></div></div>
<aside class="col g16" style="width:290px;background:var(--muted);padding:20px 22px"><div><h2 class="h2">Карточка изделия</h2><p class="m">Пишет тремя голосами: для каталога, ценника и Instagram.</p></div><div class="col g8"><h3 class="s m">Спросит</h3><ul class="col g8">${need('camera', 'Фото', 'обязательно')}${need('type', 'Название', 'обязательно')}${need('wallet', 'Цена', 'для ценника')}${need('maximize-2', 'Размеры', 'можно пропустить')}${need('list', 'Куда пойдёт текст', '')}</ul></div><div class="r sb" style="border-top:1px solid var(--border);padding-top:14px"><span class="m">Claude Opus 5.6</span><span class="num b">≈ $0,05</span></div></aside></div>
<p class="s m" style="text-align:center;margin-top:8px">Умение можно не выбирать: просто напишите задачу словами.</p></div></div>`,
);

const out = (t, n, body, wide) =>
    `<section class="card col g12" style="padding:18px 20px;${wide ? 'grid-column:1/-1' : ''}"><div class="r sb"><h2 class="b">${t}<span class="m" style="font-weight:400;margin-left:8px">${n}</span></h2><span class="r" style="margin:-6px -8px -6px 0">${ib('pencil', `Поправить: ${t}`)}${ib('copy', `Скопировать: ${t}`)}</span></div>${body}</section>`;
const runForm = (h) =>
    `<div class="col g8">${lab('Фото', 'обязательно')}<div style="position:relative">${img('mug', 'Кружка «Туман»', `width:100%;height:${h}px;border-radius:14px`)}<button class="btn sm" style="position:absolute;right:10px;bottom:10px">Заменить</button></div></div><div class="col g8">${lab('Название', 'обязательно')}${fld('Кружка «Туман»')}</div><div class="r g12"><div class="col g8 f1">${lab('Размеры')}${fld('300 мл, 9 см')}</div><div class="col g8" style="width:104px">${lab('Цена')}${fld('45 zł')}</div></div>`;
const skillRun = desk(
    'f2',
    `${bar('Кружка «Туман»', tag('Умение «Карточка изделия»', '', 'square-slash'), `${go('SkillPage', 'Что внутри', 'sm', 'eye')}${ib('ellipsis', 'Ещё')}`, 'Каталог и фото')}
<div class="r f1" style="align-items:stretch;min-height:0"><aside class="col g16 panel" style="width:320px;margin:0 0 12px 12px;padding:20px 20px" aria-label="Что дать умению">${runForm(180)}<div class="col g8"><span class="b">Куда пойдёт текст</span><div class="col">${box(1, 'Каталог')}${box(1, 'Ценник')}${box(1, 'Instagram')}</div></div><div class="col g8" style="margin-top:auto">${btn('Повторить, ≈ $0,05', 'block', 'refresh-cw')}</div></aside>
<section class="col f1" style="padding:8px 28px 18px"><div class="col g16 f1" style="max-width:760px;width:100%;margin:0 auto"><div style="display:grid;grid-template-columns:1.5fr 1fr;gap:14px">
${out('Каталог', '40 слов', '<p style="font-size:17px;line-height:1.6">Кружка на каждый день, 300 мл. Снаружи матовая глазурь, внутри гладкая, чтобы чай не оставлял следов. Стенка тонкая, ручка под три пальца. Рисунок ложится сам, поэтому ваша кружка будет немного отличаться от той, что на фото. Можно мыть в посудомойке.</p>', 1)}
${out('Instagram', 'с хештегами', '<p style="line-height:1.55">Печь открыли утром, а там туман. Ни одной одинаковой кружки. Какую заберёте?</p><p class="pri">#керамика #кружка #ручнаяработа</p>')}
${out('Ценник', '5 × 8 см', '<div class="flyer" style="background:#fff;color:#1d1d28;box-shadow:var(--ring);padding:16px 18px;border-radius:10px"><p style="font-weight:600;font-size:18px;letter-spacing:-.02em">«Туман»</p><p style="font-family:Geist,sans-serif;font-size:13px;margin-top:4px">Кружка, 300 мл. Можно в посудомойку</p><p style="font-weight:600;font-size:22px;margin-top:12px">45 zł</p></div>')}</div>
<div class="r sb">${receipt({
        items: [
            ['sparkles', 'Claude Opus 5.6'],
            ['wallet', '$0,05'],
            ['file-text', 'Правила описаний.docx'],
        ],
    })}${acts()}</div></div>
<div style="max-width:760px;width:100%;margin:0 auto">${comp('Поправьте словами. Удачную правку можно запомнить в умении', '≈ $0,02', { web: false, plug: 'Подключения' })}</div></section></div>`,
);

const ask = (i, t, d, must) =>
    `<div class="r g12" style="padding:6px 0"><span class="m">${ic(i, 17)}</span><div class="col f1"><span class="b">${t}</span><span class="s m">${d}</span></div>${must ? '<span class="s m">обязательно</span>' : sw(1, `Спрашивать: ${t}`)}</div>`;
const skillSave = desk(
    'f2',
    `${bar('Описание кружки', '', `${go('Share', 'Поделиться', 'sm', 'share-2')}${ib('ellipsis', 'Ещё')}`, 'Каталог и фото')}
<div class="r f1" style="align-items:stretch;min-height:0"><section class="col f1" style="padding:0 28px 18px"><div class="col g16 f1" style="overflow:hidden;padding-top:12px"><div class="col g8" style="align-items:flex-end"><div class="r g8" style="align-items:flex-end">${file('file-text', 'Правила описаний.docx', '2 страницы')}${img('mug', 'Кружка «Туман»', 'width:120px;height:90px;border-radius:16px')}</div><div class="me">Опиши эту кружку для каталога, ценника и Instagram. Правила в файле, цена 45 zł.</div></div>
<div class="prose"><p>Уникальная кружка ручной работы с неповторимым характером…</p></div><div class="me">Без слова «уникальный». До 50 слов, и скажи про посудомойку.</div>
<div class="prose"><p>Кружка на каждый день, 300 мл. Снаружи матовая глазурь, внутри гладкая, чтобы чай не оставлял следов. Можно мыть в посудомойке.</p></div><div class="r sb">${receipt(
        {
            items: [
                ['sparkles', 'Claude Opus 5.6'],
                ['wallet', '$0,05'],
            ],
        },
    )}${acts()}</div><p class="m">Получилось? <a class="pri b" href="SkillSave.dc.html">Сохранить как умение</a></p></div>
${comp('Спросите или поставьте задачу', '≈ $0,05', { web: false, plug: 'Подключения' })}</section>
<aside class="col panel" style="width:460px;padding:18px 24px;gap:16px" aria-label="Новое умение"><div class="col g4"><div class="r sb"><h2 class="h2">Сохранить как умение</h2>${ib('x', 'Закрыть')}</div><p class="m">Собрали из этого чата. Поправьте, если что-то не так.</p></div>
<label class="col g6"><span class="b">Название</span><input class="fld" value="Карточка изделия" style="font:inherit;color:inherit"></label>
<div class="col"><h3 class="b">Спросит каждый раз</h3><div class="list">${ask('camera', 'Фото', 'В чате была кружка «Туман»', 1)}${ask('type', 'Название', 'Предложит по фото', 1)}${ask('wallet', 'Цена', 'Без неё ценник не соберётся')}${ask('maximize-2', 'Размеры', 'Можно пропустить')}</div></div>
<div class="col g8"><div class="r sb"><h3 class="b">Запомнит ваши поправки</h3><button class="pri b s">Изменить</button></div><ul class="col g6"><li class="r g8"><span class="okc">${ic('check', 16)}</span>Без слова «уникальный»</li><li class="r g8"><span class="okc">${ic('check', 16)}</span>Каталог до 50 слов</li><li class="r g8"><span class="okc">${ic('check', 16)}</span>Сказать, можно ли в посудомойку</li></ul></div><div class="col g8"><h3 class="b">Чем пользуется</h3><div class="r sb"><span>Правила описаний.docx</span><span class="s m">читает каждый раз</span></div><div class="r sb"><span>Claude Opus 5.6</span><span class="s m num">≈ $0,05 за запуск</span></div></div>
<p class="r top g8 m">${ic('eye-off', 17)}<span class="f1">Переписка останется в этом чате. Фото станет примером для проверки, его видите только вы.</span></p>
<div class="col g12" style="margin-top:auto"><div class="r sb"><span>Кто видит</span>${seg(['Только я', 'Мастерская'])}</div><div class="r g8">${go('Skills', 'Сохранить', 'p f1')}${btn('Проверить на другом фото, ≈ $0,05')}</div></div></aside></div>`,
);

const sk = (t, d, asks, price, last, who, loop = '') =>
    `<tr><th scope="row"><a href="SkillPage.dc.html" class="r g12">${slash(16)}<span class="col f1"><span class="r g8"><span class="b">${t}</span>${loop ? tag(loop, '', 'repeat') : ''}</span><span class="s m" style="font-weight:400">${d}</span></span></a></th><td class="m">${asks}</td><td class="n">${price}</td><td>${last}</td><td>${who}</td><td class="n"><a class="btn sm" href="SkillRun.dc.html" aria-label="Запустить: ${t}">Запустить</a></td></tr>`;
const pack = (t, n) =>
    `<a class="card r sb" href="FirstSkill.dc.html" style="padding:14px 18px"><span class="b">${t}</span><span class="r g6 m">${n}${ic('chevron-right', 15)}</span></a>`;
const libSeg = `<div class="seg">${['Всё', 'Картинки', 'Видео', 'Звук', 'Документы', 'Артефакты'].map((t) => `<a href="Library.dc.html">${t}</a>`).join('')}<a class="on" aria-current="page" href="Skills.dc.html">Умения</a></div>`;
const skills = desk(
    'library',
    `${bar('Библиотека', '', `${btn('Собрать из чата', 'sm', 'message-square')}${btn('Написать самому', 'sm p', 'plus')}`)}<div class="r g12" style="padding:10px 24px 18px"><div style="width:320px">${fld('Поиск по названию и описанию', 'search')}</div>${libSeg}</div>
<div class="col g24 f1" style="padding:0 24px"><table class="t"><thead><tr><th scope="col" style="width:41%">Умение</th><th scope="col" style="width:20%">Спросит</th><th scope="col" class="n" style="width:9%">За запуск</th><th scope="col" style="width:12%">Запускали</th><th scope="col" style="width:7%">Чьё</th><th scope="col" class="n" style="width:11%"><span class="m">Действие</span></th></tr></thead><tbody>
${sk('Карточка изделия', 'Описание, ценник и пост по фото', 'фото, название', '$0,05', 'сегодня', av('И', 'i x'))}${sk('Разбор статьи', 'Три модели читают и спорят, в конце общий вывод', 'ссылку или файл', '$0,18', '19 дек', av('И', 'i x'))}${sk('Ответы на отзывы', 'Черновик на каждый новый отзыв', 'ничего', '$0,03', 'сегодня', av('И', 'i x'), 'каждый день')}${sk('Калькуляция набора', 'Цена с коробкой и наценкой 40%', 'состав набора', '$0,02', 'вчера', av('М', 'x'))}${sk('Созвон в задачи', 'Кто, что и к какому дню обещал', 'запись', '$0,11', '18 дек', av('Л', 'l x'))}${sk('Краткий пересказ', 'Файл, ссылка или длинное письмо', 'файл или ссылку', '$0,02', '17 дек', '<span class="m">готовое</span>')}${sk('Вопросы к договору', 'Что спросить до подписи', 'договор', '$0,06', '17 дек', '<span class="m">готовое</span>')}${sk('Меню на неделю', 'По фото холодильника, со списком покупок', 'фото', '$0,04', '20 дек', '<span class="m">готовое</span>')}</tbody></table>
<div class="col g12"><div class="r sb"><h2 class="h2">Готовые наборы</h2><span class="s m">Выключенное умение нигде не показывается</span></div><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:14px">${pack('Тексты и файлы', '2 из 8 включено')}${pack('Дом и учёба', '1 из 6 включено')}${pack('Свой магазин', '0 из 5 включено')}</div></div></div>`,
);

const fr = (i, t, d, r) =>
    `<div class="r g12" style="padding:12px 0"><span class="m">${ic(i, 17)}</span><span class="b" style="width:190px;flex:none">${t}</span><span class="f1 m">${d}</span><span class="s m">${r}</span>${ib('pencil', `Изменить: ${t}`)}</div>`;
const ex = (n, t, d, ok) =>
    `<div class="r g12" style="padding:9px 0">${img(n, '', 'width:44px;height:44px;border-radius:10px;flex:none')}<span class="col f1"><span class="b">${t}</span><span class="s m">${d}</span></span><span class="${ok ? 'okc' : 'att'}">${ic(ok ? 'circle-check' : 'circle-alert', 18)}</span></div>`;
const vr = (v, d, w, on) =>
    `<div class="r g12" style="padding:8px 0"><span class="b num" style="width:22px">${v}</span><span class="f1">${d}</span><span class="s m">${on ? 'сейчас' : w}</span></div>`;
const skillPage = desk(
    'library',
    `${bar('Карточка изделия', tag('Версия 3'), `${go('LoopNew', 'По расписанию', 'sm', 'repeat')}${go('Share', 'Поделиться', 'sm', 'share-2')}${go('SkillRun', 'Запустить', 'sm p')}`, 'Умения').replace('class="m" href="Folder.dc.html"', 'class="m" href="Skills.dc.html"')}
<div class="r f1" style="align-items:stretch;min-height:0"><section class="col g24 f1" style="padding:12px 36px 24px 24px"><div class="col g8"><div class="r sb"><h2 class="h2">Что делает</h2>${btn('Изменить', 'sm', 'pencil')}</div><div class="prose" style="max-width:74ch"><p>По фото изделия напиши три текста: для каталога, ценника и Instagram. Каталог до 50 слов, ценник в две строки, пост с вопросом в конце. Не пиши «уникальный» и «неповторимый». Всегда говори, можно ли в посудомойку. Если размера нет, не придумывай его.</p></div></div>
<div class="col"><h2 class="h2">Что спросит</h2><div class="list">${fr('camera', 'Фото', 'Одно или несколько', 'обязательно')}${fr('type', 'Название', 'Предложит по фото', 'обязательно')}${fr('wallet', 'Цена', 'Сам не придумает', 'для ценника')}${fr('maximize-2', 'Размеры', 'Объём и высота', 'можно пропустить')}${fr('list', 'Куда пойдёт текст', 'Каталог, ценник, Instagram', 'сразу все три')}</div></div>
<div class="col"><h2 class="h2">Чем пользуется</h2><div class="list">${fr('sparkles', 'Модель', 'Claude Opus 5.6', 'сама не меняется')}${fr('file-text', 'Файл', 'Правила описаний.docx', 'читает каждый раз')}${fr('globe', 'Интернет', 'Не нужен', 'выключен')}${fr('plug', 'Подключения', 'Не нужны', 'доступа нет')}</div></div></section>
<aside class="col g24 panel" style="width:372px;padding:20px 22px"><div class="col g8"><div class="r sb"><h2 class="b">Проверка на примерах</h2><span class="s m">2 из 3</span></div><div class="list">${ex('mug', 'Кружка «Туман»', '40 слов, все правила', 1)}${ex('vases', 'Ваза «Север»', '41 слово, все правила', 1)}${ex('plates', 'Тарелка синяя', 'Нет слов о посудомойке', 0)}</div><div class="r g8">${btn('Исправить', 'sm p')}${btn('Проверить снова, ≈ $0,15', 'sm')}</div><p class="s m">Примеры видите только вы.</p></div>
<div class="col g4"><h2 class="b">Версии</h2><div class="list">${vr(3, 'Пост с вопросом в конце', '', 1)}${vr(2, 'Ценник в две строки', '22 дек')}${vr(1, 'Из чата «Описание кружки»', '18 дек')}</div></div>
<div class="col g8"><h2 class="b">Кто видит</h2>${seg(['Только я', 'Мастерская'], 1)}<p class="s m">Каждый запускает от своего имени и за свой лимит. Ваши чаты другим не видны.</p></div>
<div class="r sb" style="margin-top:auto"><span class="m">14 запусков за декабрь</span><span class="num b">$0,62</span></div></aside></div>`,
);

const fs = (on, t, d) => box(on, t, d);
const firstSkill =
    bare(`<main class="col f1"><header class="bar" style="padding:0 32px"><span class="f1 m">Шаг 3 из 3</span>${go('NewChat', 'Пропустить', 'sm q')}</header><div class="col g32 f1" style="width:1120px;margin:0 auto;padding-top:44px"><div class="col g8"><h1 class="h1" style="font-size:34px">Что пригодится чаще всего?</h1><p class="m" style="font-size:15.5px;max-width:64ch">Выберите готовые умения. Они появятся по знаку / в поле ввода. Можно не брать ни одного: любой удачный чат сохраняется как своё умение.</p></div>
<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:32px"><section class="col"><h2 class="h2" style="padding-bottom:4px">Тексты и файлы</h2>${fs(1, 'Краткий пересказ', 'Файл, ссылка или длинное письмо')}${fs(1, 'Вопросы к договору', 'Что спросить до подписи')}${fs(0, 'Таблица из фото', 'Чек, накладная, тетрадь')}${fs(0, 'Вычитка', 'Ошибки и лишние слова')}${fs(0, 'Перевод', 'С вашими терминами')}<button class="pri b" style="padding:8px 0 0 32px">Ещё 3</button></section>
<section class="col"><h2 class="h2" style="padding-bottom:4px">Дом и учёба</h2>${fs(1, 'Меню на неделю', 'По фото холодильника')}${fs(0, 'Поездка', 'Маршрут, цены, список вещей')}${fs(0, 'Объяснить тему', 'С вопросами на проверку')}${fs(0, 'Подготовка к экзамену', 'Карточки по вашим конспектам')}${fs(0, 'Трудное письмо', 'Спокойный ответ')}<button class="pri b" style="padding:8px 0 0 32px">Ещё 1</button></section>
<section class="col"><h2 class="h2" style="padding-bottom:4px">Свой магазин</h2>${fs(0, 'Смета по фото', 'Готовый PDF для клиента')}${fs(0, 'Ответ на заявку', 'Черновик из письма')}${fs(0, 'Напоминание об оплате', 'Вежливо, с суммой и датой')}${fs(0, 'Сводка недели', 'Каждый понедельник')}${fs(0, 'Карточка товара', 'Описание, ценник, пост')}</section></div>
<div class="r g12">${go('NewChat', 'Начать с тремя умениями', 'p')}<span class="m">Деньги тратятся, только когда вы запускаете умение.</span></div></div></main>`);

const slot = (t, d, k, on) =>
    `<button style="height:${k === 'busy' ? 84 : 84}px;border-radius:4px;padding:9px 10px;font:500 13px/1.35 'Geist',sans-serif;${k === 'busy' ? 'background:#e8ddd1;color:#4b3a2d' : on ? 'background:#8f3a1c;color:#fff' : 'background:#fff;color:#4b3a2d;box-shadow:inset 0 0 0 1px #cdbba8'}">${t}<br><span style="font-weight:400">${d}</span></button>`;
const kiln = (
    w = 640,
    narrow,
) => `<div style="background:#fbf6ef;color:#33261c;padding:${narrow ? '16px' : '18px 20px 20px'}"><div class="r sb" style="margin-bottom:14px"><span style="font-weight:600;font-size:16px;letter-spacing:.02em">ПЕЧЬ № 1</span><span class="r g8"><button aria-label="Прошлая неделя">${ic('chevron-left', 17)}</button><span class="num">8–12 марта</span><button aria-label="Следующая неделя">${ic('chevron-right', 17)}</button></span></div>
<div style="display:grid;grid-template-columns:${narrow ? '1fr' : 'repeat(5,1fr)'};gap:8px">${[
    ['Пн, 8', 'Лена', 'вазы, 22 шт.', 'busy'],
    ['Вт, 9', '16 изделий', '08:00–22:00', 'free', 1],
    ['Ср, 10', 'Занято', 'каждую среду', 'busy'],
    ['Чт, 11', 'Свободно', '14 часов', 'free'],
    ['Пт, 12', 'Свободно', 'последний день', 'free'],
]
    .map(([d, a, b, k, on]) =>
        narrow
            ? `<div class="r g12"><span style="width:52px;font-size:14px">${d}</span><span class="f1" style="display:grid">${slot(a, b, k, on).replace(/height:84px/, 'height:58px')}</span></div>`
            : `<div class="col g6"><span style="font-size:13px">${d}</span>${slot(a, b, k, on)}</div>`,
    )
    .join('')}</div>
<div class="${narrow ? 'col g12' : 'r sb'}" style="margin-top:16px"><span style="font-size:14px">Вторник, 9 марта. Загрузка 16 из 40 мест</span><a href="AppAsk.dc.html" style="background:#8f3a1c;color:#fff;border-radius:4px;padding:${narrow ? '14px' : '9px 16px'};font-weight:600;text-align:center">Забронировать</a></div></div>`;
const frame = (body) =>
    `<section class="card" style="overflow:hidden;max-width:680px" aria-label="Экран сервиса «Учёт печи»"><header class="r sb" style="padding:8px 8px 8px 16px"><span class="r g8"><span class="m">${ic('plug', 16)}</span><span class="b">Учёт печи</span><span class="s m">экран сервиса</span></span><span class="r">${ib('refresh-cw', 'Обновить экран')}${ib('maximize-2', 'Развернуть')}${ib('ellipsis', 'Ещё')}</span></header><div style="margin:0 8px 8px;border-radius:9px;overflow:hidden">${body}</div></section>`;
const seen = (ok, t) =>
    `<li class="r top g8 ${ok ? '' : 'm'}"><span class="${ok ? 'okc' : ''}">${ic(ok ? 'check' : 'x', 16)}</span><span class="f1">${t}</span></li>`;
const appChat = `<div class="col g16 f1" style="overflow:hidden;padding-top:12px;max-width:708px;width:100%;margin:0 auto"><div class="me">Когда успеем обжечь 12 тарелок и 4 миски к ярмарке?</div><div class="prose"><p>Свободны вторник 9, четверг 11 и пятница 12 марта. Я бы взял вторник: если что-то треснет, останется время на второй обжиг.</p></div>${frame(kiln())}<div class="r sb" style="max-width:680px">${receipt(
    {
        items: [
            ['sparkles', 'Claude Opus 5.6'],
            ['wallet', '$0,03'],
            ['plug', 'Учёт печи, 1 запрос'],
        ],
    },
)}${acts()}</div></div>`;
const appSide = `<aside class="col g24 panel" style="width:320px;padding:20px 22px"><div class="col g4"><div class="r sb"><h2 class="h2">Экран сервиса</h2>${ib('x', 'Закрыть')}</div><p class="m">Его рисует «Учёт печи» (pech.glina.example), а не это приложение. Поэтому он выглядит по-своему.</p></div><div class="col g8"><h3 class="b">Что он видит</h3><ul class="col g8">${seen(1, 'Даты и число изделий из запроса')}${seen(1, 'Ваше имя в «Учёте печи»')}${seen(0, 'Переписку, файлы и память')}${seen(0, 'Другие подключения')}</ul></div><div class="col g8"><h3 class="b">Что он может</h3><div class="r sb"><span>Показать график</span><span class="s m">сразу</span></div><div class="r sb"><span>Забронировать печь</span><span class="s m">после вашего «да»</span></div><div class="r sb"><span>Открыть сайт</span><span class="s m">после вашего «да»</span></div><div class="r sb"><span>Включить камеру</span><span class="s m">после вашего «да»</span></div><div class="r sb m"><span>Писать в чат за вас</span><span class="s m">не может</span></div></div><div class="col g8" style="margin-top:auto">${btn('Показывать только текст', 'block')}<a class="btn block q" href="Connections.dc.html">Настроить подключение</a></div></aside>`;
const appBar = bar(
    'Обжиг к ярмарке',
    '',
    `${go('Share', 'Поделиться', 'sm', 'share-2')}${ib('ellipsis', 'Ещё')}`,
    'Весенняя ярмарка',
);
const appIn = desk(
    'folder',
    `${appBar}<div class="r f1" style="align-items:stretch;min-height:0"><section class="col f1" style="padding:0 28px 18px">${appChat}<div style="max-width:720px;width:100%;margin:0 auto">${comp('Спросите или нажмите прямо на экране', '≈ $0,03', { plug: 'Учёт печи' })}</div></section>${appSide}</div>`,
);

const pr = (k, v) =>
    `<div class="r top" style="padding:10px 0"><span class="m" style="width:128px;flex:none">${k}</span><span class="f1 b">${v}</span></div>`;
const appAsk = desk(
    'folder',
    `${appBar}<div class="r f1" style="align-items:stretch;min-height:0"><section class="col f1" style="padding:0 28px 18px">${appChat}</section>${appSide}</div>`,
).replace(
    '</main></div>',
    `</main><div class="ov"></div><div class="pop col g16" role="dialog" aria-label="Забронировать печь" style="left:466px;top:168px;width:508px;padding:24px 26px"><div class="r sb"><h2 style="font-size:22px;font-weight:600;letter-spacing:-.025em">Забронировать печь?</h2>${tag('Нужны вы', 'need')}</div><div class="list">${pr('Когда', 'вторник, 9 марта, 08:00–22:00')}${pr('Что', '16 изделий: 12 тарелок и 4 миски')}${pr('От чьего имени', 'Ира')}${pr('Куда уйдёт', 'Учёт печи, pech.glina.example')}</div><p class="r top g8 m">${ic('circle-alert', 17)}<span class="f1">Спрашиваем, потому что кнопку нарисовал сервис, а не мы. Здесь показано то, что на самом деле уйдёт в «Учёт печи». Бронь увидит вся мастерская, отменить её можно там же.</span></p><div class="r g8">${btn('Забронировать', 'p')}${btn('Не надо')}</div></div></div>`,
);

const known = (k, v, s) =>
    `<div class="r g12" style="padding:9px 0"><span class="m" style="width:118px;flex:none">${k}</span><span class="f1">${v}</span><span class="src">${ic(s[0], 13)}${s[1]}</span></div>`;
const formHead = (t) => `<p style="font-size:15.5px;line-height:1.6">${t}</p>`;
const place = (col) =>
    `<div role="radiogroup" aria-label="Место" class="${col ? 'col' : 'r'} g8" style="align-items:stretch">${pick(0, 'У входа', '3 на 2 метра, проходной угол', '640 zł')}${pick(1, 'В ряду', '3 на 2 метра, соседи с двух сторон', '480 zł')}</div>`;
const formUi = desk(
    'folder',
    `${bar('Заявка на ярмарку', '', `${go('Share', 'Поделиться', 'sm', 'share-2')}${ib('ellipsis', 'Ещё')}`, 'Весенняя ярмарка')}
<section class="col f1" style="padding:0 28px 18px;min-height:0"><div class="col g16 f1" style="max-width:740px;width:100%;margin:0 auto;padding-top:8px"><div class="me">Заполни заявку на ярмарку</div>${formHead('Почти всё нашлось в ваших файлах. Осталось выбрать три вещи.')}
<section class="card col" style="padding:20px 22px;gap:18px" aria-label="Форма заявки"><details open="open"><summary class="r sb"><span class="b">Уже заполнено</span><span class="m">${ic('chevron-down', 16)}</span></summary><div class="list" style="margin-top:4px">${known('Участник', 'Мастерская «Глина», Ира и Лена', ['brain', 'память папки'])}${known('Товар', 'Керамика, 120 изделий', ['table', 'План подготовки'])}</div></details>
<div class="col g8"><div class="r sb"><span class="b">Место</span>${terms}</div>${place()}</div>
<div class="col g4">${lab('Взять в аренду')}<div class="r g32">${box(0, 'Стол', '', '40 zł')}${box(1, 'Стеллаж', '', '60 zł')}${box(1, 'Свет', '', '30 zł')}</div></div>
<div class="r g24" style="align-items:flex-end"><div class="col g8">${lab('Завоз 20 марта')}${seg(['16:00', '17:30', '19:00'], 1)}</div><div class="col g8 f1">${lab('Комментарий', 'можно пропустить')}<div class="fld m">Например: нужна розетка</div></div></div>
<div class="r sb" style="border-top:1px solid var(--border);padding-top:16px"><div class="col"><span class="s m">Организаторам</span><span class="h1 num" style="font-size:24px">570 zł</span></div>${go('DocPdf', 'Составить заявку, ≈ $0,04', 'p')}</div></section>
<p class="s m">Сумма пересчитывается сразу и бесплатно. Получится PDF для проверки, организаторам ничего не уйдёт.</p></div>
<div style="max-width:740px;width:100%;margin:0 auto">${comp('Или ответьте словами: «в ряду, стеллаж и свет»', '≈ $0,04')}</div></section>`,
);

const cell = (t, body) =>
    `<section class="card col g12" style="padding:16px 18px"><h2 class="b" style="font-size:15px">${t}</h2>${body}</section>`;
const end = (b) => `<div class="r g8 wrap" style="margin-top:auto">${b}</div>`;
const line = (i, t, c = 'm') =>
    `<div class="r g8"><span class="${c}">${ic(i, 17)}</span><span class="b f1">${t}</span></div>`;
const appStates =
    bare(`<div class="col g24" style="padding:28px 40px;width:100%"><div><h1 class="h1">Когда что-то идёт не так</h1><p class="m">Экраны сервисов, формы и умения. Текстовый ответ есть всегда</p></div><div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;grid-auto-rows:minmax(0,1fr)" class="f1">
${cell('Экран ещё открывается', `<div class="r g8" style="height:64px">${[1, 1, 1, 1, 1].map(() => '<span class="sk f1" style="height:64px"></span>').join('')}</div><p class="s m" style="margin-top:auto">Место под экран занято заранее, текст не прыгает. Ответ словами уже готов.</p>`)}
${cell('Экран не открылся', `${line('circle-alert', 'Учёт печи не прислал экран', 'badc')}<p>Свободны вторник 9, четверг 11 и пятница 12 марта. Забронировать можно и словами.</p>${end(btn('Попробовать снова', 'sm', 'refresh-cw') + btn('Забронировать вторник', 'sm'))}`)}
${cell('Сервис изменил экран', `${line('plug', 'Теперь он просит доступ к камере')}<p>Раньше такого не было, поэтому экран остановлен. Старые ответы на месте.</p>${end(btn('Разрешить один раз', 'sm') + btn('Оставить без камеры', 'sm p'))}`)}
${cell('Экран открывает сайт', `${line('globe', 'sklep.example/szkliwo?ref=pech')}<p>Туда ведёт ссылка с экрана «Учёта печи». Адрес показан целиком, от себя мы ничего не добавляем.</p>${end(btn('Открыть в новой вкладке', 'sm') + btn('Не открывать', 'sm'))}`)}
${cell('Форма уже отправлена', `<div class="tint col g4"><div class="r sb"><span class="m">Место</span><span>в ряду, 480 zł</span></div><div class="r sb"><span class="m">Аренда</span><span>стеллаж и свет</span></div><div class="r sb"><span class="m">Завоз</span><span>20 марта, 17:30</span></div></div>${end(btn('Изменить ответы', 'sm', 'pencil') + '<span class="s m">появится новая ветка</span>')}`)}
${cell('Форму нельзя показать', `<p>Модель прислала форму, которую мы не умеем рисовать. Вот те же вопросы словами:</p><p class="m">1. Место у входа или в ряду?<br>2. Что взять в аренду?</p>${end(btn('Ответить', 'sm p'))}`)}
${cell('В файлах нет ответа', `<div class="prose"><p>В файлах папки «Поставщики» не сказано, какую скидку дают за 50 кг. Придумывать не буду.</p></div>${end(btn('Спросить Марка', 'sm p') + btn('Искать в интернете', 'sm'))}`)}
${cell('Умению не хватает файла', `${line('file-text', 'Правила описаний.docx удалён', 'badc')}<p>Без него тексты выйдут в другом стиле, поэтому умение не запустилось. Деньги не списаны.</p>${end(btn('Вернуть из корзины', 'sm p') + btn('Выбрать другой', 'sm'))}`)}
${cell('Чат открыл гость', `${line('eye-off', 'Здесь был экран «Учёта печи»')}<p>Гостям он не показывается: в графике могут быть чужие имена и заказы.</p>${end(btn('Показать гостям снимок', 'sm') + '<span class="s m">видно только вам</span>')}`)}
</div></div>`);

const back = (h) => `<a class="ib" href="${h}.dc.html" aria-label="Назад">${ic('chevron-left', 22)}</a>`;
const bot = (b) =>
    `<div class="col g8" style="padding:12px 16px 30px;border-top:1px solid var(--border);margin-top:auto">${b}</div>`;
const big = (h) => h.replaceAll('class="fld"', 'class="fld" style="height:48px;border-radius:14px;font-size:15.5px"');
const mskill = phone(
    `<header class="ph-h">${back('MHome')}<div class="col f1"><h1 class="b el" style="font-size:16px">Карточка изделия</h1><span class="s m">Умение</span></div>${ib('ellipsis', 'Ещё')}</header><div class="col g16" style="padding:8px 16px;overflow:hidden">${big(runForm(200))}<div class="col g8"><span class="b">Куда пойдёт текст</span><div class="col">${box(1, 'Каталог')}${box(1, 'Ценник')}${box(1, 'Instagram')}</div></div></div>${bot(btn('Запустить, ≈ $0,05', 'p block'))}`,
);
const mform = phone(
    `<header class="ph-h">${back('MHome')}<h1 class="f1 b el" style="font-size:16px">Заявка на ярмарку</h1>${ib('ellipsis', 'Ещё')}</header><div class="col" style="padding:6px 16px;gap:18px;overflow:hidden">${formHead('Почти всё нашлось в ваших файлах. Осталось выбрать три вещи.')}<button class="r sb tint" style="min-height:48px"><span class="b">Уже заполнено, 2 пункта</span><span class="m">${ic('chevron-right', 17)}</span></button><div class="col g8"><div class="r sb"><span class="b">Место</span>${terms}</div>${place(1)}</div><div class="col g8">${lab('Взять в аренду')}${box(0, 'Стол', '', '40 zł')}${box(1, 'Стеллаж', '', '60 zł')}${box(1, 'Свет', '', '30 zł')}</div><div class="col g8">${lab('Завоз 20 марта')}<div class="seg" style="align-self:stretch">${['16:00', '17:30', '19:00'].map((t, i) => `<button class="f1 ${i === 1 ? 'on' : ''}" style="height:40px;justify-content:center">${t}</button>`).join('')}</div></div><div class="col g8">${lab('Комментарий', 'можно пропустить')}<div class="fld m" style="height:48px">Например: нужна розетка</div></div></div>${bot(`<div class="r sb"><span class="num" style="font-size:22px;font-weight:600;letter-spacing:-.02em">570 zł</span><button class="pri b" style="min-height:44px">Ответить словами</button></div>${btn('Составить заявку, ≈ $0,04', 'p block')}`)}`,
);
const mapp = phone(
    `<header class="ph-h"><a class="ib" href="MChat.dc.html" aria-label="Закрыть экран сервиса">${ic('x', 21)}</a><div class="col f1"><h1 class="b el" style="font-size:16px">Учёт печи</h1><span class="s m">экран сервиса</span></div>${ib('ellipsis', 'Ещё')}</header><div style="background:#fbf6ef" class="col f1">${kiln(390, 1)}</div>${bot(`<p class="r top g8 s m">${ic('shield-check', 16)}<span class="f1">Видит ваше имя, даты и число изделий. Бронь подтвердите вы.</span></p>`)}`,
);

export const skillsPage = {
    id: 'skills',
    name: '11. Умения и живые экраны',
    screens: [
        { id: 'SkillPick', title: 'Запуск умения через /', html: skillPick },
        { id: 'SkillRun', title: 'Умение в работе', html: skillRun },
        { id: 'SkillSave', title: 'Сохранить чат как умение', html: skillSave },
        { id: 'Skills', title: 'Умения в библиотеке', html: skills },
        { id: 'SkillPage', title: 'Что внутри умения', html: skillPage },
        { id: 'FirstSkill', title: 'Первый запуск: готовые умения', html: firstSkill },
        { id: 'AppInChat', title: 'Экран сервиса в чате (MCP Apps)', html: appIn },
        { id: 'AppAsk', title: 'Разрешение для чужого экрана', html: appAsk },
        { id: 'FormUI', title: 'Форма от модели (A2UI)', html: formUi },
        { id: 'AppStates', title: 'Сбои экранов, форм и умений', html: appStates },
        { id: 'MSkill', title: 'Умение на телефоне', html: mskill, phone: 1 },
        { id: 'MForm', title: 'Форма от модели', html: mform, phone: 1 },
        { id: 'MApp', title: 'Экран сервиса', html: mapp, phone: 1 },
    ],
};
