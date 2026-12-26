import '../css/app.css';
import { createInertiaApp, router } from '@inertiajs/react';

import { Fragment } from 'react';

import { AppLayout } from '@/components/app-layout';
import { AuthLayout } from '@/components/auth-layout';
import { loadLanguage } from '@/lib/i18n';

const alone = ['Error', 'Invitation'];

void loadLanguage(document.documentElement.lang).then(() =>
    createInertiaApp({
        title: (title) => (title ? `${title} · Chat` : 'Chat'),
        layout: (name) => {
            if (alone.includes(name) || name.startsWith('Auth/')) {
                return AuthLayout;
            }

            return name === 'Shared' ? Fragment : AppLayout;
        },
        progress: { color: 'var(--brand)', showSpinner: false },
    }),
);

if (import.meta.env.DEV) {
    document.addEventListener('laravel:restarted', (event) => {
        event.preventDefault();
        router.reload();
    });
}
