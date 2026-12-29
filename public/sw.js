const PAGES = 'pages';
const ASSETS = 'assets-1';
const STATIC = 'static-1';
const SHARED = 'shared';
const MOST_PAGES = 80;
const MOST_ASSETS = 500;
const SHELL = '/shell';
const OFFLINE = '/offline';
const PAGE_DATA = /(<script data-page="app" type="application\/json">)([\s\S]*?)(<\/script>)/;

let erased = 0;

addEventListener('install', (event) => {
    skipWaiting();
    event.waitUntil(caches.open(STATIC).then((cache) => cache.addAll([OFFLINE, '/theme.js', '/icons/192.png'])));
});

addEventListener('activate', (event) => event.waitUntil(activate()));

async function activate() {
    const known = [PAGES, ASSETS, STATIC, SHARED];
    const names = await caches.keys();
    await Promise.all(names.filter((name) => !known.includes(name)).map((name) => caches.delete(name)));
    await registration.navigationPreload?.enable();
    await clients.claim();
}

addEventListener('fetch', (event) => {
    const { request } = event;
    const url = new URL(request.url);
    if (url.origin !== location.origin) {
        return;
    }
    if (request.method === 'POST' && url.pathname === '/share') {
        event.respondWith(takeShared(request));
    }
    if (request.method !== 'GET') {
        return;
    }
    if (/^\/(build|fonts)\//.test(url.pathname)) {
        event.respondWith(asset(request));
    } else if (url.pathname === '/theme.js' || url.pathname.startsWith('/icons/')) {
        event.respondWith(newest(request));
    } else if (request.mode === 'navigate' && request.destination === 'document') {
        event.respondWith(open(event, url, savedDocument));
    } else if (request.headers.has('x-inertia') && !request.headers.has('x-inertia-partial-component')) {
        event.respondWith(open(event, url, savedVisit));
    }
});

// The names of built files change with their contents, so a saved one is never old.
async function asset(request) {
    const cache = await caches.open(ASSETS);
    const known = await cache.match(request, { ignoreVary: true });
    if (known) {
        return known;
    }
    const response = await fetch(request);
    if (response.status === 200) {
        await cache.put(request, response.clone());
        await trim(cache, MOST_ASSETS);
    }

    return response;
}

async function newest(request) {
    const cache = await caches.open(STATIC);
    try {
        const response = await fetch(request);
        if (response.ok) {
            await cache.put(request, response.clone());
        }

        return response;
    } catch {
        return (await cache.match(request)) ?? Response.error();
    }
}

async function open(event, url, saved) {
    const asked = erased;
    try {
        const response = (await event.preloadResponse) ?? (await fetch(event.request));
        // While the server restarts, its gateway answers with these.
        const down = [502, 503, 504].includes(response.status);
        if (!down) {
            event.waitUntil(keep(url, response.clone(), asked));
        }

        return (down && (await saved(url))) || response;
    } catch {
        return (await saved(url)) ?? (event.request.mode === 'navigate' ? caches.match(OFFLINE) : Response.error());
    }
}

function keyOf({ pathname, search }) {
    if (pathname === '/') {
        return new URLSearchParams(search).has('folder') ? pathname + search : pathname;
    }

    return /^\/(c\/[^/]+|loops(\/[^/]+)?|library|archive)$/.test(pathname) ? pathname : undefined;
}

/** Saves the last look of a page the person opened, to be read without the internet. */
async function keep(url, response, asked) {
    if (!response.ok || url.pathname.startsWith('/admin')) {
        return;
    }
    const text = await response.text();
    const isVisit = response.headers.has('x-inertia');
    const data = isVisit ? text : PAGE_DATA.exec(text)?.[2];
    if (!data) {
        return;
    }
    const page = JSON.parse(data);
    if (/^(Landing$|Auth\/)/.test(page.component)) {
        erased += 1;
        await caches.delete(PAGES);

        return;
    }
    const key = keyOf(url);
    // A saved copy would outlive a temporary chat.
    if (!key || !page.props.user || page.props.chat?.temporary) {
        return;
    }

    const cache = await caches.open(PAGES);
    // The person signed out while this page was on its way, and the line above has brought the cache back.
    if (asked !== erased) {
        await caches.delete(PAGES);

        return;
    }
    if (!isVisit) {
        const { headers } = response;
        await cache.put(
            SHELL,
            new Response(text.replace(PAGE_DATA, '$1$3'), {
                headers: {
                    'content-type': 'text/html; charset=utf-8',
                    'content-security-policy': headers.get('content-security-policy') ?? '',
                },
            }),
        );
    }
    delete page.flash;
    await cache.put(key, Response.json({ ...page, url: key, props: { ...page.props, saved_at: Date.now() } }));
    await trim(cache, MOST_PAGES, ['/', SHELL]);
}

