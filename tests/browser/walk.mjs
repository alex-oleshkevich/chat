// Runs against a server with an empty database, REQUIRE_VERIFIED_EMAIL=false and provider.mjs beside it.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';

import AxeBuilder from '@axe-core/playwright';
import { chromium } from 'playwright';

const base = process.env.APP_URL ?? 'http://localhost:8000';
const shots = process.env.SHOTS ?? 'storage/app/shots';
const provider = process.env.PROVIDER_URL ?? 'http://127.0.0.1:4010/v1';
const app = process.env.APP_BIN ?? './target/debug/chat';
const email = `walk-${Date.now()}@example.com`;

mkdirSync(shots, { recursive: true });
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
const page = await context.newPage();
page.setDefaultTimeout(60_000);
const problems = [];
page.on('console', (message) => {
    const expected =
        page.url().endsWith('/nowhere') ||
        /^(Executing inline event handler|Blocked script execution)/.test(message.text());
    if (message.type() === 'error' && !expected) {
        problems.push(`${page.url()} ${message.text()}`);
    }
});
page.on('pageerror', (error) => problems.push(`${page.url()} ${error.stack}`));

const composer = page.getByRole('textbox', { name: 'Message', exact: true });
const answersDone = () => page.getByRole('button', { name: 'Stop', exact: true }).waitFor({ state: 'hidden' });

