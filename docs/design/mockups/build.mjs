// node build.mjs <out> [assets.json] [page]  assets.json: { "mug": "/_blob/..", "css": "/_blob/.." }, без него ссылки локальные
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pages } from './screens.mjs';
const here = new URL('.', import.meta.url).pathname;
const out = resolve(process.argv[2]);
const map = process.argv[3] ? JSON.parse(readFileSync(process.argv[3], 'utf8')) : null;
const only = process.argv[4];
const shown = only ? pages.filter((p) => p.id.startsWith(only)) : pages;
mkdirSync(out, { recursive: true });
const fonts =
    '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Geist:wght@400..600&amp;family=Unbounded:wght@500..700&amp;display=swap">';
const local = process.env.FONTS
    ? ['Geist:Geist', 'Unbounded:Unbounded']
          .flatMap((x) =>
              ['cyrillic', 'latin'].map((k) => {
                  const [f, n] = x.split(':');
                  return `@font-face{font-family:'${f}';font-weight:400 700;src:url(${process.env.FONTS}/${n}-${k}.woff2);unicode-range:${k === 'latin' ? 'U+0000-02FF,U+2000-22FF' : 'U+0400-04FF,U+2116'}}`;
              }),
          )
          .join('')
    : '';
// Логика экрана: начальное состояние и значения для {{…}}
const code = ({ logic = { state: '{}', vals: '' } }, dark) => `class Component extends DCLogic {
state = ${logic.state};
renderVals() {
const s = this.state, set = (next) => () => this.setState(next);
return { theme: (this.props.dark ?? ${dark}) ? 'dark' : '', ${logic.vals} };
}
}`;
// Для просмотра без холста: подставить значения и ветки начального состояния
const still = (html, source) => {
    const Base = class {
        props = {};
    };
    const vals = new (new Function('DCLogic', `${source}\nreturn Component;`)(Base))().renderVals();
    const branch = /<sc-if value="{{(\w+)}}"[^>]*>((?:(?!<sc-if)[\s\S])*?)<\/sc-if>/g;
    while (html.includes('<sc-if')) html = html.replace(branch, (_, k, body) => (vals[k] ? body : ''));
    return html.replace(/ onClick="[^"]*"/g, '').replace(/{{(\w+)}}/g, (_, k) => {
        if (!(k in vals)) throw new Error(`Нет значения ${k}`);
        return vals[k];
    });
};
const boards = {},
    order = [],
    notes = {},
    pageList = [];
for (const p of shown) {
    pageList.push({ id: p.id, name: p.name });
    let x = 0,
        y = 0,
        rowH = 0,
        n = 0;
    for (const s of p.screens) {
        const [w, h] = s.size ?? (s.phone ? [390, 844] : [1440, 900]);
        if (s.row !== undefined) {
            x = 0;
            y += (n ? rowH + 120 : 0) + (s.row ? 220 : 0);
            rowH = 0;
            if (s.row) notes[`${s.id}-title`] = { x: 0, y: y - 250, text: s.row, kind: 'title1', maxW: 1800, page: p.id };
        } else if (p.screens[0].row === undefined && n && (n % (s.phone ? 5 : 3) === 0 || (s.phone && !p.screens[n - 1].phone))) {
            x = 0;
            y += rowH + 120;
            rowH = 0;
        }
        const f = `${s.id}.dc.html`;
        boards[f] = {
            x,
            y,
            w,
            h,
            title: s.title,
            page: p.id,
            is_interactive: true,
            ...(s.phone ? { radius: 36 } : s.radius ? { radius: s.radius } : {}),
        };
        order.push(f);
        x += w + 80;
        rowH = Math.max(rowH, h);
        n++;
        const dark = !!s.dark;
        let body = s.html.replace(/@@(\w+)@@/g, (_, k) => (map ? map[k] : `${here}img/${k}.jpg`));
        const css = map ? map.css : `${here}ui.css`;
        if (!map)
            writeFileSync(
                `${out}/${s.id}.html`,
                `<!doctype html><html lang="ru"><head><meta charset="utf-8">${local ? '' : fonts}<link rel="stylesheet" href="${css}"><style>body{margin:0}${local}</style></head><body>${still(body, code(s, dark))}</body></html>`,
            );
        else
            writeFileSync(
                `${out}/${f}`,
                `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<title>${s.title}</title>
<script src="./support.js"></script>
<link rel="stylesheet" href="${css}">
</head>
<body>
<x-dc>
<helmet>
${fonts}
<style>
body{margin:0}
a{color:inherit}a:hover{color:inherit}
</style>
</helmet>
${body}
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"dark":{"editor":"boolean","default":${dark}},"$preview":{"width":${w},"height":${h}}}'>
${code(s, dark)}
</script>
</body>
</html>
`,
            );
    }
}
if (map)
    writeFileSync(
        `${out}/canvas.json`,
        JSON.stringify(
            {
                v: 3,
                createdOnFiles: { v: 1, at: new Date().toISOString().slice(0, 19) + 'Z' },
                title: 'Chat: макеты интерфейса',
                launch: { view: 'canvas', page: shown[0].id },
                pages: pageList,
                boards,
                order,
                notes,
                designSystems: [],
            },
            null,
            1,
        ),
    );
console.log(order.length, 'screens');