async function trim(cache, most, always = []) {
    const keys = (await cache.keys()).filter(({ url }) => !always.includes(new URL(url).pathname));
    await Promise.all(keys.slice(0, Math.max(0, keys.length - most)).map((key) => cache.delete(key)));
}

async function savedPage(url) {
    const key = keyOf(url);

    return key && (await caches.open(PAGES)).match(key);
}

async function savedVisit(url) {
    const page = await savedPage(url);

    return (
        page &&
        new Response(page.body, {
            headers: { 'content-type': 'application/json', 'x-inertia': 'true', vary: 'X-Inertia' },
        })
    );
}

async function savedDocument(url) {
    const [page, shell] = await Promise.all([savedPage(url), (await caches.open(PAGES)).match(SHELL)]);
    if (!page || !shell) {
        return;
    }
    const data = (await page.text()).replaceAll('<', '\\u003c');
    const html = (await shell.text()).replace(PAGE_DATA, (_, before, _empty, after) => before + data + after);

    return new Response(html, { headers: shell.headers });
}

addEventListener('message', (event) => {
    const { page, assets = [] } = event.data;
    const asked = erased;
    event.waitUntil(
        Promise.all([
            fetch(page).then((response) => keep(new URL(page), response, asked)),
            ...assets.map((url) => asset(new Request(url))),
        ]).catch(() => undefined),
    );
});

/** Another app gave us words or files. The new chat takes them from here. */
async function takeShared(request) {
    const form = await request.formData();
    const words = ['title', 'text', 'url'].map((name) => form.get(name)?.trim()).filter(Boolean);
    const files = form.getAll('files').filter((file) => file.size > 0);
    await caches.delete(SHARED);
    const cache = await caches.open(SHARED);
    await cache.put('/words', new Response([...new Set(words)].join('\n')));
    await Promise.all(
        files.map((file, index) =>
            cache.put(
                `/file/${index}`,
                new Response(file, { headers: { 'content-type': file.type, 'x-name': encodeURIComponent(file.name) } }),
            ),
        ),
    );

    return Response.redirect('/', 303);
}

addEventListener('push', (event) => {
    const { title, body, link, unread } = event.data.json();
    event.waitUntil(
        Promise.all([
            registration.showNotification(title, {
                body,
                icon: '/icons/192.png',
                badge: '/icons/badge.png',
                // A newer notice about the same page takes the place of the older one.
                tag: link.split('?')[0],
                renotify: true,
                data: { link },
            }),
            navigator.setAppBadge?.(unread),
            clients.matchAll({ type: 'window' }).then((pages) => pages.forEach((page) => page.postMessage('news'))),
        ]),
    );
});

addEventListener('notificationclick', (event) => {
    event.notification.close();
    event.waitUntil(show(event.notification.data.link));
});

async function show(link) {
    const pages = await clients.matchAll({ type: 'window' });
    const { pathname } = new URL(link, location.origin);
    const known = pages.find((page) => new URL(page.url).pathname === pathname) ?? pages[0];
    if (!known) {
        return clients.openWindow(link);
    }
    await known.focus();

    return known.navigate(link);
}

// The browser changes the address of a device now and then.
addEventListener('pushsubscriptionchange', (event) => event.waitUntil(renew(event)));

async function renew({ oldSubscription, newSubscription }) {
    const made =
        newSubscription ?? (oldSubscription && (await registration.pushManager.subscribe(oldSubscription.options)));
    if (made) {
        const { endpoint, keys } = made.toJSON();
        await fetch('/devices', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ endpoint, ...keys }),
        });
    }
}
