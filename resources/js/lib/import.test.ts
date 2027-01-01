import { afterEach, expect, test, vi } from 'vite-plus/test';
import { bring, type OldChat } from './import';

afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

test('a history longer than the limit of a minute arrives whole', async () => {
    vi.useFakeTimers();
    let [asked, taken] = [0, 0];
    vi.stubGlobal('document', { cookie: '' });
    vi.stubGlobal('fetch', async (_: string, { body }: { body: string }) => {
        asked++;
        // Every third portion is over the limit.
        if (asked % 3 === 0) {
            return new Response('{"message":"Too Many Attempts."}', { status: 429 });
        }
        const added = (JSON.parse(body) as { chats: OldChat[] }).chats.length;
        taken += added;

        return Response.json({ added });
    });
    const chats = Array.from({ length: 3000 }, (_, number) => ({ id: String(number), title: '', messages: [] }));

    const added = bring({ from: 'ChatGPT', chats }, () => {});
    await vi.runAllTimersAsync();

    expect(await added).toBe(3000);
    expect(taken).toBe(3000);
});
