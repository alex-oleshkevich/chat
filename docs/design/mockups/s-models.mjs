import * as L from './lib.mjs';
const { ic, ib, btn, go, tag, sw, bar, model, desk, phone, tabs } = L;

// Illustrative prices: the real ones come from the operator's models.
const star = (on) =>
    `<button class="ib" aria-label="Основная модель" aria-pressed="${on}" style="${on ? 'color:var(--brand)' : 'color:var(--input)'}">${on ? ic('star', 16).replace('fill="none"', 'fill="currentColor"') : ic('star', 16)}</button>`;

const chatModels = [
    ['Claude Opus 5.6', true, true],
    ['Claude Sonnet 5.6', true, false],
    ['GPT-6.2 Sol', true, false],
    ['GPT-6.3 Astra', false, false],
    ['Gemini 4 Neon', false, false],
];

const chatRows = chatModels
    .map(
        ([name, on, def]) =>
            `<li class="r sb" style="padding:11px 0;gap:12px"><span class="f1 el">${name}</span>${star(def)}${sw(on, `Показывать ${name} в выборе`)}</li>`,
    )
    .join('');

const taskItems = [
    ['Новые картинки', 'GPT Image 2.6 Flare', '$0,12 штука'],
    ['Правка фото', 'FLUX 3.1', '$0,04 правка'],
    ['Видео', 'Veo 3.1 Lite', '$0,08 секунда'],
    ['Музыка', 'Auto · Muse Music 1', '$0,15 песня'],
    ['Озвучка', 'gpt-4o-mini-tts', '$0,01 минута'],
    ['Исследование', 'Auto · Claude Haiku 5.5', ''],
]
const taskRows = taskItems
    .map(
        ([task, model, price]) =>
            `<li class="r sb" style="padding:11px 0;gap:12px"><span class="f1 el">${task}</span><button class="pill" style="color:var(--foreground);max-width:230px"><span class="el">${model}</span>${ic('chevron-down', 13)}</button><span class="m num" style="width:112px;text-align:end">${price}</span></li>`,
    )
    .join('');
const taskRowsPhone = taskItems
    .map(
        ([task, model, price]) =>
            `<li class="col g6" style="padding:12px 0"><span class="r sb"><span class="b">${task}</span><span class="m num">${price}</span></span><button class="pill" style="color:var(--foreground);width:100%;justify-content:space-between"><span class="el">${model}</span>${ic('chevron-down', 13)}</button></li>`,
    )
    .join('');

const settingsMenu = `<nav class="col g4" aria-label="Настройки" style="width:200px;flex:none;padding:4px 14px">${[
    ['user', 'Профиль'],
    ['wallet', 'Тариф'],
    ['key-round', 'Свой ключ'],
    ['sparkles', 'Модели'],
    ['brain', 'Память'],
    ['plug', 'Подключения'],
    ['bell', 'Уведомления'],
]
    .map(
        ([i, t]) =>
            `<a class="nav ${t === 'Модели' ? 'on' : ''}" ${t === 'Модели' ? 'aria-current="page"' : ''} href="#">${ic(i)}${t}</a>`,
    )
    .join('')}</nav>`;

const models = desk(
    '',
    `${bar('Настройки', '', '')}<div class="r f1" style="align-items:stretch;min-height:0">${settingsMenu}<section class="col g24 f1" style="padding:8px 48px 28px 32px;overflow:hidden">
<h2 class="h1">Модели</h2>
<div style="display:grid;grid-template-columns:1fr 1fr;gap:48px;align-items:start">
  <div class="col g8">
    <div class="r sb"><h3 class="h2">В чате</h3>${btn('Все модели', 'sm')}</div>
    <ul class="list">${chatRows}</ul>
  </div>
  <div class="col g8">
    <h3 class="h2">Для задач</h3>
    <ul class="list">${taskRows}</ul>
  </div>
</div>
</section></div>`,
);

const phoneModels = phone(
    `<header class="bar" style="padding:14px 16px">${ib('chevron-left', 'Назад')}<h1 class="h2 f1" style="padding-left:6px">Модели</h1></header>
<div class="col g24" style="padding:8px 16px 96px;overflow:hidden">
  <div class="col g8"><h3 class="h2">В чате</h3><ul class="list">${chatRows}</ul></div>
  <div class="col g8"><h3 class="h2">Для задач</h3><ul class="list">${taskRowsPhone}</ul></div>
</div>
${tabs('chat')}`,
);

const pickRow = (name, on, checked) =>
    `<div class="r g8" role="option" aria-selected="${checked}" style="padding:9px 10px;border-radius:10px;${checked ? 'background:var(--muted)' : ''}"><span class="f1 el">${name}</span>${checked ? ic('check', 16) : ''}</div>`;

const picker = desk(
    '',
    `${bar('План подготовки', '', model('Claude Opus 5.6'), 'Весенняя ярмарка')}
<div class="col" style="position:absolute;left:28px;right:28px;bottom:16px"><div class="comp"><div class="ph">Спросите или поставьте задачу</div><div class="r sb g8"><div class="r g2">${ib('plus', 'Добавить файл или фото')}</div>${model('Claude Opus 5.6')}</div></div></div>
<div class="pop col g2" role="listbox" aria-label="Модель" style="right:150px;bottom:96px;width:300px;padding:6px">
  ${pickRow('Claude Opus 5.6', true, true)}
  ${pickRow('Claude Sonnet 5.6', true, false)}
  ${pickRow('GPT-6.2 Sol', true, false)}
  ${pickRow('Gemini 4 Neon', true, false)}
  <div style="border-top:1px solid var(--border);margin:4px 0"></div>
  <div class="r sb g8" style="padding:9px 10px"><span>Все модели</span>${ic('chevron-right', 15)}</div>
  <div class="r sb g8" style="padding:9px 10px"><span>Настроить модели</span>${ic('chevron-right', 15)}</div>
</div>`,
);

export const modelsPage = {
    id: 'models',
    name: '10. Модели в выборе и для задач',
    screens: [
        { id: 'ModelsSet', title: 'Модели: выбор в чате и задачи', html: models },
        { id: 'ModelsPhone', title: 'Модели, телефон', html: phoneModels, phone: 1 },
        { id: 'ModelsPicker', title: 'Выбор модели в чате', html: picker },
    ],
};
