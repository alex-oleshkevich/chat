import { Link } from '@inertiajs/react';

import { t } from '@/lib/i18n';

export function LegalLinks() {
    return [
        ['privacy', t('Privacy')],
        ['terms', t('Terms')],
        ['refunds', t('Refunds')],
    ].map(([page, title]) => (
        <Link key={page} href={`/legal/${page}`} className="hover:text-foreground">
            {title}
        </Link>
    ));
}
