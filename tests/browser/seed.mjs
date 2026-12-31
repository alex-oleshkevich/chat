import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
const base = 'http://localhost:8000';
const browser = await chromium.launch();
const office = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const said = execFileSync('./chat', ['admin', 'rita@example.com', '--name', 'Rita'], { encoding: 'utf8' });
await office.goto(said.match(/https?:\S+\/admin\/\S+/)[0]);
await office.getByLabel('Password', { exact: true }).fill('a very long password');
await office.getByRole('button').last().click();
await office.waitForURL(/\/admin$/);
await office.goto(`${base}/admin/models`);
await office.getByRole('button', { name: 'Connect a provider' }).click();
await office.getByRole('combobox', { name: 'Provider' }).click();
await office.getByRole('option', { name: 'OpenAI-compatible' }).click();
await office.getByLabel('Name', { exact: true }).fill('Test provider');
await office.getByLabel('Address').fill('http://127.0.0.1:4010/v1');
await office.getByRole('button', { name: 'Check and connect' }).click();
for (const [name, input, output] of [['Fake Large', '0.4', '2'], ['Fake Small', '0.1', '0.5']]) {
    await office.getByRole('button', { name: 'Add a model' }).click();
    await office.getByRole('option', { name }).click();
    await office.getByLabel('Input, $ per million').fill(input);
    await office.getByLabel('Output, $ per million').fill(output);
    await office.getByLabel('Cache read, $ per million').fill('0');
    await office.getByLabel('Cache write, $ per million').fill('0');
    await office.getByRole('button', { name: 'Add', exact: true }).click();
    await office.getByRole('dialog').waitFor({ state: 'hidden' });
}
for (const [purpose, name, price] of [['Voice', 'Fake Voice', '1000 letters, $'], ['Hearing', 'Fake Ear', 'One minute, $'], ['Meaning', 'Fake Sense']]) {
    await office.getByRole('button', { name: 'Add a model' }).click();
    await office.getByRole('button', { name: purpose, exact: true }).click();
    await office.getByRole('option', { name }).click();
    if (price) await office.getByLabel(price).fill('0.01');
    await office.getByRole('button', { name: 'Add', exact: true }).click();
    await office.getByRole('dialog').waitFor({ state: 'hidden' });
}
await office.getByRole('button', { name: 'Internet search: not chosen', exact: true }).click();
await office.getByRole('option', { name: 'Fake Small' }).click();
await office.getByRole('button', { name: 'Internet search: Fake Small', exact: true }).waitFor();
await browser.close();
console.log('seeded');
