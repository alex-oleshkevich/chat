// The interface promises 120 Hz: the main thread may work at most 8.3 ms per frame.
// Processor time is measured, not the clock, so a busy machine does not spoil the result.
const BUDGET_MS = 1000 / 120;

/** Gives the scenes that went over the budget. The page is signed in and open on a new chat. */
export async function frames(browser, page) {
    const composer = page.getByRole('textbox', { name: 'Message', exact: true });
    const stop = page.getByRole('button', { name: 'Stop', exact: true });
    const slow = [];

    async function measure(name, work, allowed = 0.05) {
        await browser.startTracing(page, {
            categories: ['toplevel', 'devtools.timeline', 'disabled-by-default-devtools.timeline'],
        });
        await work();
        const { traceEvents } = JSON.parse((await browser.stopTracing()).toString());

        const threads = new Set(
            traceEvents
                .filter(({ name: event, args }) => event === 'thread_name' && args.name === 'CrRendererMain')
                .map(({ pid, tid }) => `${pid}:${tid}`),
        );
        const onMain = traceEvents.filter(({ pid, tid, ph }) => ph === 'X' && threads.has(`${pid}:${tid}`));
        const ends = onMain
            .filter(({ name: event }) => event === 'Commit')
            .map(({ ts, dur }) => ts + dur)
            .sort((a, b) => a - b);

        const frames = new Map();
        for (const { name: event, ts, tdur = 0 } of onMain) {
            if (event === 'ThreadControllerImpl::RunTask') {
                const frame = ends.findIndex((end) => ts <= end);
                frames.set(frame, (frames.get(frame) ?? 0) + tdur / 1000);
            }
        }
        if (process.env.DETAILS) {
            const parts = {};
            for (const { name: event, tdur = 0 } of onMain) {
                parts[event] = (parts[event] ?? 0) + tdur / 1000;
            }
            console.log(
                Object.entries(parts)
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, 14)
                    .map(([event, ms]) => `${event} ${ms.toFixed(0)}`)
                    .join(', '),
            );
        }
        const work_ms = [...frames.values()].sort((a, b) => a - b);
        const at = (share) => work_ms[Math.floor((work_ms.length - 1) * share)] ?? 0;
        const late = work_ms.filter((ms) => ms > BUDGET_MS).length;
        const line = `${name}: ${work_ms.length} frames, p50 ${at(0.5).toFixed(1)}, p95 ${at(0.95).toFixed(1)}, max ${at(1).toFixed(1)} ms, over budget ${late}`;
        console.log(line);
        if (late > work_ms.length * allowed) {
            slow.push(`slow ${line}`);
        }
    }

    await composer.fill('A long answer please');
    await composer.press('Enter');
    await page.waitForURL(/\/c\//);
    await page.getByRole('heading', { name: 'Part 1', exact: true }).waitFor();
    await measure('streaming a long answer', () => page.waitForTimeout(8000));
    await measure('typing while it streams', () =>
        composer.pressSequentially('And what about the prices next year, do they grow', { delay: 60 }),
    );
    await stop.waitFor({ state: 'hidden' });
    await composer.fill('');

    const wheel = async (delta) => {
        for (let turn = 0; turn < 60; turn++) {
            await page.mouse.wheel(0, delta);
            await page.waitForTimeout(16);
        }
    };
    await page.mouse.move(840, 450);
    await measure('scrolling up', () => wheel(-240));
    await measure('scrolling down', () => wheel(240));
    await measure('typing', () =>
        composer.pressSequentially('A short question about nothing in particular', { delay: 40 }),
    );
    await composer.fill('');
    const box = await page.getByRole('main').getByRole('button', { name: 'Chat menu' }).boundingBox();
    const menu = async () => {
        await page.mouse.click(box.x + 10, box.y + 10);
        await page.waitForTimeout(400);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(300);
    };
    // Building a menu is one longer frame before its animation starts.
    await measure('chat menu, first time', menu, 0.15);
    await measure('chat menu', menu, 0.15);

    return slow;
}
