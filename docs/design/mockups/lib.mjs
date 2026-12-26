import { readFileSync } from 'node:fs';
const dir = new URL('.', import.meta.url);
export const ic = (n, s = 16) => {
    const inner = readFileSync(new URL(`icons/${n}.svg`, dir), 'utf8')
        .replace(/<!--.*?-->/s, '')
        .replace(/[\s\S]*?<svg[^>]*>/, '')
        .replace('</svg>', '')
        .replace(/\s*\n\s*/g, '')
        .replace(/<(path|circle|rect|line|polyline|polygon|ellipse)([^>]*?)\s*\/>/g, '<$1$2></$1>');
    return `<svg aria-hidden="true" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
};
export const img = (n, alt, st) => `<img class="img" src="@@${n}@@" alt="${alt}" style="${st}">`;
export const ib = (n, label, on = '') => `<button class="ib ${on}" aria-label="${label}">${ic(n)}</button>`;
export const btn = (t, c = '', i = '') => `<button class="btn ${c}">${i ? ic(i, 16) : ''}${t}</button>`;
export const go = (href, t, c = '', i = '') =>
    `<a class="btn ${c}" href="${href}.dc.html">${i ? ic(i, 16) : ''}${t}</a>`;
export const tag = (t, c = '', i = '') => `<span class="tag ${c}">${i ? ic(i, 13) : ''}${t}</span>`;
export const av = (l, c = '') =>
    `<span class="av ${c}">${l === 'ai' ? ic('sparkles', c.includes('x') ? 12 : 15) : l}</span>`;
export const sw = (on, label) =>
    `<button role="switch" aria-checked="${on ? 'true' : 'false'}" class="sw ${on ? 'on' : ''}" aria-label="${label}"></button>`;
export const seg = (items, on = 0) =>
    `<div class="seg">${items.map((x, i) => `<button class="${i === on ? 'on' : ''}">${x}</button>`).join('')}</div>`;
export const meter = (a, h = 0) =>
    `<div class="meter"><i style="width:${a}%"></i>${h ? `<i class="h" style="width:${h}%"></i>` : ''}</div>`;
export const fld = (t, i = '') => `<div class="fld">${i ? ic(i, 16) : ''}<span class="f1 el">${t}</span></div>`;

const nav = (href, i, t, on, cnt = '', hot = '') =>
    `<a class="nav ${on ? 'on' : ''}" ${on ? 'aria-current="page"' : ''} href="${href}.dc.html">${ic(i)}<span class="el">${t}</span>${cnt ? `<span class="cnt ${hot}">${cnt}</span>` : ''}</a>`;
const sub = (h, t, on, cnt = '') =>
    `<a class="nav sub ${on ? 'on' : ''}" href="${h}.dc.html"><span class="el">${t}</span>${cnt ? `<span class="cnt r g4">${ic('users', 13)}${cnt}</span>` : ''}</a>`;
export const ring = (p, s = 18) =>
    `<svg aria-hidden="true" width="${s}" height="${s}" viewBox="0 0 20 20"><circle cx="10" cy="10" r="8" fill="none" stroke="var(--input)" stroke-width="2.6"></circle><circle cx="10" cy="10" r="8" fill="none" stroke="var(--brand)" stroke-width="2.6" stroke-linecap="round" stroke-dasharray="${(p * 0.5027).toFixed(1)} 60" transform="rotate(-90 10 10)"></circle></svg>`;
export const logo = '<span class="av w">Гл</span>';
export const side = (on) => `<nav class="side" aria-label="Основная навигация">
<div class="r sb"><button class="r g8" style="padding:0 0 0 4px">${logo}<span class="b">Глина</span><span class="m">${ic('chevron-down', 14)}</span></button><a class="ib" href="NewChat.dc.html" aria-label="Новый чат" style="background:var(--primary);color:var(--primary-foreground)!important;border-radius:50%">${ic('plus', 17)}</a></div>
<a class="find" href="Search.dc.html">${ic('search', 15)}<span class="f1">Поиск</span><span class="kbd">Ctrl K</span></a>
<div class="col g2">${nav('Inbox', 'inbox', 'Входящие', on === 'inbox', '3', 'hot')}${nav('Loops', 'repeat', 'Лупы', on === 'loops')}${nav('Library', 'library', 'Библиотека', on === 'library')}${nav('Connections', 'plug', 'Подключения', on === 'conn')}</div>
<div class="col g2"><div class="lbl"><span>Папки</span><button aria-label="Новая папка">${ic('plus', 14)}</button></div>
${nav('Folder', 'folder-open', 'Весенняя ярмарка', on === 'folder', '11')}${sub('Main', 'План подготовки', on === 'chat')}${sub('Room', 'Подарочные наборы', on === 'room', '3')}${sub('Design', 'Листовка ярмарки', on === 'design')}${nav('Folder', 'folder', 'Каталог и фото', on === 'f2', '14')}${nav('Folder', 'folder', 'Поставщики', false, '6')}${nav('Folder', 'folder', 'Личное', false, '21')}</div>
<div class="col g2 f1" style="overflow:hidden"><div class="lbl"><span>Чаты без папки</span></div>
${nav('Compare', 'message-square', 'Текст для открытки', on === 'compare')}${nav('Studio', 'image', 'Обложка каталога', on === 'studio')}${nav('Artifact', 'layers', 'Калькулятор глазури', on === 'artifact')}${nav('Audio', 'audio-lines', 'Созвон с поставщиком', on === 'audio')}</div>
<a class="r g8" href="Usage.dc.html" style="padding:4px 9px">${av('И', 'i')}<span class="b f1">Ира</span><span class="m s num">$6,40 из $20</span>${ring(32)}</a>
</nav>`;

export const model = (t = 'Claude Opus 5.6') =>
    `<button class="pill" style="color:var(--foreground)">${t}<span class="m" title="Модель закреплена">${ic('pin', 13)}</span><span class="m">${ic('chevron-down', 13)}</span></button>`;
export const bar = (title, sub, right, path = '') =>
    `<header class="bar"><div class="f1 r g8">${path ? `<a class="m" href="Folder.dc.html">${path}</a><span style="color:var(--input)">/</span>` : ''}<h1 class="h2 el">${title}</h1>${sub ? `<span class="r g8" style="margin-left:4px">${sub}</span>` : ''}</div><div class="r g8">${right}</div></header>`;
export const comp = (ph, price, opt = {}) =>
    `<div class="comp"><div class="ph">${ph}</div><div class="r sb g8"><div class="r g2"><a class="ib" href="FileRead.dc.html" aria-label="Добавить файл или фото">${ic('plus')}</a>${opt.min ? '' : `<a class="ib" href="SkillPick.dc.html" aria-label="Умения">${ic('square-slash')}</a><button class="pill ${opt.web === false ? '' : 'on'}" aria-label="${opt.web === false ? 'Интернет выключен' : 'Интернет включён'}">${ic('globe', 16)}Интернет</button><button class="pill">${ic('plug', 16)}${opt.plug ?? 'Почта и ещё 1'}</button>`}</div><div class="r g4">${opt.model === false ? '' : model(opt.model)}<span class="s m num" style="padding:0 6px">${price}</span>${ib('mic', 'Диктовать')}<button class="send" aria-label="Отправить">${ic('arrow-up', 18)}</button></div></div></div>`;
export const receipt = (o) =>
    `<details ${o.open ? 'open="open"' : ''}><summary><span class="rs">${o.items.map(([i, t]) => `<span>${ic(i, 14)}${t}</span>`).join('')}<span class="b" style="color:var(--foreground);gap:3px">Чек ${ic('chevron-down', 13)}</span></span></summary>${o.lines ? `<div class="slip">${o.lines.map((l) => `<div class="ln ${l[2] ?? ''}"><span class="${l[2] ? '' : 'm'}">${l[0]}</span><span class="num">${l[1]}</span></div>`).join('')}${o.foot ?? ''}</div>` : ''}</details>`;
export const acts = () =>
    `<div class="r">${ib('copy', 'Скопировать для Word и Google Docs')}<a class="ib" href="Export.dc.html" aria-label="Скачать Word, PDF или Excel">${ic('file-down')}</a>${ib('volume-2', 'Слушать')}${ib('refresh-cw', 'Повторить другой моделью')}${ib('git-branch', 'Отойти в ветку')}<a class="ib" href="SkillSave.dc.html" aria-label="Сохранить как умение">${ic('bookmark-plus')}</a></div>`;
export const desk = (on, body) =>
    `<div class="app desk {{theme}}">${side(on)}<main class="col sheet">${body}</main></div>`;
export const bare = (body, st = '') => `<div class="app desk page {{theme}}" style="${st}">${body}</div>`;
export const phone = (body) => `<div class="app phone {{theme}}">${body}</div>`;
export const tabs = (on) =>
    `<nav class="tab" aria-label="Разделы">${[
        ['chat', 'message-square', 'Чаты', 'MHome'],
        ['inbox', 'inbox', 'Входящие', 'MInbox'],
        ['loops', 'repeat', 'Лупы', 'MLoops'],
        ['lib', 'library', 'Библиотека', 'MPhoto'],
    ]
        .map(
            ([k, i, t, h]) =>
                `<a class="${k === on ? 'on' : ''}" href="${h}.dc.html">${ic(i, 21)}${t}${k === 'inbox' ? '<span style="position:absolute;top:-3px;left:58%;background:var(--brand);color:var(--brand-foreground);border-radius:8px;min-width:16px;text-align:center;padding:0 4px;font-weight:500;font-size:10.5px;line-height:16px;box-shadow:0 0 0 2px var(--background)">3</span>' : ''}</a>`,
        )
        .join('')}</nav>`;
