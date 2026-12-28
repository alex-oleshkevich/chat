import { createServer } from 'node:http';
import { mkdirSync, readFileSync, copyFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { chromium } from 'playwright';

const shots = process.argv[2];
mkdirSync(shots, { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = createServer((request, response) => {
    const path = new URL(request.url, 'http://x').pathname;
    try {
        const body = readFileSync(join('dist', path === '/' ? 'index.html' : path));
        response.writeHead(200, { 'content-type': types[extname(path)] ?? 'text/html' }).end(body);
    } catch {
        response.writeHead(404).end();
    }
}).listen(0, '127.0.0.1');
await new Promise((done) => server.once('listening', done));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();
const wide = { width: 1280, height: 800 };
const phone = { width: 390, height: 844 };
const list = [
    ['share', wide, 2],
    ['email', wide, 2],
    ['page', wide, 2, true],
    ['hidden', wide, 2, true],
    ['use', wide, 2],
    ['phone-email', phone, 2],
    ['phone-page', phone, 2, true],
    ['phone-hidden', phone, 2, true],
    ['phone-use', phone, 2],
];
async function shoot([name, viewport, deviceScaleFactor, fullPage = false]) {
    const page = await browser.newPage({ viewport, deviceScaleFactor, locale: 'ru-RU', timezoneId: 'Europe/Warsaw', reducedMotion: 'reduce' });
    page.on('pageerror', (error) => console.error(name, error.message));
    await page.goto(`${base}#${name.replace('phone-', '')}`);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(700);
    await page.evaluate(() => document.activeElement?.blur());
    await page.screenshot({ path: join(shots, `${name}.png`), fullPage });
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    console.log(name, over > 0 ? `шире экрана на ${over}` : 'ok');
    await page.close();
}
await Promise.all(list.map(shoot));
// Телефонные экраны рядом, чтобы показать их одной картинкой.
const phones = ['phone-email', 'phone-page', 'phone-hidden', 'phone-use'];
for (const name of phones) copyFileSync(join(shots, `${name}.png`), `dist/${name}.png`);
const row = await browser.newPage({ viewport: { width: 1760, height: 924 } });
await row.goto(base);
await row.setContent(
    `<body style="margin:0;background:#dcdce2;display:flex;gap:40px;padding:40px;align-items:flex-start">${phones
        .map((name) => `<div style="width:390px;height:844px;overflow:hidden;border-radius:32px;background:#f3f3f5"><img src="${base}${name}.png" width="390"></div>`)
        .join('')}</body>`,
    { waitUntil: 'load' },
);
await row.screenshot({ path: join(shots, 'phones.png') });
await browser.close();
server.close();
