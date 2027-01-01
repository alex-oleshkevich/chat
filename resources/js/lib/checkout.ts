import { router } from '@inertiajs/react';
import { toast } from 'sonner';

import { send } from '@/lib/http';
import { t } from '@/lib/i18n';
import type { PaddleWindow } from '@/lib/paddle';

type Checkout = ({ way: 'window' } & PaddleWindow) | { way: 'page'; url: string };

/** The server knows who takes the payments here and how a person goes on to pay. */
export async function pay(planId: number) {
    try {
        const checkout = await send<Checkout>('POST', '/plan/checkout', { plan_id: planId });
        if (checkout.way === 'page') {
            location.assign(checkout.url);
        } else {
            const { openWindow } = await import('@/lib/paddle');
            await openWindow(checkout, () => router.visit(`/plan/done?plan=${planId}`));
        }
    } catch {
        toast.error(t('The payment window did not open. Check the internet and try again.'));
    }
}
