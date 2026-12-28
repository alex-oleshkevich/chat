import '../css/app.css';
import { createInertiaApp, router } from '@inertiajs/react';

import { Fragment } from 'react';

import { AdminLayout } from '@/components/admin-layout';
import { AppLayout } from '@/components/app-layout';
import { AuthLayout } from '@/components/auth-layout';
import { rememberPlaces } from '@/lib/came-from';
import { loadLanguage } from '@/lib/i18n';
import { startInstalled } from '@/lib/installed';

const alone = ['Error', 'Invitation', 'ChatInvitation', 'Admin/Login', 'Admin/Welcome'];
const bare = ['Shared', 'Guest', 'Landing', 'Legal', 'OpenSkill'];

startInstalled();
rememberPlaces();

void loadLanguage(document.documentElement.lang).then(() =>
    createInertiaApp({
        title: (title) => (title ? `${title} · Chat` : 'Chat'),
        layout: (name) => {
            if (alone.includes(name) || name.startsWith('Auth/')) {
                return AuthLayout;
            }

            if (bare.includes(name)) {
                return Fragment;
            }

            return name.startsWith('Admin/') ? AdminLayout : AppLayout;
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
