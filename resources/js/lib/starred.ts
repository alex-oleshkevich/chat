import { router } from '@inertiajs/react';
import { toast } from 'sonner';

import { t } from '@/lib/i18n';

export function tellStarred() {
    toast(t('Added to favorites'), {
        action: { label: t('Open'), onClick: () => router.visit('/library?starred=true') },
    });
}
