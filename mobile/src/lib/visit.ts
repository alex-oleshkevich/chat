import type { ImperativeRouter } from 'expo-router';

import { chatOf } from '@/lib/links';

/** Opens an address of the website: on a screen of the app when there is one, and otherwise as a page. */
export function go(router: ImperativeRouter, link: string, title = '') {
    const chat = chatOf(link);
    if (chat) {
        router.navigate({
            pathname: '/c/[uid]',
            params: { uid: chat.uid, ...(chat.message ? { at: String(chat.message) } : {}) },
        });
    } else if (link === '/library') {
        router.navigate(link);
    } else {
        router.push({ pathname: '/web', params: { path: link, title } });
    }
}
