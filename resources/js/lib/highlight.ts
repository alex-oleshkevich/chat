const LONGEST = 60_000;
const cache = new Map<string, Promise<string | null>>();
const waiting = new Map<number, (html: string | null) => void>();
let worker: Worker | undefined;
let lastId = 0;

function start() {
    const created = new Worker(new URL('./highlight.worker.ts', import.meta.url), { type: 'module' });
    created.onmessage = ({ data }: MessageEvent<{ id: number; html: string | null }>) => {
        waiting.get(data.id)?.(data.html);
        waiting.delete(data.id);
    };

    return created;
}

export function highlight(text: string, language: string): Promise<string | null> {
    if (!language || text.length > LONGEST) {
        return Promise.resolve(null);
    }

    const key = `${language}\n${text}`;
    let html = cache.get(key);
    if (!html) {
        html = new Promise((resolve) => {
            waiting.set(++lastId, resolve);
            worker ??= start();
            worker.postMessage({ id: lastId, text, language: language.toLowerCase() });
        });
        cache.set(key, html);
    }

    return html;
}
