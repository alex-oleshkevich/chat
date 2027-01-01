// Runs against a server with an empty database, the development keys of Clerk and provider.mjs beside it.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';

import AxeBuilder from '@axe-core/playwright';
import { clerkSetup, setupClerkTestingToken } from '@clerk/testing/playwright';
import { chromium, devices } from 'playwright';

import { frames } from './frames.mjs';

const base = process.env.APP_URL ?? 'http://localhost:8000';
const shots = process.env.SHOTS ?? 'storage/app/shots';
const provider = process.env.PROVIDER_URL ?? 'http://127.0.0.1:4010/v1';
const app = process.env.APP_BIN ?? './target/debug/chat';
// Clerk sends no letters to such addresses, their code is always 424242.
const email = `walk-${Date.now()}+clerk_test@example.com`;
const guestEmail = `mark-${Date.now()}+clerk_test@example.com`;
const password = `walk-${crypto.randomUUID()}`;

mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
const page = await context.newPage();
await clerkSetup({ dotenv: false });
await setupClerkTestingToken({ context });
page.setDefaultTimeout(60_000);
const problems = [];
let offline = false;
page.on('console', (message) => {
    const expected =
        offline ||
        page.url().endsWith('/nowhere') ||
        / 402 /.test(message.text()) ||
        /^(Executing inline event handler|Blocked script execution)/.test(message.text());
    if (message.type() === 'error' && !expected) {
        problems.push(`${page.url()} ${message.text()}`);
    }
});
page.on('pageerror', (error) => problems.push(`${page.url()} ${error.stack}`));

// What the walk has opened is opened once more on a touch screen.
const opened = new Set();
page.on('framenavigated', (frame) => {
    const { pathname } = new URL(frame.url());
    if (frame === page.mainFrame() && /^\/(c|a|skills|loops|photo|video|sound)\/\w{20,}(\/edit)?$/.test(pathname)) {
        opened.add(pathname);
    }
});

const composer = page.getByRole('textbox', { name: 'Message', exact: true });
// Several answers have a button each, and the last one stops them all.
const answersDone = () => page.getByRole('button', { name: 'Stop', exact: true }).last().waitFor({ state: 'hidden' });

async function shot(name, on = page) {
    await on.waitForTimeout(250);
    await on.screenshot({ path: `${shots}/${name}.png` });
}

/** The artifact that stands on the page of a chat. */
async function uidOf(on, chat) {
    const answer = await on.request.get(`${chat}/messages`);

    return (await answer.json()).messages.flatMap((message) => message.artifacts).at(-1).uid;
}

async function check(name, on = page) {
    await shot(name, on);
    const { violations } = await new AxeBuilder({ page: on }).analyze();
    for (const violation of violations) {
        problems.push(
            `axe ${name}: ${violation.id} ${violation.nodes.map((node) => node.html.slice(0, 160)).join(' | ')}`,
        );
    }
}

// ONLY=photo,video walks through these steps and those they need.
const needed = ['landing', 'sign-up', 'admin', 'first-chat'];
const only = process.env.ONLY?.split(',');
if (only?.some((name) => ['touch', 'turned'].includes(name))) {
    needed.push('photo', 'artifact', 'research', 'video', 'sound', 'skill');
}

if (only?.includes('share')) {
    needed.push('skill', 'skill-link');
}

