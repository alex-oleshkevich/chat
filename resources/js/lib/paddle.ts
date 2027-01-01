import type { Paddle } from '@paddle/paddle-js';

import { locale } from '@/lib/i18n';

export interface PaddleWindow {
    token: string;
    price: string;
    buyer: string;
    email: string;
}

let loaded: Promise<Paddle | undefined> | undefined;
let onPaid: () => void = () => undefined;

export async function openWindow(keys: PaddleWindow, done: () => void) {
    onPaid = done;
    loaded ??= import('@paddle/paddle-js').then(({ initializePaddle }) =>
        initializePaddle({
            environment: keys.token.startsWith('live_') ? 'production' : 'sandbox',
            token: keys.token,
            eventCallback: (event) => event.name === 'checkout.completed' && onPaid(),
        }),
    );
    const paddle = await loaded;
    if (!paddle) {
        loaded = undefined;
        throw new Error('Paddle did not load');
    }
    const language = locale();
    paddle.Checkout.open({
        items: [{ priceId: keys.price, quantity: 1 }],
        customer: { email: keys.email },
        customData: { buyer: keys.buyer },
        settings: {
            // Paddle has no Ukrainian.
            locale: language === 'uk' ? 'en' : language,
            theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light',
            allowLogout: false,
        },
    });
}