async function shot(name) {
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${shots}/${name}.png` });
}

async function check(name) {
    await shot(name);
    const { violations } = await new AxeBuilder({ page }).analyze();
    for (const violation of violations) {
        problems.push(
            `axe ${name}: ${violation.id} ${violation.nodes.map((node) => node.html.slice(0, 160)).join(' | ')}`,
        );
    }
}

async function step(name, work) {
    try {
        await work();
        console.log(`ok ${name}`);
    } catch (error) {
        await shot(`failed-${name}`);
        console.log(`FAILED ${name}: ${error.message}`);
        console.log(problems.join('\n'));
        process.exit(1);
    }
}

await step('sign-up', async () => {
    await page.goto(`${base}/login`);
    await check('login');
    await page.getByRole('link', { name: 'Create one' }).click();
    await page.getByLabel('Your name').fill('Ira Example');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill('correct horse battery');
    await check('register');
    await page.getByRole('button', { name: 'Create an account' }).click();
    await page.getByText('The models are on their way').waitFor();
    assert.equal((await page.request.get(`${base}/operator`)).status(), 404);
});

await step('operator', async () => {
    execFileSync(app, ['operator', email]);
    await page.goto(`${base}/operator`);
    await page.getByRole('button', { name: 'Connect a provider' }).click();
    await page.getByRole('combobox', { name: 'Provider' }).click();
    await page.getByRole('option', { name: 'OpenAI-compatible' }).click();
    await page.getByLabel('Name', { exact: true }).fill('Test provider');
    await page.getByLabel('Address').fill(provider);
    await shot('operator-connect');
    await page.getByRole('button', { name: 'Check and connect' }).click();
    for (const [name, input, output] of [
        ['Fake Large', '4', '20'],
        ['Fake Small', '0.1', '0.5'],
    ]) {
        await page.getByRole('button', { name: 'Add a model' }).click();
        await page.getByRole('option', { name }).click();
        await page.getByLabel('Input, $ per million').fill(input);
        await page.getByLabel('Output, $ per million').fill(output);
        await page.getByLabel('Cache read, $ per million').fill('0');
        await page.getByLabel('Cache write, $ per million').fill('0');
        await shot('operator-price');
        await page.getByRole('button', { name: 'Add', exact: true }).click();
        await page.getByRole('dialog').waitFor({ state: 'hidden' });
    }
    await check('operator');
});

await step('first-chat', async () => {
    await page.goto(base);
    await composer.fill('What do we take to the fair?');
    await check('new-chat');
    await composer.press('Enter');
    await page.waitForURL(/\/c\//);
    await shot('streaming');
    await answersDone();
    await page.getByRole('button', { name: 'Receipt' }).click();
    await check('chat');
    await page.reload();
    await page.getByText('That is all for').waitFor();
});

await step('stream', async () => {
    const first = (after) =>
        page.evaluate(
            (url) =>
                new Promise((resolve) => {
                    const source = new EventSource(url);
                    const done = (event) => {
                        source.close();
                        resolve([event.type, Number(event.lastEventId)]);
                    };
                    source.addEventListener('chat', done);
                    source.addEventListener('reset', done);
                }),
            `${page.url()}/events?after=${after}`,
        );
    assert.deepEqual(await first(0), ['chat', 1]);
    assert.deepEqual(await first(2), ['chat', 3]);
    assert.equal((await first(1_000_000))[0], 'reset');
});

await step('versions', async () => {
    await page.getByRole('button', { name: 'Another answer' }).click();
    await page.getByRole('menuitem', { name: /Fake Small/ }).click();
    await page.getByText('2 of 2').waitFor();
    await answersDone();
    await page.getByRole('button', { name: 'Previous version' }).click();
    await page.getByText('1 of 2').waitFor();
    await page.getByRole('button', { name: 'Edit', exact: true }).first().click();
    await page.getByRole('textbox', { name: 'Edit the question' }).fill('Tell me everything about the fair');
    await page.getByRole('button', { name: 'Ask again' }).click();
    await page.getByRole('heading', { name: 'Part 1' }).waitFor();
});

await step('queue', async () => {
    await composer.fill('Second question');
    await composer.press('Enter');
    await composer.fill('Third question');
    await composer.press('Enter');
    await page.getByText('Next in line').waitFor();
    await shot('queue');
    await page.getByText('That is all for “Third question”').waitFor({ timeout: 40_000 });
    await shot('code');
});

await step('stop', async () => {
    await composer.fill('A long answer please');
    await composer.press('Enter');
    await page.getByRole('heading', { name: 'Part 2' }).first().waitFor();
    await page.getByRole('button', { name: 'Stop', exact: true }).click();
    await page.getByText('Stopped.').waitFor();
    await shot('stopped');
});

await step('failure', async () => {
    await composer.fill('fail now');
    await composer.press('Enter');
    await page.getByRole('alert').waitFor({ timeout: 30_000 });
    await check('failure');
});

await step('folder', async () => {
    await page.getByRole('button', { name: 'New folder' }).click();
    await page.getByLabel('Name').fill('Spring fair');
    await page.getByLabel('Rules for answers').fill('Answer briefly.');
    await check('folder');
    await page.getByRole('button', { name: 'Create', exact: true }).click();
    await page.waitForURL(/folder=/);
    await page.getByRole('link', { name: 'What do we take to the fair?' }).click();
    await page.waitForURL(/\/c\//);
    await page.getByRole('main').getByRole('button', { name: 'Chat menu' }).click();
    await page.getByRole('menuitem', { name: 'Move to a folder' }).click();
    await shot('move');
    await page.getByRole('menuitemradio', { name: 'Spring fair' }).click();
    await page.getByRole('main').getByRole('link', { name: 'Spring fair' }).waitFor();
});

await step('search', async () => {
    await page.keyboard.press('Control+k');
    await shot('palette');
    await page.keyboard.type('third');
    await page.getByRole('option').first().waitFor();
    await check('search');
    await page.keyboard.press('Enter');
    await page.waitForURL(/at=/);
    await shot('found');
});

await step('artifact', async () => {
    await page.goto(base);
    await composer.fill('make a page about the fair');
    await composer.press('Enter');
    await page.waitForURL(/\/c\//);
    const frame = page.frameLocator('iframe');
    await frame.getByRole('heading', { name: 'Fair calculator' }).waitFor();
    await frame.getByRole('button', { name: 'Double' }).click();
    await frame.getByText('24 cups').waitFor();
    await answersDone();
    await check('artifact');
    await page.getByRole('button', { name: 'Edit by hand' }).click();
    await frame.getByRole('heading', { name: 'Fair calculator' }).click();
    await page.getByText('Text size').waitFor();
    await check('artifact-edit');
});

await step('sheet', async () => {
    await page.goto(base);
    await composer.fill('make a table of prices');
    await composer.press('Enter');
    await page.waitForURL(/\/c\//);
    await page.getByText('205').first().waitFor();
    await answersDone();
    await check('sheet');
});

await step('loop', async () => {
    await page.goto(`${base}/loops`);
    await check('loops-empty');
    await page.getByRole('button', { name: 'New loop' }).click();
    await page.getByLabel('What should repeat and when?').fill('Every Monday at nine collect the news about fairs');
    await page.getByRole('button', { name: 'Fill in the form' }).click();
    await page.getByLabel('Name', { exact: true }).waitFor();
    assert.equal(await page.getByLabel('Name', { exact: true }).inputValue(), 'News about fairs');
    await check('loop-new');
    await page.getByRole('button', { name: 'Try it once' }).click();
    await page.getByText('That is all for').waitFor();
    await page.getByRole('switch', { name: 'The loop is on' }).click();
    await page.getByText('Next run:').waitFor();
    await page.getByRole('button', { name: 'Run now' }).click();
    await page.getByRole('heading', { name: /Result of/ }).waitFor();
    await page.getByText('That is all for').waitFor();
    await check('loop');
    await page.goto(`${base}/loops`);
    await page.getByRole('link', { name: 'News about fairs' }).waitFor();
    await check('loops');
});

await step('inbox', async () => {
    await page.waitForTimeout(12_000);
    await page.goto(`${base}/inbox`);
    await page.getByRole('main').getByText('News about fairs').first().waitFor();
    await check('inbox');
});

await step('skill', async () => {
    await page.goto(base);
    await page.goto(`${base}/skills`);
    await page.getByRole('button', { name: 'Take', exact: true }).first().click();
    await page.getByRole('link', { name: 'Short summary' }).waitFor();
    await check('skills');
    await page.goto(`${base}/skills/new`);
    await page.getByLabel('Name', { exact: true }).fill('Fair plan');
    await page.getByLabel('How to do it').fill('Start with the numbers.');
    await page.getByRole('button', { name: 'Add a field' }).click();
    await page.getByLabel('Name of the field').fill('City');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.waitForURL(/\/skills\/(?!new)/);
    await check('skill');
    await page.goto(base);
    await composer.pressSequentially('/fair');
    await page.getByRole('option', { name: /Fair plan/ }).waitFor();
    await shot('skill-pick');
    await composer.press('Enter');
    await page.getByLabel('City').fill('Gdansk');
    await shot('skill-run');
    await page.getByRole('button', { name: 'Send' }).click();
    await page.waitForURL(/\/c\//);
    await answersDone();
    await page.getByText('City: Gdansk').first().waitFor();
    await shot('skill-answer');
});

await step('memory', async () => {
    await page.goto(`${base}/settings/memory`);
    await page.getByLabel('What to remember').fill('Prices in euros');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByText('Prices in euros').waitFor();
    await check('memory');
});

await step('pages', async () => {
    for (const name of [
        'usage',
        'settings',
        'settings/notifications',
        'team',
        'team/spending',
        'archive',
        'library',
        'operator/accounts',
        'operator/spending',
    ]) {
        await page.goto(`${base}/${name}`);
        await page.getByRole('main').getByRole('heading').first().waitFor();
        await check(name.replace('/', '-'));
    }
    await page.goto(`${base}/team`);
    await page.getByLabel('Invite by email').fill('friend@example.com');
    await page.getByRole('button', { name: 'Invite' }).click();
    await page.getByText('We sent the invitation').waitFor();
    await shot('invited');
    await page.goto(`${base}/nowhere`);
    await shot('not-found');
});

await step('dark-and-phone', async () => {
    await page.goto(`${base}/settings`);
    await page.getByRole('combobox', { name: 'Look' }).click();
    await page.getByRole('option', { name: 'Dark' }).click();
    await page.getByRole('button', { name: 'Spring fair', exact: true }).click();
    await page.getByRole('link', { name: 'What do we take to the fair?' }).click();
    await page.waitForURL(/\/c\//);
    await check('chat-dark');
    await page.setViewportSize({ width: 390, height: 844 });
    await check('phone-chat-dark');
    await page.evaluate(() => localStorage.setItem('theme', 'light'));
    await page.reload();
    await shot('phone-chat');
    await page.getByRole('button', { name: 'Chats' }).click();
    await check('phone-drawer');
    await page.getByRole('link', { name: 'New chat', exact: true }).click();
    await shot('phone-new');
});

await step('language', async () => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${base}/settings`);
    await page.getByRole('combobox', { name: 'Language' }).click();
    await page.getByRole('option', { name: 'Русский' }).click();
    await page.waitForFunction(() => document.documentElement.lang === 'ru');
    await page.goto(base);
    await shot('russian');
});

console.log(problems.length ? `PROBLEMS\n${[...new Set(problems)].join('\n')}` : 'no problems');
await browser.close();
process.exit(problems.length ? 1 : 0);