async function step(name, work) {
    if (only && ![...needed, ...only].includes(name)) {
        return;
    }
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

await step('landing', async () => {
    await page.goto(base);
    await page.getByRole('heading', { name: 'One chat for every AI model you use' }).waitFor();
    await check('landing');
    await page.screenshot({ path: `${shots}/landing-full.png`, fullPage: true });
    await page.getByRole('button', { name: 'Make the quote' }).click();
    await page.getByText('The quote is ready as a document').waitFor();
    await page.getByRole('button', { name: 'Remind Olena about the unpaid invoice' }).click();
    await shot('landing-reminder');
    await page.getByRole('button', { name: 'Watch the prices of three competitors' }).click();
    await shot('landing-prices');
    await page.getByRole('button', { name: 'Make a price list for our bakery' }).click();
    await shot('landing-menu');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${shots}/landing-phone.png`, fullPage: true });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    await page.setViewportSize({ width: 1440, height: 900 });
});

await step('legal', async () => {
    await page.goto(base);
    await page.getByRole('link', { name: 'Privacy' }).click();
    await page.getByRole('heading', { name: 'Privacy policy' }).waitFor();
    await check('legal');
    await page.goto(base);
});

await step('sign-up', async () => {
    await page.getByRole('button', { name: 'Create an account' }).first().click();
    await page.getByLabel('Email address').fill(email);
    await shot('register');
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByRole('textbox', { name: /code/i }).pressSequentially('424242');
    await page.getByText('The models are on their way').waitFor();
    await page.goto(`${base}/admin`);
    await page.waitForURL(/\/admin\/login$/);
});

await step('sign-in', async () => {
    await page.goto(`${base}/settings/access`);
    await page.getByText(email).first().waitFor();
    await shot('access');
    await page.goto(base);
    await page
        .getByRole('button', { name: email.split('@')[0] })
        .last()
        .click();
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
    await page.getByLabel('Email address').fill(email);
    await shot('login');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByText('The models are on their way').waitFor();
});

const office = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
office.setDefaultTimeout(60_000);
office.on('pageerror', (error) => problems.push(`${office.url()} ${error.stack}`));

await step('admin', async () => {
    const said = execFileSync(app, ['admin', 'rita@example.com', '--name', 'Rita'], { encoding: 'utf8' });
    await office.goto(said.match(/https?:\S+\/admin\/\S+/)[0]);
    await office.getByLabel('Password', { exact: true }).fill('a very long password');
    await office.getByRole('button').last().click();
    await office.waitForURL(/\/admin$/);
    await check('admin-empty', office);
    await office.goto(`${base}/admin/models`);
    await office.getByRole('button', { name: 'Connect a provider' }).click();
    await office.getByRole('combobox', { name: 'Provider' }).click();
    await office.getByRole('option', { name: 'OpenAI-compatible' }).click();
    await office.getByLabel('Name', { exact: true }).fill('Test provider');
    await office.getByLabel('Address').fill(provider);
    await shot('admin-connect', office);
    await office.getByRole('button', { name: 'Check and connect' }).click();
    const add = async (name, input, output) => {
        await office.getByRole('button', { name: 'Add a model' }).click();
        await office.getByRole('option', { name }).click();
        await office.getByLabel('Input, $ per million').fill(input);
        await office.getByLabel('Output, $ per million').fill(output);
        await office.getByLabel('Cache read, $ per million').fill('0');
        await office.getByLabel('Cache write, $ per million').fill('0');
        await shot('admin-price', office);
        await office.getByRole('button', { name: 'Add', exact: true }).click();
        await office.getByRole('dialog').waitFor({ state: 'hidden' });
    };
    await add('Fake Large', '0.4', '2');
    await add('Fake Small', '0.1', '0.5');

    const colleague = await office.context().newPage();
    await colleague.goto(`${base}/admin/models`);
    await colleague.getByRole('button', { name: 'Actions: Fake Small' }).click();
    await colleague.getByRole('menuitem', { name: 'Remove' }).click();
    await colleague.getByRole('switch', { name: 'Fake Small' }).waitFor({ state: 'detached' });
    await colleague.close();
    await office.getByRole('switch', { name: 'Fake Small' }).click();
    await office.getByText('The model is in use or already removed.').waitFor();
    await office.getByRole('switch', { name: 'Fake Small' }).waitFor({ state: 'detached' });
    await add('Fake Small', '0.1', '0.5');

    for (const [purpose, name, price] of [
        ['Voice', 'Fake Voice', '1000 letters, $'],
        ['Hearing', 'Fake Ear', 'One minute, $'],
        ['Pictures', 'Fake Brush', 'One picture, $'],
        ['Video', 'Fake Film', 'One second, $'],
        ['Meaning', 'Fake Sense'],
    ]) {
        await office.getByRole('button', { name: 'Add a model' }).click();
        await office.getByRole('button', { name: purpose, exact: true }).click();
        await office.getByRole('option', { name }).click();
        if (price) {
            await office.getByLabel(price).fill('0.01');
        }
        await office.getByRole('button', { name: 'Add', exact: true }).click();
        await office.getByRole('dialog').waitFor({ state: 'hidden' });
    }
    await office.getByRole('switch', { name: 'Fake Small' }).click();
    await office.getByRole('switch', { name: 'Fake Small', checked: false }).waitFor();
    await office.getByRole('searchbox', { name: 'Find a model' }).fill('small');
    await office.getByRole('switch', { name: 'Fake Large' }).waitFor({ state: 'detached' });
    // The switch turns before the server knows, and a model that is off cannot be chosen below.
    const turnedOn = office.waitForResponse((answer) => /\/admin\/models\/\d+\/open$/.test(answer.url()));
    await office.getByRole('switch', { name: 'Fake Small' }).click();
    await turnedOn;
    await office.getByRole('switch', { name: 'Fake Small', checked: true }).waitFor();
    await office.getByRole('searchbox', { name: 'Find a model' }).fill('');
    await office.getByRole('button', { name: 'Internet search: not chosen', exact: true }).click();
    await office.getByRole('option', { name: 'Fake Small' }).click();
    await office.getByRole('button', { name: 'Internet search: Fake Small', exact: true }).waitFor();
    await check('admin-models', office);

    await office.getByRole('button', { name: 'Try: Speech to text' }).click();
    await office.getByRole('button', { name: 'Record', exact: true }).click();
    await office.getByText('Listening…').waitFor();
    await office.getByText('0:01').waitFor();
    await office.getByRole('button', { name: 'Stop' }).click();
    await office.getByRole('button', { name: 'Recognize' }).click();
    await office.getByText('What do we take to the fair?').waitFor();
    await check('admin-trial', office);
    await office.keyboard.press('Escape');
    await office.getByRole('button', { name: 'Try: Usual chat' }).click();
    await office.getByRole('textbox', { name: 'Your text' }).fill('What do we take?');
    await office.getByRole('button', { name: 'Model: Fake Large' }).click();
    await office.getByRole('option', { name: 'Fake Small' }).click();
    await office.getByRole('button', { name: 'Ask the model' }).click();
    await office.getByRole('button', { name: 'Make the first choice' }).click();
    await office.getByRole('dialog').getByText('First choice').waitFor();
    await office.keyboard.press('Escape');
    await office.getByRole('button', { name: 'Usual chat: Fake Small', exact: true }).click();
    await office.getByRole('option', { name: 'Fake Large' }).click();
    await office.getByRole('button', { name: 'Usual chat: Fake Large', exact: true }).waitFor();
});

let fair;
await step('first-chat', async () => {
    await page.goto(base);
    await composer.fill('What do we take to the fair?');
    await check('new-chat');
    await composer.press('Enter');
    await page.waitForURL(/\/c\//);
    fair = page.url();
    await shot('streaming');
    await answersDone();
    await check('chat');
    assert.ok(!(await page.locator('body').innerText()).includes('$'));
    await page.reload();
    await page.getByText('That is all for').waitFor();
});

await step('voice', async () => {
    await page.getByRole('button', { name: 'Say it by voice' }).click();
    const finish = page.getByRole('button', { name: 'Finish and write it down' });
    await finish.waitFor();
    await page.waitForTimeout(600);
    await check('dictation');
    await finish.click();
    await page.waitForFunction(() => document.querySelector('textarea')?.value === 'What do we take to the fair?');
    await composer.fill('');
    await page.waitForTimeout(400);
    // What was said is not lost when the words do not come.
    const kept = page.getByRole('button', { name: 'Write it down', exact: true });
    await page.route('**/voice', (route) => route.abort());
    offline = true;
    await page.getByRole('button', { name: 'Say it by voice' }).click();
    await finish.waitFor();
    await page.waitForTimeout(600);
    await finish.click();
    await kept.waitFor();
    await page.unroute('**/voice');
    await page.reload();
    offline = false;
    await kept.waitFor();
    assert.equal(await composer.inputValue(), '');
    await check('dictation-kept');
    await page.setViewportSize({ width: 390, height: 844 });
    await shot('dictation-kept-phone');
    await kept.click();
    await page.waitForFunction(() => document.querySelector('textarea')?.value === 'What do we take to the fair?');
    await composer.fill('');

    const bar = page.getByRole('group', { name: 'Reading aloud' });
    const place = bar.getByRole('slider');
    await page.getByRole('button', { name: 'Read aloud' }).last().click();
    await page.waitForFunction(() => Number(document.querySelector('[role=group] .slider')?.value) > 0.2);
    await bar.getByRole('button', { name: 'Pause' }).click();
    await check('reading-phone');
    await page.setViewportSize({ width: 1440, height: 900 });
    await check('reading');
    const paused = await place.inputValue();
    await page.waitForTimeout(500);
    assert.equal(await place.inputValue(), paused);
    await place.fill('0');
    assert.equal(await place.inputValue(), '0');
    await bar.getByRole('button', { name: /^Speed 1/ }).click();
    await bar.getByRole('button', { name: 'Speed 1.25' }).waitFor();
    await bar.getByRole('button', { name: 'Play' }).click();
    await bar.waitFor({ state: 'hidden' });
});

let cup;
let picture;
let calculator;
await step('photo', async () => {
    const wide = await page.evaluate(() => {
        const canvas = document.createElement('canvas');
        [canvas.width, canvas.height] = [1200, 800];
        const context = canvas.getContext('2d');
        context.fillStyle = '#e8e4da';
        context.fillRect(0, 0, 1200, 800);
        context.fillStyle = '#b4532a';
        context.fillRect(450, 250, 300, 300);

        return canvas.toDataURL('image/jpeg').split(',')[1];
    });
    picture = Buffer.from(wide, 'base64');
    await page.goto(`${base}/library`);
    await page.locator('input[type=file]').setInputFiles({ name: 'cup.jpg', mimeType: 'image/jpeg', buffer: picture });
    await page.getByRole('button', { name: 'cup.jpg' }).first().click();
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.waitForURL(/\/photo\//);
    cup = new URL(page.url()).pathname;
    await page.getByRole('button', { name: /^Square/ }).click();
    await check('photo-crop');
    await page.getByRole('button', { name: 'Text', exact: true }).click();
    await page.getByRole('textbox', { name: 'Words on the picture' }).fill('Handmade cups');
    await check('photo-text');
    await page.getByRole('button', { name: 'Size', exact: true }).click();
    await page.getByLabel('Width').fill('400');
    await page.getByRole('button', { name: 'Color', exact: true }).click();
    await page.getByRole('button', { name: 'Warm', exact: true }).click();
    await page.getByLabel(/^Brightness/).fill('30');
    await check('photo-color');
    await page.getByRole('button', { name: 'Undo' }).click();
    assert.equal(await page.getByLabel(/^Brightness/).inputValue(), '4');
    await page.getByRole('button', { name: 'Redo' }).click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByRole('link', { name: 'version 2' }).waitFor();
    const size = () =>
        page.evaluate(async () => {
            const image = new Image();
            image.src = location.pathname.replace('/photo/', '/files/');
            await image.decode();

            return [image.naturalWidth, image.naturalHeight];
        });
    assert.deepEqual(await size(), [400, 400]);

    await page.getByRole('link', { name: 'Original' }).click();
    await page.waitForFunction(() => document.querySelector('a[aria-current=true]')?.innerText === 'Original');
    await page.getByRole('button', { name: 'Erase', exact: true }).first().click();
    const place = await page.getByRole('img', { name: 'Paint here' }).boundingBox();
    await page.mouse.move(place.x + place.width * 0.4, place.y + place.height / 2);
    await page.mouse.down();
    await page.mouse.move(place.x + place.width * 0.6, place.y + place.height / 2, { steps: 8 });
    await page.mouse.up();
    await check('photo-erase');
    await page.getByRole('button', { name: 'Erase', exact: true }).last().click();
    await page.getByRole('link', { name: /version 3/ }).waitFor();
    assert.deepEqual(await size(), [1200, 800]);
    await shot('photo-erased');
    await page.setViewportSize({ width: 390, height: 844 });
    await check('photo-phone');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    await page.setViewportSize({ width: 1440, height: 900 });
    // Three versions were opened in between, and one click still leads out.
    await page.getByRole('button', { name: 'Library' }).click();
    await page.waitForURL(/\/library/);
    await page.goto(fair);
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

// The page that asked is gone, and another device takes over.
await step('devices', async () => {
    const chat = page.url();
    const accepted = () => page.waitForResponse((answer) => answer.url().endsWith('/queue') && answer.ok());
    await composer.fill('A long answer please');
    await composer.press('Enter');
    await page.getByRole('button', { name: 'Stop', exact: true }).waitFor();
    await composer.fill('Asked and left');
    await Promise.all([accepted(), composer.press('Enter')]);
    // This page closes before it hears that the question has arrived.
    await composer.fill('Asked and left again');
    const arrived = new Promise((resolve) => page.route('**/queue', (route) => route.fetch().then(resolve)));
    await Promise.all([arrived, composer.press('Enter')]);
    await page.goto('about:blank');
    await page.unroute('**/queue');

    const { cookies } = await context.storageState();
    const phone = await browser.newContext({
        storageState: { cookies, origins: [] },
        viewport: { width: 390, height: 844 },
    });
    const other = await phone.newPage();
    other.setDefaultTimeout(90_000);
    await other.goto(chat);
    await other.getByText('Next in line').waitFor();
    await check('queue-phone', other);
    await other.getByText('That is all for “Asked and left again”').waitFor();
    assert.equal(await other.getByText('That is all for “Asked and left”').count(), 1);

    const kept = (on) =>
        on.waitForResponse((answer) => answer.url().includes('/drafts/') && answer.request().method() === 'PUT');
    const field = other.getByRole('textbox', { name: 'Message', exact: true });
    await Promise.all([kept(other), field.pressSequentially('Begun on the phone')]);
    await page.goto(chat);
    await page.waitForFunction(() => document.querySelector('textarea')?.value === 'Begun on the phone');

    // Both devices type at once, and neither loses a word.
    await phone.setOffline(true);
    await field.pressSequentially(', offline');
    await Promise.all([kept(page), composer.fill('Changed on the computer')]);
    await phone.setOffline(false);
    await other.waitForFunction(() => {
        const text = document.querySelector('textarea')?.value ?? '';

        return text.includes('Changed on the computer') && text.includes('Begun on the phone, offline');
    });
    await shot('draft-phone', other);
    // An earlier save may still be on its way, and the phone must stay until the empty one is there.
    const emptied = other.waitForResponse(
        async (answer) =>
            answer.url().includes('/drafts/') &&
            answer.request().method() === 'PUT' &&
            (await answer.json()).content === '',
    );
    await Promise.all([emptied, field.fill('')]);
    await phone.close();
    await page.reload();
    await page.waitForFunction(() => document.querySelector('textarea')?.value === '');

    // A question that never arrived comes back to the field.
    await composer.fill('Lost on the way');
    const lost = new Promise((resolve) => page.route('**/messages', resolve));
    await Promise.all([lost, composer.press('Enter')]);
    await page.goto('about:blank');
    await page.unroute('**/messages');
    await page.goto(chat);
    await page.waitForFunction(() => document.querySelector('textarea')?.value === 'Lost on the way');
    await composer.fill('');
});

await step('stop', async () => {
    await composer.fill('A long answer please');
    await composer.press('Enter');
    await page.getByRole('heading', { name: 'Part 2' }).first().waitFor();
    // The server says that the question waits, and this comes later than the news that the line has stopped.
    const release = Promise.withResolvers();
    await page.route('**/queue', async (route) => {
        const response = await route.fetch();
        await release.promise;
        await route.fulfill({ response });
    });
    await composer.fill('Asked before the stop');
    await composer.press('Enter');
    await page.getByRole('button', { name: 'Stop', exact: true }).click();
    await page.getByText('Stopped.').waitFor();
    await page.getByRole('button', { name: 'Continue', exact: true }).waitFor();
    const late = page.waitForResponse((answer) => answer.url().endsWith('/queue'));
    release.resolve();
    await (await late).finished();
    await page.waitForTimeout(300);
    assert.ok(await page.getByRole('button', { name: 'Continue', exact: true }).isVisible());
    await page.unroute('**/queue');
    await page.getByRole('button', { name: 'Remove from the line' }).click();
    await page.getByText('Next in line').waitFor({ state: 'hidden' });
    await shot('stopped');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByText('That is all for “Continue from where').waitFor();
    await answersDone();
    assert.equal(await page.getByRole('button', { name: 'Continue', exact: true }).count(), 0);
});

await step('failure', async () => {
    await composer.fill('fail now');
    await composer.press('Enter');
    await page.getByRole('alert').waitFor({ timeout: 30_000 });
    await check('failure');
    await page.getByRole('button', { name: 'Ask another model' }).click();
    await shot('failure-models');
    await page.getByRole('menuitem', { name: 'Fake Small' }).click();
    // An older question already reads “2 of 2”, and a chat does not move while it answers: wait for this answer to
    // start and to end.
    await page.getByRole('button', { name: 'Stop', exact: true }).last().waitFor();
    await answersDone();
    await page.getByRole('alert').waitFor();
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

await step('folder-memory', async () => {
    const settings = page.getByRole('button', { name: 'Folder settings' });
    const memory = page.getByRole('textbox', { name: 'Memory of the folder' });
    const row = page.getByRole('button', { name: /^Winter fair/ });

    await page.getByRole('button', { name: 'New folder' }).click();
    await page.getByLabel('Name').fill('Winter fair');
    await page.getByRole('button', { name: 'Create', exact: true }).click();
    await page.waitForURL(/folder=/);
    await page.getByRole('main').getByRole('button', { name: 'Winter fair' }).waitFor();
    await check('folder-new-chat');
    await composer.fill('Remember: the organizer pays late');
    await composer.press('Enter');
    await page.waitForURL(/\/c\//);
    await answersDone();
    await page.getByText('Remembered in the folder “Winter fair”').waitFor();
    await check('folder-remembered');

    await row.hover();
    await settings.last().click();
    await page.getByRole('tab', { name: 'Memory' }).click();
    await memory.waitFor();
    assert.equal(await memory.inputValue(), 'the organizer pays late');
    await memory.fill('the organizer pays late\nThe stand is number 12');
    await page.getByRole('switch', { name: 'Use the memory for all chats too' }).click();
    await check('folder-memory');
    await page.getByRole('tab', { name: 'Files' }).click();
    await check('folder-files');
    await page.getByRole('tab', { name: 'Rules' }).click();
    await check('folder-rules');
    await page.getByRole('textbox', { name: 'Rules for answers' }).fill('Answer briefly.');
    await page.getByRole('tab', { name: 'Memory' }).click();
    await page.setViewportSize({ width: 390, height: 700 });
    await shot('folder-memory-phone');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await memory.waitFor({ state: 'hidden' });
    await row.hover();
    await settings.last().click();
    await page.getByRole('tab', { name: 'Memory' }).click();
    await memory.waitFor();
    assert.match(await memory.inputValue(), /number 12$/);
    assert.equal(await page.getByRole('switch').isChecked(), false);
    await page.getByRole('tab', { name: 'Rules' }).click();
    assert.equal(await page.getByRole('textbox', { name: 'Rules for answers' }).inputValue(), 'Answer briefly.');
    await page.keyboard.press('Escape');

    const place = page.getByRole('main').getByRole('link', { name: 'Winter fair' });
    await page.getByRole('main').getByRole('button', { name: 'Chat menu' }).click();
    await page.getByRole('menuitem', { name: 'Move to a folder' }).click();
    await page.getByRole('menuitemradio', { name: 'No folder' }).click();
    const moved = page.getByText('Chat moved.');
    await moved.waitFor();
    await place.waitFor({ state: 'hidden' });
    // The message comes in slowly, and stays while the mouse is on it.
    await moved.hover();
    await page.waitForTimeout(500);
    await check('folder-moved');
    await page.getByRole('button', { name: 'Undo' }).click();
    await place.waitFor();
    // A message that goes away gives the focus back.
    await moved.waitFor({ state: 'detached' });
});

await step('copy', async () => {
    await page.goto(fair);
    const answer = page.locator('[data-message-id]').filter({ hasText: 'That is all for' }).last();
    await answer.getByRole('button', { name: 'Copy', exact: true }).click();
    await page.getByRole('button', { name: 'Copied' }).waitFor();
    const kinds = await page.evaluate(async () => {
        const [item] = await navigator.clipboard.read();

        return Promise.all(['text/plain', 'text/html'].map(async (type) => (await item.getType(type)).text()));
    });
    assert.match(kinds[0], /\*\*do not change\*\*/);
    assert.match(kinds[1], /<strong[^>]*>do not change<\/strong>/);
    assert.match(kinds[1], /<table[^>]*border="1"/);
});

await step('search', async () => {
    await page.goto(fair);
    await page.getByRole('button', { name: 'Contents and search in this chat' }).click();
    await page.getByRole('list', { name: 'Questions' }).getByRole('button').first().waitFor();
    await check('contents');
    await page.getByRole('searchbox', { name: 'Find in this chat' }).fill('do not change');
    const places = page.getByRole('list', { name: 'Found' }).getByRole('button');
    await places.locator('mark').first().waitFor();
    await check('contents-found');
    await places.first().click();
    await page.waitForFunction(() => CSS.highlights.has('found'));
    await shot('contents-place');
    await page.keyboard.press('Control+k');
    await shot('palette');
    await page.keyboard.type('third');
    await page.getByRole('option').first().waitFor();
    await check('search');
    await page.keyboard.press('Enter');
    await page.waitForURL(/at=/);
    await shot('found');
    // New texts are understood every twenty seconds.
    await page.waitForTimeout(25_000);
    await page.keyboard.press('Control+k');
    await page.keyboard.type('street market');
    await page.getByText('Close in meaning').waitFor();
    await check('search-meaning');
    await page.keyboard.press('Escape');
});

await step('depth', async () => {
    await page.goto(base);
    await page.getByRole('button', { name: 'How to answer: Usual answer' }).click();
    await shot('depth');
    await page.getByRole('menuitemradio', { name: /^Think longer/ }).click();
    await composer.fill('Is the fair worth it?');
    await composer.press('Enter');
    await page.waitForURL(/\/c\//);
    await page.getByRole('main').getByText('Think longer').first().waitFor();
    await answersDone();
    await check('depth-asked');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'How to answer: Think longer' }).click();
    await page.getByRole('menuitemradio', { name: /^Usual answer/ }).click();
    await page.setViewportSize({ width: 1440, height: 900 });
});

async function trial(dollars) {
    await office.goto(`${base}/admin/plans`);
    await office.getByLabel('Quota, $, once').fill(dollars);
    await office.getByRole('button', { name: 'Save', exact: true }).click();
    await office.getByRole('button', { name: 'Cancel', exact: true }).waitFor({ state: 'hidden' });
}

await step('research', async () => {
    await trial('1');
    await page.goto(base);
    await page.getByRole('button', { name: /^How to answer/ }).click();
    await page.getByRole('menuitemradio', { name: /^Deep research/ }).click();
    await composer.fill('Which kiln fits a flat?');
    await composer.press('Enter');
    const start = page.getByRole('dialog');
    await start.getByRole('combobox', { name: 'Cost' }).waitFor();
    await check('research-start');
    await start.getByRole('button', { name: 'Outline' }).click();
    await start.getByRole('textbox', { name: 'Part 1' }).fill('What does a kiln cost?');
    await check('research-plan');
    await page.setViewportSize({ width: 390, height: 844 });
    await shot('research-plan-phone');
    await start.getByRole('button', { name: 'Back' }).click();
    await shot('research-start-phone');
    await page.setViewportSize({ width: 1440, height: 900 });
    await start.getByRole('button', { name: 'Begin' }).click();
    await page.waitForURL(/\/c\//);
    await page.getByText('Part 2 of 3').waitFor();
    await check('research-search');
    await page.getByRole('button', { name: 'Enough, write the report' }).click();
    await page.getByRole('heading', { name: 'In short' }).waitFor();
    await answersDone();
    await check('research-report');
    const main = page.getByRole('main');
    assert.equal(await main.getByRole('link', { name: 'review' }).count(), 1);
    assert.equal(await main.getByRole('link', { name: 'discount' }).count(), 0);
    await main.getByRole('button', { name: 'Continue', exact: true }).click();
    await start.getByRole('button', { name: 'Begin' }).click();
    await page.getByText('2 of 2').waitFor();
    await answersDone();
    assert.equal(await main.getByRole('button', { name: 'Continue', exact: true }).count(), 0);
});

await step('compare', async () => {
    await page.goto(base);
    await page.getByRole('button', { name: 'How to answer: Usual answer' }).click();
    await page.getByRole('menuitem', { name: 'Compare models' }).click();
    const choices = page.getByRole('dialog').getByRole('checkbox');
    await choices.nth(0).click();
    await choices.nth(1).click();
    await check('compare-choice');
    await page.getByRole('button', { name: 'Turn on', exact: true }).click();
    await composer.fill('Which fair is better?');
    await composer.press('Enter');
    await page.waitForURL(/\/c\//);
    await answersDone();
    await page.getByRole('button', { name: 'Differences' }).waitFor();
    await check('compare');
    await page.setViewportSize({ width: 390, height: 844 });
    await check('compare-phone');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole('button', { name: 'Choose', exact: true }).click();
    await page.getByRole('button', { name: '1 more answer' }).waitFor();
    await page.getByRole('button', { name: 'Turn off the comparison' }).click();
});

await step('fork', async () => {
    await page.goto(fair);
    const start = async () => {
        const left = page.url();
        const answer = page.locator('[data-message-id]').filter({ hasText: 'That is all for' }).last();
        await answer.getByRole('button', { name: 'Continue in a new chat' }).click();
        await page.waitForURL((url) => url.pathname.startsWith('/c/') && url.href !== left);
    };
    await start();
    await composer.fill('Only cups this time');
    await composer.press('Enter');
    await page.getByText('That is all for “Only cups this time”').waitFor();
    await answersDone();
    await check('fork');
    await page.goBack();
    const forks = page.getByRole('list', { name: 'Chats started from here' });
    await forks.getByRole('link', { name: 'Only cups this time' }).waitFor();
    const list = page.getByRole('navigation', { name: 'Chats', exact: true });
    const inList = list.getByRole('link', { name: 'Only cups this time' });
    const toggle = list.getByRole('button', { name: 'Chats started from here' });
    await inList.waitFor();
    await toggle.click();
    await inList.waitFor({ state: 'detached' });
    await toggle.click();
    await inList.waitFor();
    await start();
    await page.setViewportSize({ width: 390, height: 844 });
    await check('fork-phone');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole('link', { name: /^Back to/ }).click();
    await page.waitForURL((url) => url.pathname === new URL(fair).pathname);
});

await step('temporary', async () => {
    await page.goto(base);
    // The words typed before the switch go along and leave nothing on the server.
    const drafts = async () => (await (await page.request.get(`${base}/drafts/new:0`)).json()).content;
    const kept = page.waitForResponse(
        (answer) => answer.request().method() === 'PUT' && answer.url().includes('/drafts/'),
    );
    await composer.fill('A gift nobody may know about');
    await kept;
    assert.equal(await drafts(), 'A gift nobody may know about');
    await page.getByRole('button', { name: 'Temporary chat' }).click();
    assert.equal(await composer.inputValue(), 'A gift nobody may know about');
    await page.waitForTimeout(2500);
    assert.equal(await drafts(), '');
    await check('temporary-new');
    await composer.press('Enter');
    await page.waitForURL(/\/c\//);
    await answersDone();
    await check('temporary');
    const listed = page.getByRole('navigation').getByRole('link', { name: 'A gift nobody may know about' });
    assert.equal(await listed.count(), 0);
    await page.setViewportSize({ width: 390, height: 844 });
    await check('temporary-phone');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    await page.setViewportSize({ width: 1440, height: 900 });
    await composer.fill('Not sent yet');
    await page.getByRole('button', { name: 'Keep the chat' }).click();
    await page.getByRole('button', { name: 'Share', exact: true }).waitFor();
    await listed.waitFor();
    assert.equal(await composer.inputValue(), 'Not sent yet');
    await composer.fill('');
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
    // What a tool answers to the model is not for people.
    assert.ok(await page.getByRole('button', { name: /^Made/ }).isDisabled());
    const chat = page.url();
    const region = page.getByRole('region', { name: 'Fair calculator' });
    const heading = (name) => frame.getByRole('heading', { name, exact: true });

    await region.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.waitForURL(/artifact=/);
    await heading('Fair calculator').click();
    const chip = page.getByRole('button', { name: 'Let go of the selected part' });
    await chip.waitFor();
    await check('studio');
    await page.getByLabel('Text size').fill('52');
    await page.getByRole('button', { name: 'Save', exact: true }).waitFor();
    // What was changed by hand is saved before the model reads the page.
    await composer.fill('make it calmer');
    await composer.press('Enter');
    await heading('Calm calculator').waitFor();
    await answersDone();
    assert.equal(await heading('Calm calculator').evaluate((node) => node.style.fontSize), '52px');
    await page.getByRole('button', { name: 'v3', exact: true }).waitFor();
    await chip.waitFor();
    await check('studio-changed');
    await chip.click();
    await chip.waitFor({ state: 'hidden' });
    await region.getByRole('button', { name: 'Source text' }).click();
    const source = page.getByRole('textbox', { name: 'Source text' });
    await source.getByText('Calm calculator').dblclick();
    await page.getByText(/^Line \d$/).waitFor();
    await check('studio-source');
    await page.getByRole('button', { name: 'Hide the chat' }).click();
    await composer.waitFor({ state: 'hidden' });
    await page.getByRole('heading', { level: 1, name: 'Fair calculator' }).waitFor();
    await page.getByRole('button', { name: 'Show the chat' }).click();
    await region.getByRole('button', { name: 'Edit', exact: true }).click();
    await heading('Calm calculator').click();
    await page.getByRole('button', { name: 'Bold' }).click();
    // The page hears of the change from the frame a moment later, and only then guards it.
    await page.getByRole('button', { name: 'Save', exact: true }).waitFor();
    const warning = page.getByRole('alertdialog', { name: 'Leave without saving?' });
    const weight = () => heading('Calm calculator').evaluate((node) => node.style.fontWeight);
    const bold = await weight();
    assert.ok(bold);
    // Neither the step back of the browser nor another view loses the work without a question.
    const studio = page.url();
    await page.evaluate(() => history.back());
    await warning.waitFor();
    assert.equal(page.url(), studio);
    await page.getByRole('button', { name: 'Cancel', exact: true }).last().click();
    await warning.waitFor({ state: 'hidden' });
    await region.getByRole('button', { name: 'Source text' }).click();
    await warning.waitFor();
    await page.getByRole('button', { name: 'Cancel', exact: true }).last().click();
    await warning.waitFor({ state: 'hidden' });
    assert.equal(await weight(), bold);
    await page.getByRole('button', { name: 'Back to the chat' }).click();
    await warning.waitFor();
    await check('leave');
    await page.getByRole('button', { name: 'Leave', exact: true }).click();
    await page.waitForURL(chat);
    await region.getByRole('button', { name: 'Close', exact: true }).waitFor();

    // On a phone the page has the whole screen for itself.
    await page.setViewportSize({ width: 390, height: 844 });
    calculator = `/a/${await uidOf(page, chat)}`;
    await page.goto(`${base}${calculator}?edit=true`);
    await heading('Calm calculator').click();
    await page.getByLabel('Say what to change').fill('say it is for two days');
    await page.getByRole('button', { name: 'Change', exact: true }).click();
    await heading('Fair calculator for two days').waitFor();
    await frame.getByRole('button', { name: 'Double' }).waitFor();
    await page.getByRole('button', { name: 'Undo' }).click();
    await heading('Calm calculator').waitFor();
    await page.getByRole('button', { name: 'Redo' }).click();
    await page.getByLabel('Leave a comment here').fill('Shorter, please');
    await page.getByRole('button', { name: 'Comment', exact: true }).click();
    await page.getByRole('button', { name: /Shorter, please/ }).waitFor();
    await check('artifact-phone');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByText('Saved as version 4.').waitFor();
    await heading('Fair calculator for two days').waitFor();
    await frame.getByRole('button', { name: 'Double' }).click();
    await frame.getByText('24 cups').waitFor();
    await page.setViewportSize({ width: 1440, height: 900 });
    await check('artifact-page');
});

await step('favorites', async () => {
    await page.goto(`${base}/library`);
    await page.getByRole('button', { name: 'Add to favorites' }).first().click();
    await page.getByRole('button', { name: 'Open', exact: true }).click();
    await page.waitForURL(/starred=true/);
    await page.getByRole('button', { name: 'Remove from favorites' }).waitFor();
    await check('favorites');
    assert.equal(await page.getByRole('link', { name: 'Favorites' }).getAttribute('aria-current'), 'page');
    await page.getByRole('button', { name: 'Remove from favorites' }).click();
    await page.getByText('No favorites yet').waitFor();
});

await step('library', async () => {
    await page.goto(`${base}/library`);
    await page
        .locator('input[type=file]')
        .setInputFiles({ name: 'rules.txt', mimeType: 'text/plain', buffer: Buffer.from('Come at nine') });
    await page.getByRole('button', { name: 'More about rules.txt' }).click();
    await page.getByRole('menuitem', { name: 'Rename' }).click();
    await page.getByRole('textbox', { name: 'Name' }).fill('Rules of the fair.txt');
    await check('library-rename');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    const more = page.getByRole('button', { name: 'More about Rules of the fair.txt' });
    await more.click();
    await shot('library-menu');
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await page.getByRole('button', { name: 'Undo' }).hover();
    await more.waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'Undo' }).click();
    await more.waitFor();
    await check('library');
});

await step('sheet', async () => {
    await page.goto(base);
    await composer.fill('make a table of prices');
    await composer.press('Enter');
    await page.waitForURL(/\/c\//);
    await page.getByText('205').first().waitFor();
    await answersDone();
    await check('sheet');

    const cells = page.locator('aside tbody tr');
    const count = cells.nth(1).locator('td').nth(2);
    await count.dblclick();
    await page.getByLabel('C2').fill('ten');
    await page.getByLabel('C2').press('Enter');
    assert.equal(await cells.nth(3).locator('td').nth(3).innerText(), '#VALUE!');
    await page.locator('aside').getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click();
    await count.dblclick();
    await page.getByLabel('C2').fill('1,000');
    await page.getByLabel('C2').press('Enter');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByText('12,580').waitFor();
    const [file] = await Promise.all([
        page.waitForEvent('download'),
        page.locator('aside').getByRole('button', { name: 'Download' }).click(),
    ]);
    assert.equal(file.suggestedFilename(), 'Fair prices.xlsx');
});

await step('card', async () => {
    await page.goto(base);
    await composer.fill('make a recipe of soup');
    await composer.press('Enter');
    await page.waitForURL(/\/c\//);
    await page.getByText('400 g').waitFor();
    await answersDone();
    await page.getByRole('button', { name: 'Portions +1' }).click();
    await page.getByText('600 g').waitFor();
    await page.getByRole('checkbox', { name: 'Tomatoes' }).check();
    await check('card');
    await page.reload();
    await page.getByRole('checkbox', { name: 'Tomatoes', checked: true }).waitFor();
    await office.goto(`${base}/admin/cards`);
    await office.getByText('Work in rounds').waitFor();
    await check('admin-cards', office);
});

let film;
await step('video', async () => {
    await page.goto(base);
    await composer.fill('make a video of cups');
    await composer.press('Enter');
    await page.waitForURL(/\/c\//);
    await page.getByText('about 10 % of your plan').waitFor();
    await shot('video-price');
    await page.getByRole('button', { name: 'Yes, do it' }).click();
    await page.getByText('The video is being made').waitFor();
    await answersDone();
    await check('video-ordered');
    await page.locator('main video').waitFor({ timeout: 60_000 });
    await page.getByText('The video is being made').waitFor({ state: 'hidden' });

    await page.getByRole('button', { name: 'Cut or join' }).click();
    await page.waitForURL(/\/video\//);
    const [start, end] = ['Start', 'End'].map((name) => page.getByRole('spinbutton', { name }));
    await page.waitForFunction(() => Number(document.querySelectorAll('input[type=number]')[1]?.value) > 2);
    await end.fill('2');
    await page.getByRole('button', { name: 'Add a video' }).click();
    await page.getByRole('menuitem', { name: /Cups/ }).first().click();
    const clips = page.getByRole('list', { name: 'Clips' }).getByRole('listitem');
    await clips.nth(1).click();
    await page.getByRole('button', { name: 'Split', exact: true }).click();
    await clips.nth(2).waitFor();
    await page.getByRole('button', { name: 'Undo' }).click();
    await clips.nth(2).waitFor({ state: 'detached' });
    await clips.nth(1).click();
    // The left end of the second clip, dragged with the mouse and set to a number.
    const grip = await page.locator('[data-end=from]').boundingBox();
    await page.mouse.move(grip.x + 5, grip.y + 20);
    await page.mouse.down();
    await page.mouse.move(grip.x + 60, grip.y + 20, { steps: 5 });
    await page.mouse.up();
    assert.ok(Number(await start.inputValue()) > 0);
    await start.fill('2');
    await check('video-cut');
    await page.getByRole('button', { name: 'To the beginning' }).click();
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await page.getByRole('button', { name: 'Pause', exact: true }).waitFor();
    // Both clips play one after another, and it stops by itself.
    await page.waitForTimeout(1500);
    await page.getByRole('button', { name: 'Play', exact: true }).waitFor();
    const cut = page.url();
    film = new URL(cut).pathname;
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.waitForURL((url) => /\/video\//.test(url.href) && url.href !== cut);
    await page.waitForFunction(() => {
        const length = document.querySelector('main video')?.duration;

        return length > 2.7 && length < 3.4;
    });
    await page.getByRole('button', { name: 'Back to the chat' }).click();
    await page.waitForURL(/\/c\//);
});

let greeting;
await step('sound', async () => {
    const rate = 8000;
    const wav = Buffer.alloc(44 + rate * 4 * 2);
    wav.write('RIFF', 0);
    wav.writeUInt32LE(wav.length - 8, 4);
    wav.write('WAVEfmt ', 8);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(rate, 24);
    wav.writeUInt32LE(rate * 2, 28);
    wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34);
    wav.write('data', 36);
    wav.writeUInt32LE(wav.length - 44, 40);
    for (let at = 0; at < rate * 4; at++) {
        wav.writeInt16LE(Math.round(Math.sin(at / 6) * 12_000 * Math.abs(Math.sin(at / 5000))), 44 + at * 2);
    }
    await page.goto(`${base}/library`);
    const uploaded = page.waitForResponse(
        (answer) => answer.url().endsWith('/files') && answer.request().method() === 'POST',
    );
    await page.locator('input[type=file]').setInputFiles({ name: 'greeting.wav', mimeType: 'audio/wav', buffer: wav });
    const { uid } = await (await uploaded).json();
    greeting = `/sound/${uid}`;
    await page.goto(base + greeting);
    await page.waitForFunction(() => document.querySelectorAll('input[type=number]')[1]?.value === '4');
    await page.getByRole('spinbutton', { name: 'End' }).fill('2');
    await page.getByRole('switch', { name: 'Begin and end quietly' }).click();
    await check('sound');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.waitForURL((url) => url.pathname.startsWith('/sound/') && !url.pathname.endsWith(uid));
    await page.waitForFunction(() => {
        const length = document.querySelector('audio')?.duration;

        return length > 1.8 && length < 2.3;
    });
});

await step('loop', async () => {
    await page.goto(`${base}/loops`);
    await check('loops-empty');
    await page.getByRole('button', { name: 'New task' }).click();
    await page.getByLabel('What should repeat and when?').fill('Every Monday at nine collect the news about fairs');
    await page.getByRole('button', { name: 'Fill in the form' }).click();
    await page.getByLabel('Name', { exact: true }).waitFor();
    assert.equal(await page.getByLabel('Name', { exact: true }).inputValue(), 'News about fairs');
    await check('loop-new');
    await page.getByRole('button', { name: 'Try it once' }).click();
    await page.waitForURL(/\/c\//);
    await page.getByText('That is all for').waitFor();
    await answersDone();
    await check('loop-result');
    await page
        .getByRole('main')
        .getByRole('link', { name: /^today/i })
        .click();
    await page.getByRole('button', { name: 'Turn on' }).click();
    await page.getByRole('switch', { name: 'News about fairs', checked: true }).waitFor();
    await check('loops');
    await page.getByRole('main').getByRole('link', { name: 'News about fairs' }).click();
    await check('loop');
    await page.getByRole('tab', { name: 'History' }).click();
    await page.getByRole('tabpanel').getByRole('link').first().waitFor();
    await check('loop-history');
    // The server closes a run up to ten seconds after its answer, and until then the task does not start again.
    while (await page.getByRole('tabpanel').getByText('Preparing a new result').isVisible()) {
        await page.waitForTimeout(1000);
        await page.reload();
        await page.getByRole('tab', { name: 'History' }).click();
        await page.getByRole('tabpanel').getByRole('link').first().waitFor();
    }
});

await step('bell', async () => {
    // A result seen in its own chat is no news, so the walk leaves before it is ready.
    await page.goto(`${base}/loops`);
    await page.getByRole('main').getByRole('link', { name: 'News about fairs' }).click();
    await page.getByRole('button', { name: 'Run now' }).click();
    await page.waitForURL(/\/c\//);
    await page.goto(base);
    await page.waitForTimeout(12_000);
    await page.goto(base);
    const chats = page.getByRole('navigation', { name: 'Chats' });
    await chats.getByRole('img', { name: 'Something new' }).waitFor();
    const bell = page.getByRole('button', { name: /^\d+ new$/ });
    await bell.click();
    const news = page.getByRole('dialog', { name: 'What is new' });
    await news.getByText('News about fairs').first().waitFor();
    await check('bell');
    await news
        .getByRole('link', { name: /News about fairs/ })
        .first()
        .click();
    await page.waitForURL(/\/c\//);
    await chats.getByRole('img', { name: 'Something new' }).waitFor({ state: 'hidden' });
});

await step('skill', async () => {
    await page.goto(base);
    await page.getByRole('button', { name: 'Short summary', exact: true }).click();
    await page.getByLabel('Text or link').waitFor();
    await check('skill-ready');
    await page.goto(`${base}/skills`);
    await page.getByRole('link', { name: 'Short summary' }).waitFor();
    await page.getByRole('button', { name: 'Take', exact: true }).first().click();
    await page.getByRole('link', { name: 'Reply to a letter' }).waitFor();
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

// The other person, signed in.
let visitor;

await step('skill-link', async () => {
    await page.goto(`${base}/skills`);
    await page.getByRole('link', { name: 'Fair plan' }).click();
    await page.getByRole('button', { name: 'Share', exact: true }).click();
    await page.getByRole('button', { name: 'By email' }).click();
    await page.getByLabel('Email', { exact: true }).fill('mark@example.com');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByRole('button', { name: 'Remove mark@example.com' }).waitFor();
    await check('skill-share-email');
    await page.getByRole('button', { name: 'Everyone with the link' }).click();
    await page.getByLabel('Email', { exact: true }).waitFor({ state: 'hidden' });
    await check('skill-share');
    const address = await page.getByLabel('Link', { exact: true }).inputValue();

    const visit = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await setupClerkTestingToken({ context: visit });
    const mark = await visit.newPage();
    mark.setDefaultTimeout(60_000);
    mark.on('pageerror', (error) => problems.push(`${mark.url()} ${error.stack}`));
    await mark.goto(address);
    await mark.getByRole('heading', { name: 'Fair plan' }).waitFor();
    assert.equal(await mark.evaluate(() => document.documentElement.scrollWidth), 390);
    await check('skill-page-phone', mark);
    await mark.setViewportSize({ width: 1440, height: 900 });
    await check('skill-page', mark);
    await mark.getByRole('button', { name: 'Take it' }).click();
    await mark.waitForURL(/\/login/);
    await mark.getByLabel('Email address').fill(guestEmail);
    await mark.getByRole('button', { name: 'Continue', exact: true }).click();
    await mark.getByLabel('Password', { exact: true }).fill(password);
    await mark.getByRole('button', { name: 'Continue', exact: true }).click();
    await mark.getByRole('textbox', { name: /code/i }).pressSequentially('424242');
    await mark.waitForURL(address);
    await mark.getByRole('button', { name: 'Take it' }).click();
    await mark.waitForURL(/\/\?skill=/);
    await mark.getByLabel('City').fill('Lviv');
    await shot('skill-taken', mark);
    await mark.getByRole('button', { name: 'Send' }).click();
    await mark.waitForURL(/\/c\//);
    visitor = await visit.storageState();
    await visit.close();

    await page.getByRole('button', { name: 'Close access' }).click();
    await page.getByLabel('Link', { exact: true }).waitFor({ state: 'hidden' });
    assert.equal((await page.request.get(address)).status(), 404);
});

// After the steps of the skill itself: this run leaves a chat with its title, and they look for the skill by name.
await step('skill-task', async () => {
    await page.goto(`${base}/skills`);
    await page.getByRole('main').getByRole('link', { name: 'Fair plan' }).click();
    await page.getByRole('button', { name: 'By schedule' }).click();
    const attempt = page.getByRole('button', { name: 'Try it once' });
    await attempt.waitFor();
    assert.ok(await attempt.isDisabled(), 'a required field is empty');
    await check('loop-skill');
    await page.getByLabel('City').fill('Gdansk');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByLabel('City').scrollIntoViewIfNeeded();
    await check('loop-skill-phone');
    await page.setViewportSize({ width: 1440, height: 900 });
    await attempt.click();
    await page.waitForURL(/\/c\//);
    await answersDone();
});

await step('memory', async () => {
    await page.goto(`${base}/settings/memory`);
    await page.getByRole('textbox', { name: 'How to answer you' }).fill('Answer briefly.');
    await page.getByRole('textbox', { name: 'Memory' }).fill('Prices in euros\nLives in Gdansk');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByText('Saved.').waitFor();
    await page.reload();
    assert.equal(await page.getByRole('textbox', { name: 'Memory' }).inputValue(), 'Prices in euros\nLives in Gdansk');
    await check('memory');
    await page.setViewportSize({ width: 390, height: 844 });
    await shot('memory-phone');
    await page.setViewportSize({ width: 1440, height: 900 });
});

await step('models', async () => {
    await page.goto(fair);
    await page.getByRole('button', { name: /^Model: / }).click();
    await page.getByRole('option', { name: 'Set up models' }).click();
    await page.waitForURL(/\/settings\/models$/);
    const star = page.getByRole('button', { name: /^Start new chats with / }).first();
    await star.click();
    await page.locator('button[aria-pressed=true][aria-label^="Start new chats with"]').waitFor();
    await check('settings-models');
    await star.click();
    await page.getByRole('button', { name: 'Video: Auto · Fake Film' }).click();
    await check('settings-models-open');
    await page.getByRole('option', { name: /^Fake Film/ }).click();
    await page.getByRole('button', { name: 'Video: Fake Film' }).waitFor();
    await page.reload();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Video: Fake Film' }).click();
    await shot('settings-models-phone');
    await page.getByRole('option', { name: /^Auto/ }).click();
    await page.getByRole('button', { name: 'Video: Auto · Fake Film' }).waitFor();
    await page.getByRole('button', { name: 'Listen' }).click();
    await page.locator('button[aria-label=Listen]:enabled').waitFor();
    await page.getByRole('combobox', { name: 'Voice' }).waitFor();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole('button', { name: 'Deep research: Auto · Fake Small' }).waitFor();

    // New chats start with the starred model, and a hidden one leaves the short list.
    const starred = page.getByRole('button', { name: 'Start new chats with Fake Small' });
    await starred.click();
    await page.getByRole('switch', { name: 'Fake Large' }).click();
    await page.getByRole('switch', { name: 'Fake Large', checked: false }).waitFor();
    await page.goto(base);
    await page.getByRole('button', { name: 'Model: Fake Small' }).click();
    await page.getByRole('option', { name: 'Set up models' }).waitFor();
    assert.equal(await page.getByRole('option', { name: /^Fake Large/ }).count(), 0);
    await check('picker-short');
    await page.keyboard.press('Escape');
    await composer.fill('What do we pack?');
    await composer.press('Enter');
    await page.waitForURL(/\/c\//);
    await answersDone();
    await page.reload();
    await page.getByText('That is all for').waitFor();
    await page.getByRole('button', { name: 'Model: Fake Small' }).click();

    // A model chosen among all of them comes back to the list.
    await page.getByRole('option', { name: 'All models' }).click();
    const kept = page.waitForResponse(/\/settings\/picker\//);
    await page.getByRole('option', { name: /^Fake Large/ }).click();
    await page.getByRole('button', { name: 'Model: Fake Large' }).waitFor();
    await kept;
    await page.goto(`${base}/settings/models`);
    await page.getByRole('switch', { name: 'Fake Large', checked: true }).waitFor();
    await starred.click();
    await page.locator('button[aria-pressed=true][aria-label^="Start new chats with"]').waitFor({ state: 'detached' });
});

await step('brand', async () => {
    await page.goto(`${base}/settings/brand`);
    await page.getByLabel('Logo', { exact: true }).setInputFiles({
        name: 'logo.svg',
        mimeType: 'image/svg+xml',
        buffer: Buffer.from(
            '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="32"><rect width="32" height="32" rx="8" fill="#1f3a8a"/></svg>',
        ),
    });
    await page.getByRole('img', { name: 'Logo' }).waitFor();
    await page.getByLabel('Main as a code').fill('#1f3a8a');
    await page.getByLabel('Accent as a code').fill('#f2c94c');
    await page.getByLabel('How your texts sound').fill('Simple and warm.');
    await check('brand');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByText('Saved.').waitFor();
    await page.reload();
    await page.getByRole('img', { name: 'Logo' }).waitFor();
});

await step('data', async () => {
    const at = '2025-03-04T10:00:00Z';
    const old = [
        {
            uuid: 'old-1',
            name: 'Glaze for mugs',
            chat_messages: [
                { sender: 'human', text: 'Which glaze is safe for food?', created_at: at },
                { sender: 'assistant', text: 'One without lead.', created_at: at },
            ],
        },
    ];
    const json = deflateRawSync(Buffer.from(JSON.stringify(old)));
    const name = Buffer.from('data/conversations.json');
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(json.length, 20);
    entry.writeUInt16LE(name.length, 28);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt32LE(46 + name.length, 12);
    end.writeUInt32LE(30 + name.length + json.length, 16);

    await page.goto(`${base}/settings/data`);
    await check('data');
    await page.getByLabel('Archive with chats').setInputFiles({
        name: 'export.zip',
        mimeType: 'application/zip',
        buffer: Buffer.concat([head, name, json, entry, name, end]),
    });
    await page.getByText('Chats found: 1').waitFor();
    await page.getByRole('button', { name: 'Bring them all' }).click();
    await page.getByText('Chats added: 1.').waitFor();
    await page.getByRole('button', { name: 'Claude', exact: true }).click();
    await page.getByRole('link', { name: 'Glaze for mugs' }).click();
    await page.getByText('One without lead.').waitFor();
    await page.goto(`${base}/settings/data`);
    const [archive] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: 'Download everything' }).click(),
    ]);
    assert.equal(await archive.failure(), null);
});

await step('pages', async () => {
    for (const name of ['settings', 'settings/notifications', 'team', 'connections', 'archive', 'library']) {
        await page.goto(`${base}/${name}`);
        await page.getByRole('main').getByRole('heading').first().waitFor();
        await check(name.replace('/', '-'));
    }
    for (const name of ['', 'accounts', 'spending', 'services', 'staff']) {
        await office.goto(`${base}/admin/${name}`);
        await office.getByRole('heading').first().waitFor();
        await check(`admin-${name || 'overview'}`, office);
    }
    await office.goto(`${base}/admin/accounts`);
    await office.getByRole('link', { name: /walk-/ }).first().click();
    await check('admin-account', office);
    await page.goto(`${base}/team`);
    await page.getByLabel('Invite by email').fill('friend@example.com');
    await page.getByRole('button', { name: 'Invite' }).click();
    await page.getByText('We sent the invitation').waitFor();
    await shot('invited');
    await page.goto(`${base}/nowhere`);
    await shot('not-found');
});

await step('plan', async () => {
    for (const name of ['settings/plan', 'plans']) {
        await page.goto(`${base}/${name}`);
        await page.getByRole('heading', { level: 2 }).first().waitFor();
        await check(name.replace('/', '-'));
    }
    assert.ok((await page.locator('body').innerText()).includes('Plus'));

    await trial('0');
    await check('admin-plans', office);
    await page.goto(base);
    await composer.fill('One more question');
    await composer.press('Enter');
    await page.getByRole('alert', { name: 'Plan' }).waitFor();
    assert.equal(await composer.inputValue(), 'One more question');
    await check('plan-over');

    await office.goto(`${base}/admin/models`);
    await office.getByRole('button', { name: 'Add a model' }).click();
    await office.getByRole('option', { name: 'Fake Free' }).click();
    for (const price of ['Input', 'Output', 'Cache read', 'Cache write']) {
        await office.getByLabel(`${price}, $ per million`).fill('0');
    }
    await office.getByRole('button', { name: 'Add', exact: true }).click();
    await office.getByRole('dialog').waitFor({ state: 'hidden' });
    await office.getByRole('button', { name: 'Free answers: not chosen', exact: true }).click();
    await office.getByRole('option', { name: 'Fake Free' }).click();
    await office.getByRole('button', { name: 'Free answers: Fake Free', exact: true }).waitFor();
    await check('admin-free', office);

    await page.goto(fair);
    await page.getByRole('heading', { name: 'Go on for free with Fake Free?' }).waitFor();
    await check('free-consent');
    await page.getByRole('button', { name: 'Agree and go on' }).click();
    await page.getByRole('heading', { name: 'Fake Free will answer for free' }).waitFor();
    await check('free-before');
    await composer.fill('Still here?');
    await composer.press('Enter');
    await page.getByText('Fake Free', { exact: true }).waitFor();
    await answersDone();
    await check('free-answer');
    await page.setViewportSize({ width: 390, height: 844 });
    await check('free-phone');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${base}/settings/data`);
    await check('free-settings');
    const consent = page.getByRole('switch', { name: 'May keep my chats, files and memory and learn from them' });
    await consent.click();
    await consent.waitFor({ state: 'hidden' });

    await office.goto(`${base}/admin/accounts`);
    await office.getByRole('link', { name: /walk-/ }).first().click();
    await office.getByRole('button', { name: 'Give a plan' }).click();
    await office.getByRole('menuitem', { name: 'Plus' }).click();
    await office.getByText('Was given Plus').waitFor();
    await office.getByLabel('How much, $').fill('5');
    await office.getByLabel('Why', { exact: true }).fill('a late answer');
    await office.getByRole('button', { name: 'Add', exact: true }).click();
    await office.getByText(/a late answer/).waitFor();
    await check('admin-person-plan', office);
    await office.goto(`${base}/admin/profit`);
    await office.getByRole('heading').first().waitFor();
    await check('admin-profit', office);

    await page.goto(`${base}/settings/plan`);
    await page.getByText(/Plus/).first().waitFor();
    await check('settings-plan-given');
    await page.goto(base);
    await composer.fill('One more question');
    await composer.press('Enter');
    await page.waitForURL(/\/c\//);
    await page.getByText('That is all for').waitFor();
    await trial('0.3');
});

await step('share', async () => {
    await page.goto(fair);
    await page.getByRole('button', { name: 'Share', exact: true }).click();
    await page.getByRole('radio', { name: /Always fresh/ }).click();
    await check('share');
    const link = await page.getByRole('textbox', { name: 'Link', exact: true }).inputValue();
    const guest = await (await browser.newContext()).newPage();
    await guest.goto(link);
    await guest.getByText('Continue this chat').waitFor();
    await check('guest', guest);
    await guest.getByText('Continue this chat').click();
    await guest.waitForURL(/\/login/);

    const away = await browser.newContext({ viewport: { width: 390, height: 844 }, storageState: visitor });
    const mark = await away.newPage();
    mark.setDefaultTimeout(60_000);
    mark.on('pageerror', (error) => problems.push(`${mark.url()} ${error.stack}`));
    await mark.goto(link);
    await mark.getByRole('button', { name: 'Continue this chat' }).waitFor();
    await check('guest-phone', mark);
    await mark.getByRole('button', { name: 'Continue this chat' }).click();
    await mark.waitForURL(/\/c\//);
    assert.notEqual(mark.url(), fair);
    const field = mark.getByRole('textbox', { name: 'Message', exact: true });
    await field.fill('And from me');
    await field.press('Enter');
    await mark.getByText('That is all for “And from me”').waitFor();
    await check('taken-phone', mark);
    await mark.setViewportSize({ width: 1440, height: 900 });
    await check('taken', mark);
    assert.equal((await mark.request.get(fair)).status(), 404);
    await away.close();
    await page.keyboard.press('Escape');
});

await step('rating', async () => {
    await page.goto(fair);
    await page.getByRole('button', { name: 'Bad answer' }).last().click();
    await page.getByRole('menuitem', { name: 'Too long' }).waitFor();
    await shot('rating');
    const kept = page.waitForResponse(/\/rating$/);
    await page.getByRole('menuitem', { name: 'Too long' }).click();
    assert.equal((await kept).status(), 204);
    await page.reload();
    await page.getByRole('button', { name: 'Bad answer', pressed: true }).click();
    await page.getByRole('button', { name: 'Bad answer', pressed: true }).waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Good answer' }).last().click();
    await page.getByRole('button', { name: 'Good answer', pressed: true }).waitFor();
});

await step('dark-and-phone', async () => {
    await page.goto(`${base}/settings`);
    await page.getByRole('combobox', { name: 'Look' }).click();
    await page.getByRole('option', { name: 'Dark' }).click();
    await page.getByRole('button', { name: 'Spring fair', exact: true }).click();
    await page
        .locator(`a[href="${new URL(fair).pathname}"]`)
        .first()
        .click();
    await page.waitForURL(fair);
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

// Safari zooms the page into a field with letters under 16, and a finger needs 40 by 40.
await step('touch', async () => {
    const settings = ['access', 'keys', 'plan', 'brand', 'data', 'memory', 'models', 'notifications'];
    const paths = [
        '/',
        '/library',
        '/archive',
        '/connections',
        '/plans',
        '/team',
        '/settings',
        '/settings/access#/security',
        '/skills',
        '/skills/new',
        '/loops',
        '/loops/new',
        ...settings.map((name) => `/settings/${name}`),
        ...opened,
    ];
    for (const [device, width, height] of [
        ['phone', 390, 844],
        ['tablet', 820, 1180],
    ]) {
        const on = await onTouch(width, height);
        const fits = async (name) => {
            await shot(`touch-${device}-${name.replaceAll(/[/#]+/g, '-')}`, on);
            const found = [...(await on.evaluate(cutOff)), ...(await on.evaluate(misfits))];
            problems.push(...found.map((what) => `touch ${device} ${name}: ${what}`));
        };
        for (const path of paths) {
            const answer = await on.goto(base + path);
            // Some of what was opened has been deleted since, and own keys may be off.
            if (answer.status() === 404 && (opened.has(path) || path === '/settings/keys')) {
                continue;
            }
            assert.ok(answer.ok(), `${path} answers ${answer.status()}`);
            await on.getByRole('main').getByRole('heading').first().waitFor();
            if (path.startsWith('/settings/access')) {
                await on.locator('.cl-profileSection').first().waitFor();
            }
            await fits(path);
        }

        await on.goto(base + cup);
        for (const tool of await on.getByRole('group', { name: 'Tools' }).getByRole('button').all()) {
            await tool.click();
            await fits(`photo-${await tool.innerText()}`);
        }

        await on.goto(base + calculator);
        await on.getByRole('button', { name: 'Source text' }).click();
        await on.locator('.cm-content').waitFor();
        await fits('source');
        await on.locator('.cm-content').click();
        await on.keyboard.press('Control+f');
        await on.locator('.cm-search').waitFor();
        await fits('find');

        // Half a second cut off a film is still wide enough to press.
        await on.goto(base + film);
        await on.waitForFunction(() => Number(document.querySelectorAll('input[type=number]')[1]?.value) > 2);
        const clips = on.getByRole('list', { name: 'Clips' });
        const strip = await clips.boundingBox();
        const length = await on.locator('main video').evaluate((video) => video.duration);
        await on.mouse.click(strip.x + (strip.width * 0.5) / length, strip.y - 14);
        await on.getByRole('button', { name: 'Split', exact: true }).click();
        await clips.getByRole('listitem').nth(1).waitFor();
        await fits('split');
        await clips.getByRole('button').first().click();
        await on.locator('li:first-child [data-end]').first().waitFor();
        await fits('split-short');
        for (const [end, name, by] of [
            ['to', 'End', 40],
            ['from', 'Start', 20],
        ]) {
            const grip = on.locator(`li:first-child [data-end=${end}]`);
            const field = on.getByRole('spinbutton', { name });
            const known = Number(await field.inputValue());
            const before = await grip.boundingBox();
            await on.mouse.move(before.x + 10, before.y + 30);
            await on.mouse.down();
            await on.mouse.move(before.x + 10 + by, before.y + 30, { steps: 5 });
            const after = await grip.boundingBox();
            await on.mouse.up();
            assert.ok(Math.abs(after.x - before.x - by) < 3, `${name} went ${after.x - before.x} after ${by}`);
            assert.ok(Number(await field.inputValue()) > known);
        }
        const held = await on.locator('li:first-child [data-end=from]').boundingBox();
        await on.mouse.move(held.x + 10, held.y + 30);
        await on.mouse.down();
        const start = on.getByRole('spinbutton', { name: 'Start' });
        const known = await start.inputValue();
        await on.keyboard.press('Delete');
        await clips.getByRole('listitem').nth(1).waitFor({ state: 'detached' });
        await on.mouse.move(held.x + 30, 200);
        await on.mouse.up();
        await on.getByRole('button', { name: 'Undo' }).click();
        await clips.getByRole('listitem').nth(1).waitFor();
        await on.mouse.move(held.x + 30, held.y + 30);
        await on.mouse.move(held.x + 60, held.y + 30);
        await clips.getByRole('button').first().click();
        assert.equal(await start.inputValue(), known, 'a deleted clip is not held any more');

        await on.goto(base);
        const message = on.getByRole('textbox', { name: 'Message', exact: true });
        await message.fill('/');
        await on.getByRole('listbox', { name: 'Skills' }).getByRole('option').first().waitFor();
        await shot(`touch-${device}-skill-picker`, on);
        const rows = await on.evaluate(misfits, '[role=listbox]');
        problems.push(...rows.map((what) => `touch ${device} skill-picker: ${what}`));
        // A draft goes to the next device.
        await message.fill('');
        await on.waitForTimeout(2000);

        await on.goto(base);
        if (device === 'phone') {
            // Small phones, less the bars of the browser.
            for (const [narrow, short] of [
                [375, 553],
                [320, 460],
            ]) {
                await on.setViewportSize({ width: narrow, height: short });
                await on.goto(base + cup);
                await on.waitForFunction(isSeen);
                await fits(`photo-${narrow}`);
            }
            await on.setViewportSize({ width, height });
            await on.goto(base);
            await on.getByRole('button', { name: 'Chats', exact: true }).click();
            await on.getByRole('dialog').getByRole('link', { name: 'Library' }).waitFor();
            await fits('drawer');

            await on.goto(`${base}/library`);
            await on.getByRole('button', { name: 'More about cup.jpg' }).first().click();
            await on.getByRole('menuitem', { name: 'Delete' }).click();
            const undo = on.getByRole('button', { name: 'Undo' });
            // It stays while the pointer is over it.
            await undo.hover();
            const small = await on.evaluate(misfits, '[data-sonner-toast]');
            problems.push(...small.map((what) => `touch undo: ${what}`));
            await undo.click();
            await on.getByRole('button', { name: 'More about cup.jpg' }).first().waitFor();
            await on.goto(base);
        } else {
            await on.setViewportSize({ width: 1180, height: 820 });
            await on.getByRole('button', { name: 'How to answer: Usual answer' }).click();
            await on.getByRole('menuitem', { name: 'Compare models' }).click();
            const choices = on.getByRole('dialog').getByRole('checkbox');
            await choices.nth(0).click();
            await choices.nth(1).click();
            await fits('compare-choice');
            await on.getByRole('button', { name: 'Turn on', exact: true }).click();
            await on.getByRole('button', { name: 'Turn off the comparison' }).waitFor();
            await on.getByRole('dialog').waitFor({ state: 'hidden' });
            await fits('compare');
        }
        await on.getByRole('main').getByRole('heading').first().waitFor();
        await on.keyboard.press('Control+k');
        await on.getByRole('dialog').getByRole('combobox').waitFor();
        await fits('search');
        await on.context().close();
    }

    // The admin area and what stands before the sign-in.
    const stranger = await browser.newContext();
    const admin = ['accounts', 'plans', 'profit', 'spending', 'models', 'cards', 'connections', 'services', 'staff'];
    for (const { name, who, places } of [
        { name: 'admin', who: office.context(), places: ['/admin', ...admin.map((page) => `/admin/${page}`)] },
        { name: 'stranger', who: stranger, places: ['/', '/login', '/register', '/legal/privacy'] },
    ]) {
        for (const [width, height] of [
            [320, 568],
            [844, 390],
            [820, 1180],
        ]) {
            const on = await onTouch(width, height, who);
            const devtools = await on.context().newCDPSession(on);
            const side = width === 844 ? 59 : 0;
            await devtools.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: side, right: side } });
            for (const place of places) {
                await on.goto(base + place);
                await on.getByRole('heading').first().waitFor();
                await shot(`touch-${width}-${name}${place.replaceAll('/', '-')}`, on);
                const covered = await on.evaluate(underCamera, { side });
                const found = [
                    ...(await on.evaluate(cutOff)),
                    ...(await on.evaluate(misfits)),
                    ...covered.map((what) => `under the camera: ${what}`),
                ];
                problems.push(...found.map((what) => `touch ${width} ${place}: ${what}`));
            }
            if (name === 'admin' && width === 844) {
                await on.setViewportSize({ width: 568, height: 240 });
                await on.getByRole('button', { name: 'Menu' }).click();
                await on.getByRole('dialog').getByRole('button', { name: 'Sign out' }).waitFor();
                const lost = await on.evaluate(misfits, '[role=dialog]');
                problems.push(...lost.map((what) => `touch admin drawer: ${what}`));
            }
            await on.context().close();
        }
    }
    await stranger.close();

    const cards = await onTouch(390, 844, office.context());
    await cards.goto(`${base}/admin/cards`);
    await cards.getByText('Work in rounds').waitFor();
    await shot('touch-cards', cards);
    problems.push(...(await cards.evaluate(misfits, 'main')).map((what) => `touch cards: ${what}`));
    await cards.context().close();
});

// A phone on its side has the camera at one edge, and the browser keeps the same room at the other.
await step('turned', async () => {
    const notch = 59;
    const on = await onTouch(844, 390);
    const devtools = await on.context().newCDPSession(on);
    await devtools.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: notch, right: notch, bottom: 21 } });
    const clear = async (name) => {
        await shot(`turned-${name}`, on);
        const covered = await on.evaluate(underCamera, { side: notch });
        const found = [
            ...(await on.evaluate(cutOff)),
            ...(await on.evaluate(misfits)),
            ...covered.map((what) => `under the camera: ${what}`),
        ];
        problems.push(...found.map((what) => `turned ${name}: ${what}`));
    };
    for (const [name, path] of [
        ['new', '/'],
        ['library', '/library'],
        ['settings', '/settings'],
        ['page', calculator],
    ]) {
        await on.goto(base + path);
        await on.getByRole('main').getByRole('heading').first().waitFor();
        await clear(name);
    }
    // A photo without versions has a line of words in their place.
    await on.goto(`${base}/library`);
    const uploaded = on.waitForResponse(
        (answer) => answer.url().endsWith('/files') && answer.request().method() === 'POST',
    );
    await on.locator('input[type=file]').setInputFiles({ name: 'mug.jpg', mimeType: 'image/jpeg', buffer: picture });
    const { uid } = await (await uploaded).json();
    for (const [size, name, path] of [
        [{ width: 844, height: 390 }, 'photo', cup],
        [{ width: 568, height: 320 }, 'photo', cup],
        [{ width: 568, height: 320 }, 'photo-new', `/photo/${uid}`],
        [{ width: 568, height: 240 }, 'photo-low', cup],
        [{ width: 900, height: 500 }, 'photo', cup],
    ]) {
        await on.setViewportSize(size);
        await on.goto(base + path);
        await on.waitForFunction(isSeen);
        await clear(`${name}-${size.width}`);
    }
    await on.setViewportSize({ width: 568, height: 320 });
    await on.goto(base + cup);
    for (const tool of await on.getByRole('group', { name: 'Tools' }).getByRole('button').all()) {
        await tool.click();
        await clear(`photo-${await tool.innerText()}`);
    }
    for (const [name, path, height] of [
        ['video', film, 320],
        ['sound', greeting, 320],
        ['video-low', film, 240],
        ['sound-low', greeting, 240],
    ]) {
        await on.setViewportSize({ width: 568, height });
        await on.goto(base + path);
        await on.waitForFunction(() => Number(document.querySelectorAll('input[type=number]')[1]?.value) > 0);
        await clear(name);
    }
    await on.setViewportSize({ width: 844, height: 390 });

    await on.goto(`${base}/library`);
    await on.getByRole('button', { name: 'cup.jpg' }).first().click();
    await on.getByRole('dialog').waitFor();
    await clear('picture');

    await on.goto(fair);
    await on.getByRole('button', { name: /^Share/ }).click();
    await on.getByRole('dialog').getByRole('radio').first().waitFor();
    await clear('share');

    // A narrower phone has the menu in a drawer.
    await on.setViewportSize({ width: 740, height: 360 });
    await on.goto(base);
    await on.getByRole('button', { name: 'Chats', exact: true }).click();
    await on.getByRole('dialog').getByRole('link', { name: 'Library' }).waitFor();
    await clear('drawer');

    // Whatever opens over the page keeps its last row within reach.
    await on.setViewportSize({ width: 568, height: 320 });
    const reached = async (name, within) => {
        await on.locator(within).first().waitFor();
        await shot(`turned-${name}`, on);
        const covered = await on.evaluate(underCamera, { side: notch });
        const lost = [...(await on.evaluate(misfits, within)), ...covered.map((what) => `under the camera: ${what}`)];
        problems.push(...lost.map((what) => `turned ${name}: ${what}`));
        await on.keyboard.press('Escape');
        await on.locator(within).first().waitFor({ state: 'hidden' });
    };
    const menu = '[data-slot=dropdown-menu-content]';
    await on.goto(base);
    await on.getByRole('button', { name: 'Chats', exact: true }).click();
    await reached('chats', '[role=dialog]');
    await on.keyboard.press('Control+k');
    await reached('search', '[role=dialog]');
    const message = on.getByRole('textbox', { name: 'Message', exact: true });
    await message.fill('/');
    await reached('skills-new', '[role=listbox]');
    await message.fill('');
    await on.goto(fair);
    await on.getByRole('button', { name: /^Model:/ }).click();
    await reached('models', '[data-slot=popover-content]');
    await on.getByRole('button', { name: 'Add', exact: true }).click();
    await reached('more', menu);
    await on.getByRole('button', { name: 'Chat menu' }).click();
    await reached('chat-menu', menu);
    await message.fill('/');
    await reached('skills', '[role=listbox]');
    await message.fill('');
    await on.goto(`${base}/connections`);
    await on.getByRole('button', { name: /Your own service/ }).click();
    await on.getByRole('tab', { name: 'Header' }).click();
    await reached('own-service', '[role=dialog]');

    // A skill with its fields asks for more height than a chat has left.
    await on.setViewportSize({ width: 568, height: 240 });
    await on.goto(fair);
    await message.fill('/');
    await on.getByRole('option').first().waitFor();
    await message.press('Enter');
    await on.locator('[data-skill]').waitFor();
    const go = on.getByRole('button', { name: 'Send', exact: true });
    const sendable = async (name) => {
        await go.scrollIntoViewIfNeeded();
        await shot(`turned-${name}`, on);
        if (!(await go.evaluate(isWithin))) {
            problems.push(`turned ${name}: Send is out of reach`);
        }
    };
    await sendable('skill-form');
    await on.getByRole('button', { name: 'Add', exact: true }).click();
    await on.getByRole('menuitem', { name: 'Skills', exact: true }).click();
    await reached('skills-again', '[role=listbox]');
    await on.getByRole('button', { name: 'Without the skill' }).click();
    // “Skills” in the menu typed a slash, and a draft left so opens the list over the chat in the next step.
    await message.fill('');
    const pictures = Array.from({ length: 10 }, (_, index) => ({
        name: `mug-${index}.jpg`,
        mimeType: 'image/jpeg',
        buffer: picture,
    }));
    await on.locator('form input[type=file]').setInputFiles(pictures);
    await on.getByRole('button', { name: 'Remove mug-9.jpg' }).waitFor();
    await sendable('files');
    for (const remove of (await on.getByRole('button', { name: /^Remove mug/ }).all()).reverse()) {
        await remove.click();
    }
    await devtools.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: 0, right: 0, bottom: 0 } });
    await on.setViewportSize({ width: 568, height: 320 });
    await on.getByRole('button', { name: 'How to answer: Usual answer' }).click();
    await on.getByRole('menuitemradio', { name: /^Deep research/ }).click();
    await on.locator('[data-slot=dropdown-menu-content]').waitFor({ state: 'hidden' });
    await shot('turned-research', on);
    problems.push(...(await on.evaluate(misfits, 'form')).map((what) => `turned research: ${what}`));
    await on.setViewportSize({ width: 320, height: 568 });
    await on.getByRole('button', { name: 'Read aloud' }).last().click();
    const place = on.getByRole('group', { name: 'Reading aloud' }).getByRole('slider');
    await place.waitFor();
    await shot('touch-reading', on);
    if ((await place.boundingBox()).width < 120) {
        problems.push('touch reading: the slider is too short');
    }
    await on.goto(base);

    // Upright, the camera is at the top.
    const top = 59;
    await devtools.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: 0, right: 0, top, bottom: 34 } });
    await on.setViewportSize({ width: 390, height: 844 });
    const under = async (name) => {
        await shot(`upright-${name}`, on);
        const covered = await on.evaluate(underCamera, { top });
        const found = [...(await on.evaluate(misfits)), ...covered.map((what) => `under the camera: ${what}`)];
        problems.push(...found.map((what) => `upright ${name}: ${what}`));
    };
    for (const [name, path] of [
        ['new', '/'],
        ['settings', '/settings'],
        ['page', calculator],
        ['chat', new URL(fair).pathname],
        ['photo', cup],
    ]) {
        await on.goto(base + path);
        await (name === 'photo'
            ? on.waitForFunction(isSeen)
            : on.getByRole('main').getByRole('heading').first().waitFor());
        await under(name);
    }
    await on.goto(base);
    await on.getByRole('button', { name: 'Chats', exact: true }).click();
    await on.getByRole('dialog').getByRole('link', { name: 'Library' }).waitFor();
    await under('drawer');
    // On a low phone the search stands at the very top, so it has to stay under the camera.
    await on.setViewportSize({ width: 375, height: 600 });
    await on.keyboard.press('Control+k');
    await on.getByRole('dialog').getByRole('combobox').waitFor();
    await under('search');

    // Without a notch the settings have room for a menu of their own, taller than the screen.
    await devtools.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: 0, right: 0, bottom: 0 } });
    await on.setViewportSize({ width: 736, height: 414 });
    await on.goto(`${base}/settings`);
    await on.getByRole('navigation', { name: 'Settings' }).waitFor();
    await shot('turned-settings-736', on);
    const lost = [...(await on.evaluate(cutOff)), ...(await on.evaluate(misfits))];
    problems.push(...lost.map((what) => `turned settings-736: ${what}`));

    await on.setViewportSize({ width: 480, height: 320 });
    await on.goto(base + cup);
    await on.waitForFunction(isSeen);
    await shot('turned-photo-480', on);
    problems.push(...(await on.evaluate(misfits)).map((what) => `turned photo-480: ${what}`));
    await devtools.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: 44, right: 44, bottom: 21 } });
    await on.getByRole('button', { name: 'Closer' }).click();
    await shot('turned-photo-480-notch', on);
    problems.push(...(await on.evaluate(misfits, 'main')).map((what) => `turned photo-480-notch: ${what}`));
    await on.context().close();
});

