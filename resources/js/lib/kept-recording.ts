/** Words said by voice stay on this device until they are written down. */
interface Kept {
    file: File;
    at: number;
}

const STORE = 'recordings';
const LONGEST_MS = 7 * 24 * 60 * 60_000;

let opened: Promise<IDBDatabase> | undefined;

function database() {
    opened ??= new Promise((resolve, reject) => {
        const request = indexedDB.open('voice', 1);
        request.onupgradeneeded = () => request.result.createObjectStore(STORE);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error('closed'));
    });

    return opened;
}

// A private window may have no storage. The recording then lives only while the page is open.
async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>) {
    try {
        const store = (await database()).transaction(STORE, mode).objectStore(STORE);

        return await new Promise<T | undefined>((resolve) => {
            const request = work(store);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => resolve(undefined);
        });
    } catch {
        return undefined;
    }
}

export const recordings = {
    /** What was said in a temporary chat is never put on the disk, so it goes away with the page. */
    async keep(key: string, file: File) {
        if (!key.startsWith('temporary:')) {
            await run('readwrite', (store) => store.put({ file, at: Date.now() }, key));
        }
    },
    forget: (key: string) => run('readwrite', (store) => store.delete(key)),
    forgetAll: () => run('readwrite', (store) => store.clear()),
    async read(key: string) {
        const kept = await run<Kept | undefined>('readonly', (store) => store.get(key));
        if (kept && Date.now() - kept.at > LONGEST_MS) {
            await recordings.forget(key);

            return undefined;
        }

        return kept?.file;
    },
};
