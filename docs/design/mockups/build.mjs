// node build.mjs <out> [assets.json]  assets.json: { "mug": "/_blob/..", "css": "/_blob/.." }, без него ссылки локальные
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pages } from './screens.mjs';
const here = new URL('.', import.meta.url).pathname;
const out = resolve(process.argv[2]);
const map = process.argv[3] ? JSON.parse(readFileSync(process.argv[3], 'utf8')) : null;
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
const boards = {},
    order = [],
    notes = {},
    pageList = [];
for (const p of pages) {
    pageList.push({ id: p.id, name: p.name });
    let x = 0,
        y = 0,
        rowH = 0,
        n = 0;
    for (const s of p.screens) {
        const [w, h] = s.phone ? [390, 844] : [1440, 900];
        if (n && (n % (s.phone ? 5 : 3) === 0 || (s.phone && !p.screens[n - 1].phone))) {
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
            ...(s.phone ? { radius: 36 } : {}),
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
                `<!doctype html><html lang="ru"><head><meta charset="utf-8">${local ? '' : fonts}<link rel="stylesheet" href="${css}"><style>body{margin:0}${local}</style></head><body>${body.replaceAll('{{theme}}', dark ? 'dark' : '')}</body></html>`,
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
class Component extends DCLogic {
renderVals() {
return { theme: (this.props.dark ?? ${dark}) ? 'dark' : '' };
}
}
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
                launch: { view: 'canvas', page: pages[0].id },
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