function isWithin(element) {
    const { top, bottom } = element.getBoundingClientRect();

    return top >= 0 && bottom <= innerHeight;
}

function isSeen() {
    const picture = document.querySelector('main canvas[role=img]')?.getBoundingClientRect();

    return picture?.height > 40 && picture.width > 60;
}

async function onTouch(width, height, who = context) {
    const { cookies } = await who.storageState();
    const touch = await browser.newContext({
        storageState: { cookies, origins: [] },
        viewport: { width, height },
        isMobile: true,
        hasTouch: true,
    });
    const on = await touch.newPage();
    on.setDefaultTimeout(60_000);
    on.on('pageerror', (error) => problems.push(`${on.url()} ${error.stack}`));

    return on;
}

function underCamera({ side = 0, top = 0 }) {
    const every = (length) => Array.from({ length: Math.floor(length / 8) }, (_, index) => 4 + index * 8);
    const points = [
        ...(side ? [side / 4, side / 2, side - 2, innerWidth - side + 2, innerWidth - side / 2] : []).flatMap((x) =>
            every(innerHeight).map((y) => [x, y]),
        ),
        ...(top ? [top / 4, top / 2, top - 2] : []).flatMap((y) => every(innerWidth).map((x) => [x, y])),
    ];
    const covered = new Set();
    for (const [x, y] of points) {
        const found = document.elementFromPoint(x, y);
        const hasWords = [...(found?.childNodes ?? [])].some((node) => node.nodeType === 3 && node.data.trim());
        if (hasWords || found?.closest('button, a, input, textarea, select, img, canvas')) {
            covered.add(found.outerHTML.slice(0, 160));
        }
    }

    return [...covered];
}

