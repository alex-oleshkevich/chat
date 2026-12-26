addEventListener('install', () => skipWaiting());
addEventListener('activate', (event) => event.waitUntil(clients.claim()));

addEventListener('push', (event) => {
    const { title, body, link } = event.data.json();
    event.waitUntil(registration.showNotification(title, { body, icon: '/favicon.svg', tag: link, data: { link } }));
});

addEventListener('notificationclick', (event) => {
    event.notification.close();
    const { link } = event.notification.data;
    event.waitUntil(
        clients.matchAll({ type: 'window' }).then((open) => {
            const known = open.find((page) => page.url.endsWith(link)) ?? open[0];

            return known ? known.focus().then((page) => page.navigate(link)) : clients.openWindow(link);
        }),
    );
});
