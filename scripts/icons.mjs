// Draws the icons of the installed app into public/icons.
import { mkdirSync } from 'node:fs';

import { chromium } from 'playwright';

const bubble =
    'M9 11.5A2.5 2.5 0 0 1 11.5 9h9a2.5 2.5 0 0 1 2.5 2.5v6a2.5 2.5 0 0 1-2.5 2.5H15l-4 3.5V20a2.5 2.5 0 0 1-2-2.5z';
const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="100%">${body}</svg>`;
const logo = (corner) =>
    svg(`<rect width="32" height="32" rx="${corner}" fill="#18181c"/><path d="${bubble}" fill="#fff"/>`);
const sign = (lines) =>
    svg(
        `<circle cx="16" cy="16" r="16" fill="#f1f1f4"/><g transform="translate(7 7) scale(.75)" fill="none" stroke="#18181c" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${lines}</g>`,
    );

const icons = {
    192: [192, logo(9)],
    512: [512, logo(9)],
    'maskable-192': [192, logo(0)],
    'maskable-512': [512, logo(0)],
    apple: [180, logo(0)],
    badge: [96, svg(`<path transform="translate(16 16) scale(1.8) translate(-16 -16.2)" d="${bubble}" fill="#fff"/>`)],
    new: [96, sign('<path d="M5 12h14M12 5v14"/>')],
    loops: [96, sign('<path d="m17 2 4 4-4 4M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v1a4 4 0 0 1-4 4H3"/>')],
    library: [96, sign('<path d="m16 6 4 14M12 6v14M8 8v12M4 4v16"/>')],
};

mkdirSync('public/icons', { recursive: true });
const browser = await chromium.launch();
for (const [name, [size, body]] of Object.entries(icons)) {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    await page.setContent(`<style>body{margin:0}svg{display:block}</style>${body}`);
    await page.screenshot({ path: `public/icons/${name}.png`, omitBackground: true });
    await page.close();
}
await browser.close();