function cutOff() {
    const wide = [document.documentElement, ...document.querySelectorAll('main, [class*=overflow-y-auto]')].filter(
        (part) => part.scrollWidth > part.clientWidth + 1,
    );

    return wide.map(
        (part) => `${part.scrollWidth} does not fit in ${part.clientWidth}: ${part.outerHTML.slice(0, 120)}`,
    );
}

async function misfits(within = 'body') {
    const wrong = [];
    const least = 40;
    const named = (element) => element.ariaLabel || element.innerText?.trim() || element.outerHTML.slice(0, 160);
    const picked = ['range', 'checkbox', 'radio', 'file', 'color', 'hidden'];
    for (const field of document.querySelectorAll('textarea, select, input, .cm-content')) {
        const { fontSize } = getComputedStyle(field);
        if (!picked.includes(field.type) && field.checkVisibility() && parseFloat(fontSize) < 16) {
            wrong.push(`letters of ${fontSize} in ${named(field)}`);
        }
    }

    for (const element of document.querySelectorAll(
        'button:enabled, a[href], [role=button], [role=switch], [role=option], [role=menuitem], [role=tab]',
    )) {
        const inWords =
            getComputedStyle(element).display === 'inline' || element.matches('.prose-chat .cite, .prose-chat a');
        // Under a dialog nothing can be pressed.
        const isAside = element.closest('[inert], [aria-hidden=true]');
        if (
            inWords ||
            isAside ||
            !element.closest(within) ||
            !element.checkVisibility({ visibilityProperty: true, opacityProperty: true })
        ) {
            continue;
        }
        // The browser skips a card outside of the screen until it is scrolled to.
        element.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
        await new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
        if (!element.checkVisibility({ contentVisibilityAuto: true })) {
            continue;
        }
        const isWider = element.clientWidth > 0 && element.scrollWidth > element.clientWidth + 2;
        if (isWider && element.innerText.trim() && getComputedStyle(element).overflowX === 'visible') {
            wrong.push(`words come out of ${named(element)}`);
        }
        const target = element.closest('label') ?? element;
        const { left, top, width, height } = element.getBoundingClientRect();
        if (width < 2 || height < 2) {
            continue;
        }
        const hits = (...points) =>
            points.every(([dx, dy]) =>
                target.contains(document.elementFromPoint(left + width / 2 + dx, top + height / 2 + dy)),
            );
        const room = target.getBoundingClientRect();
        const half = least / 2 - 0.5;
        const isWide = room.width >= least - 0.1 || hits([-half, 0], [half, 0]);
        const isTall = room.height >= least - 0.1 || hits([0, -half], [0, half]);
        const near = Math.min(least / 2 - 2, target === element ? Infinity : Math.min(width, height) / 2 - 2);
        if (!isWide || !isTall) {
            wrong.push(`${Math.round(width)} by ${Math.round(height)} is too small: ${named(element)}`);
        } else if (!hits([0, 0], [-near, 0], [near, 0], [0, -near], [0, near])) {
            wrong.push(`something lies over ${named(element)}`);
        }
    }

    return wrong;
}

