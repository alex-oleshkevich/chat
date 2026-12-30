import { router } from '@inertiajs/react';
import { useSyncExternalStore } from 'react';
import { toast } from 'sonner';

import { t } from '@/lib/i18n';

interface InstallPrompt extends Event {
    prompt: () => Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface LaunchQueue {
    setConsumer: (consumer: (launch: { files?: { getFile: () => Promise<File> }[] }) => void) => void;
}

/** How the site becomes an app here: the browser asks, or the person does it by hand. */
export type Way = 'ask' | 'android' | 'iphone' | 'mac';

export const ANDROID_APP = '/storage/chat.apk';

export const isInsideApp = navigator.userAgent.endsWith(' AresaChat/1.0');

const isAndroidWebView = navigator.userAgent.includes('; wv)');
const standalone = matchMedia('(display-mode: standalone)');
const listeners = new Set<() => void>();
let asking: InstallPrompt | undefined;

function tellListeners() {
    listeners.forEach((notify) => notify());
}

function byHand(): Way | undefined {
    const { userAgent, maxTouchPoints } = navigator;
    if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) {
        return 'iphone';
    }
    const safari = /Macintosh.*Version\/(\d+).*Safari/.exec(userAgent);

    return safari && Number(safari[1]) >= 17 ? 'mac' : undefined;
}

function way(): Way | undefined {
    if (/Android/.test(navigator.userAgent)) {
        return isInsideApp || isAndroidWebView ? undefined : 'android';
    }
    if (standalone.matches || ('standalone' in navigator && navigator.standalone === true)) {
        return undefined;
    }

    return asking ? 'ask' : byHand();
}

function subscribe(notify: () => void) {
    listeners.add(notify);
    standalone.addEventListener('change', notify);

    return () => {
        listeners.delete(notify);
        standalone.removeEventListener('change', notify);
    };
}

export function useInstall() {
    return useSyncExternalStore(subscribe, way);
}

export async function install() {
    const prompt = asking;
    asking = undefined;
    await prompt?.prompt();
    tellListeners();
}

function subscribeOnline(notify: () => void) {
    addEventListener('online', notify);
    addEventListener('offline', notify);

    return () => {
        removeEventListener('online', notify);
        removeEventListener('offline', notify);
    };
}

export function useOnline() {
    return useSyncExternalStore(subscribeOnline, () => navigator.onLine);
}

/** Asks the worker to save the page as it is now, as an answer comes after the page is opened. */
export function savePage() {
    navigator.serviceWorker?.controller?.postMessage({ page: location.href });
}

export async function forgetPages() {
    if ('caches' in window) {
        await caches.delete('pages');
    }
    if ('clearAppBadge' in navigator) {
        await navigator.clearAppBadge().catch(() => undefined);
    }
}

/** Words and files another app shared with this one. */
export async function takeShared() {
    if (!('caches' in window) || !(await caches.has('shared'))) {
        return undefined;
    }
    const cache = await caches.open('shared');
    const text = (await (await cache.match('/words'))?.text()) ?? '';
    const files: File[] = [];
    for (const key of await cache.keys()) {
        const saved = await cache.match(key);
        if (saved?.headers.has('x-name')) {
            const name = decodeURIComponent(saved.headers.get('x-name') ?? '');
            files.push(new File([await saved.blob()], name, { type: saved.headers.get('content-type') ?? '' }));
        }
    }
    await caches.delete('shared');

    return { text, files };
}

/** Files the person opened with this app from their computer. */
export function onOpenedFiles(take: (files: File[]) => void) {
    const { launchQueue } = window as { launchQueue?: LaunchQueue };
    launchQueue?.setConsumer(({ files = [] }) => {
        if (files.length > 0) {
            void Promise.all(files.map((file) => file.getFile())).then(take);
        }
    });
}

async function startWorker() {
    const isFirst = !navigator.serviceWorker.controller;
    await navigator.serviceWorker.register('/sw.js');
    const { active } = await navigator.serviceWorker.ready;
    if (isFirst) {
        // The worker was not there yet when this page loaded, so it is told what to save.
        const assets = performance
            .getEntriesByType('resource')
            .map(({ name }) => name)
            .filter((name) => /^\/(build|fonts)\//.test(new URL(name).pathname));
        active?.postMessage({ page: location.href, assets });
    }
}

function explainLostConnection() {
    let asked = false;
    router.on('start', ({ detail: { visit } }) => {
        asked ||= !visit.async && !visit.prefetch;
    });
    router.on('finish', ({ detail: { visit } }) => {
        asked &&= visit.async || visit.prefetch;
    });
    router.on('networkError', (event) => {
        event.preventDefault();
        if (asked) {
            toast.error(t('No connection. Check the internet and try again.'), { id: 'connection' });
        }
    });
}

export function startInstalled() {
    addEventListener('beforeinstallprompt', (event) => {
        event.preventDefault();
        asking = event as InstallPrompt;
        tellListeners();
    });
    addEventListener('appinstalled', () => {
        asking = undefined;
        tellListeners();
    });
    // After a release the old files are gone from the server, and the page must take the new ones.
    addEventListener('vite:preloadError', (event) => {
        if (navigator.onLine) {
            event.preventDefault();
            location.reload();
        }
    });
    explainLostConnection();
    // Our app cannot erase what the worker saves when a person signs out.
    if ('serviceWorker' in navigator && import.meta.env.PROD && !isInsideApp && !isAndroidWebView) {
        void startWorker().catch(() => undefined);
    }
}
