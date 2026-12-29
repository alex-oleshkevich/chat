// node docs/design/mockups/compare/shots.mjs [экран]   снимает все экраны или один в shots/, сервер поднимает сам
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite-plus';

const here = (to) => fileURLToPath(new URL(to, import.meta.url));
const server = await createServer({ configFile: here('./vite.config.mjs') });
await server.listen();
const browser = await chromium.launch();
const desk = { viewport: { width: 1440, height: 900 } };
const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true };
const onPhone = ['menu', 'pick', 'write', 'ready', 'differ', 'merged'];
const jobs = [
    ...['menu', 'pick', 'set', 'write', 'ready', 'differ', 'merged', 'history'].map((screen) => ['desk', desk, screen]),
    ...onPhone.map((screen) => ['phone', phone, screen]),
]
    .flatMap(([kind, view, screen]) => ['light', 'dark'].map((theme) => ({ kind, view, screen, theme })))
    .filter(({ screen }) => !process.argv[2] || screen === process.argv[2]);

const problems = [];
async function shoot({ kind, view, screen, theme }) {
    const context = await browser.newContext({ ...view, locale: 'ru-RU', colorScheme: theme });
    const page = await context.newPage();
    const name = `${kind}-${screen}-${theme}`;
    page.on('pageerror', (error) => problems.push(`${name}: ${error.message}`));
    page.on('console', (line) => line.type() === 'error' && problems.push(`${name}: ${line.text().slice(0, 300)}`));
    await page.goto(`http://127.0.0.1:5199/?screen=${screen}${theme === 'dark' ? '&dark' : ''}`);
    await page.locator('textarea').waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(250);
    const spill = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (spill > 0) problems.push(`${name}: шире экрана на ${spill}px`);
    await page.screenshot({ path: here(`./shots/${name}.png`) });
    await context.close();
}

await shoot(jobs[0]); // первый заход собирает зависимости
for (let i = 0; i < jobs.length; i += 5) await Promise.all(jobs.slice(i, i + 5).map(shoot));

// Телефонные экраны одной темы на одной картинке
const sheet = await browser.newPage({ viewport: { width: 1302, height: 1792 } });
for (const theme of ['light', 'dark']) {
    const images = onPhone.map((screen) => {
        const png = readFileSync(here(`./shots/phone-${screen}-${theme}.png`)).toString('base64');

        return `<img width="390" src="data:image/png;base64,${png}" style="border-radius:28px;box-shadow:0 0 0 1px #8884">`;
    });
    await sheet.setContent(
        `<body style="margin:0;padding:38px;display:flex;flex-wrap:wrap;gap:28px;background:${theme === 'dark' ? '#000' : '#e4e4e9'}">${images.join('')}`,
        { waitUntil: 'load' },
    );
    await sheet.screenshot({ path: here(`./shots/phones-${theme}.png`) });
}
await browser.close();
await server.close();
console.log(jobs.length, 'снимков', [...new Set(problems)].join('\n') || 'без ошибок');
process.exit(0);