await step('installed', async () => {
    const pixel = await browser.newContext({ ...devices['Pixel 7'], storageState: await context.storageState() });
    const phone = await pixel.newPage();
    await phone.goto(base);
    await phone.getByRole('button', { name: 'Chats', exact: true }).click();
    await phone
        .getByRole('button', { name: email.split('@')[0] })
        .last()
        .click();
    assert.equal(
        await phone.getByRole('menuitem', { name: 'Install the app' }).getAttribute('href'),
        '/storage/chat.apk',
    );
    await shot('android-menu', phone);
    await pixel.close();

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(base);
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    const devtools = await context.newCDPSession(page);
    const { installabilityErrors } = await devtools.send('Page.getInstallabilityErrors');
    assert.deepEqual(installabilityErrors, []);
    const { errors } = await devtools.send('Page.getAppManifest');
    assert.deepEqual(errors, []);

    await page.goto(fair);
    await page.getByRole('heading', { level: 1 }).waitFor();
    const chat = page.url();
    offline = true;
    await context.setOffline(true);
    await page.goto(base);
    await page.getByText(/Saved copy/).waitFor();
    await page.goto(chat);
    await page.getByText('That is all for').first().waitFor();
    await check('offline-chat');
    await page.goto(`${base}/settings/brand`);
    await page.getByText('This page is not saved on the device').waitFor();
    await check('offline');
    await page.getByRole('link', { name: 'To the saved chats' }).click();
    await page.getByText(/Saved copy/).waitFor();
    await context.setOffline(false);
    await page.getByText(/Saved copy/).waitFor({ state: 'hidden' });
    offline = false;

    await page.evaluate(() => {
        const form = document.createElement('form');
        Object.assign(form, { method: 'post', action: '/share', enctype: 'multipart/form-data' });
        form.innerHTML = '<input name="text"><input name="url"><input name="files" type="file">';
        form.elements.text.value = 'A note from another app';
        form.elements.url.value = 'https://example.com/note';
        const files = new DataTransfer();
        files.items.add(new File(['Forty cups'], 'note.txt', { type: 'text/plain' }));
        form.elements.files.files = files.files;
        document.body.append(form);
        form.submit();
    });
    await page.getByText('note.txt').waitFor();
    assert.equal(await composer.inputValue(), 'A note from another app\nhttps://example.com/note');
    await shot('shared-into');
    await composer.fill('');
});

