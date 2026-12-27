import { send } from '@/lib/http';
import { t } from '@/lib/i18n';

export const canPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export async function subscription() {
    const worker = canPush ? await navigator.serviceWorker.getRegistration('/') : undefined;

    return (await worker?.pushManager.getSubscription()) ?? null;
}

export async function subscribe(key: string) {
    if ((await Notification.requestPermission()) !== 'granted') {
        throw new Error(t('The browser does not allow notifications for this site. Change it in the site settings.'));
    }
    await navigator.serviceWorker.register('/sw.js');
    const worker = await navigator.serviceWorker.ready;
    const made = await worker.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: Uint8Array.from(
            atob(
                key
                    .replaceAll('-', '+')
                    .replaceAll('_', '/')
                    .padEnd(Math.ceil(key.length / 4) * 4, '='),
            ),
            (letter) => letter.charCodeAt(0),
        ),
    });
    const { endpoint, keys } = made.toJSON();
    try {
        await send('POST', '/devices', { endpoint, p256dh: keys?.p256dh, auth: keys?.auth });
    } catch (error) {
        await made.unsubscribe();
        throw error;
    }
}

export async function unsubscribe() {
    const known = await subscription();
    if (known) {
        await send('DELETE', '/devices', { endpoint: known.endpoint });
        await known.unsubscribe();
    }
}
