import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, test } from 'vite-plus/test';

function worker() {
    const stores = new Map<string, Map<string, Response>>();
    const listeners: Record<string, (event: unknown) => void> = {};
    const answers: Record<string, Promise<Response>> = {};
    const work: Promise<unknown>[] = [];
    const caches = {
        open: async (name: string) => {
            const store = stores.get(name) ?? new Map<string, Response>();
            stores.set(name, store);

            return {
                put: async (key: string, response: Response) => void store.set(key, response),
                keys: async () => [...store.keys()].map((key) => ({ url: `http://chat.test${key}` })),
                match: async (key: string) => store.get(key),
            };
        },
        delete: async (name: string) => stores.delete(name),
    };
    runInNewContext(readFileSync('public/sw.js', 'utf8'), {
        addEventListener: (name: string, listener: (event: unknown) => void) => (listeners[name] = listener),
        caches,
        fetch: (request: { url: string }) => answers[new URL(request.url).pathname],
        location: new URL('http://chat.test'),
        Response,
        URL,
        URLSearchParams,
    });

    return {
        visit: (path: string, answer: Promise<Response>) => {
            answers[path] = answer;
            const request = {
                url: `http://chat.test${path}`,
                method: 'GET',
                headers: new Headers({ 'x-inertia': 'true' }),
            };
            const waitUntil = (promise: Promise<unknown>) => void work.push(promise);
            listeners.fetch({ request, waitUntil, respondWith: waitUntil });
        },
        settle: async () => {
            for (let done = 0; done < work.length; done += 1) {
                await work[done];
            }
        },
        saved: () => stores.has('pages'),
    };
}

function answer(component: string, props: object = {}) {
    return Response.json({ component, props }, { headers: { 'x-inertia': 'true' } });
}

test('a chat is saved to be read without the internet', async () => {
    const { visit, settle, saved } = worker();

    visit('/c/one', Promise.resolve(answer('Chat/Show', { user: { id: 1 } })));
    await settle();

    expect(saved()).toBe(true);
});

test('a chat that arrives after the sign-out is not saved', async () => {
    const { visit, settle, saved } = worker();
    let arrive: (response: Response) => void = () => undefined;

    visit('/c/one', new Promise((resolve) => (arrive = resolve)));
    visit('/login', Promise.resolve(answer('Auth/Login')));
    await new Promise((resolve) => setTimeout(resolve, 20));
    arrive(answer('Chat/Show', { user: { id: 1 } }));
    await settle();

    expect(saved()).toBe(false);
});