if (process.env.FRAMES) {
    await step('frames', async () => {
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto(base);
        const slow = await frames(browser, page);
        // A runner of GitHub goes over the budget on master too, so there the numbers are only printed.
        if (process.env.FRAMES !== 'report') {
            problems.push(...slow);
        }
    });
}

await step('language', async () => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${base}/settings`);
    await page.getByRole('combobox', { name: 'Language' }).click();
    await page.getByRole('option', { name: 'Русский' }).click();
    await page.waitForFunction(() => document.documentElement.lang === 'ru');
    await page.goto(base);
    await shot('russian');

    // Longer words on a narrow phone.
    const on = await onTouch(360, 780);
    for (const path of ['/', '/library', '/settings', ...opened]) {
        const answer = await on.goto(base + path);
        if (answer.status() === 404) {
            continue;
        }
        await on.getByRole('main').getByRole('heading').first().waitFor();
        if (path.startsWith('/photo/')) {
            await on.locator('aside [role=group] button').nth(1).click();
        }
        await shot(`russian${path.replaceAll('/', '-')}`, on);
        const found = [...(await on.evaluate(cutOff)), ...(await on.evaluate(misfits))];
        problems.push(...found.map((what) => `russian ${path}: ${what}`));
    }
    await on.setViewportSize({ width: 568, height: 320 });
    for (const path of [...opened].filter((known) => /^\/(photo|video|sound)\//.test(known))) {
        await on.goto(base + path);
        await on.getByRole('main').getByRole('heading').first().waitFor();
        const tools = await on.locator('main [role=group][aria-label="Инструменты"] button').all();
        for (const tool of tools.length > 0 ? tools : [undefined]) {
            await tool?.click();
            const name = `${path.split('/')[1]}-${(await tool?.innerText()) ?? path.slice(-4)}`;
            await shot(`russian-turned-${name}`, on);
            const found = [...(await on.evaluate(cutOff)), ...(await on.evaluate(misfits))];
            problems.push(...found.map((what) => `russian turned ${name}: ${what}`));
        }
    }
    await on.context().close();
});

await step('sign-out', async () => {
    const saved = () => page.evaluate(() => caches.has('pages'));
    assert.equal(await saved(), true);
    await page
        .getByRole('button', { name: email.split('@')[0] })
        .last()
        .click();
    await page.getByRole('menuitem', { name: 'Выйти' }).click();
    await page.waitForURL(/\/login/);
    await page.waitForTimeout(1000);
    assert.equal(await saved(), false, 'the chats of the person must leave the device');

    await page.waitForFunction(() => document.documentElement.lang === 'en');
    await page.getByLabel('Email address').fill(email);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.waitForFunction(() => document.documentElement.lang === 'ru');
    await page.getByRole('link', { name: 'Библиотека' }).first().waitFor();
});

if (process.env.CLERK_SECRET_KEY) {
    const api = 'https://api.clerk.com/v1/users';
    const headers = { authorization: `Bearer ${process.env.CLERK_SECRET_KEY}` };
    const people = [email, guestEmail].map((address) => `email_address=${encodeURIComponent(address)}`).join('&');
    const known = await fetch(`${api}?${people}`, { headers });
    for (const { id } of await known.json()) {
        await fetch(`${api}/${id}`, { method: 'DELETE', headers });
    }
}

console.log(problems.length ? `PROBLEMS\n${[...new Set(problems)].join('\n')}` : 'no problems');
await browser.close();
process.exit(problems.length ? 1 : 0);
