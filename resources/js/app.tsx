import '../css/app.css';
import { createInertiaApp, router } from '@inertiajs/react';

import { Fragment, lazy, Suspense, useState, type ComponentType, type ReactNode } from 'react';

import { rememberPlaces } from '@/lib/came-from';
import { loadLanguage } from '@/lib/i18n';
import { startInstalled } from '@/lib/installed';

type Frame = ComponentType<{ children: ReactNode }>;

function later(load: () => Promise<Frame>) {
    let ready: Frame | undefined;
    const Later = lazy(async () => ({ default: await load() }));

    function Outer({ children }: { children: ReactNode }) {
        const [Inner] = useState<Frame>(() => ready ?? Later);

        return (
            <Suspense fallback={null}>
                <Inner>{children}</Inner>
            </Suspense>
        );
    }

    Outer.prepare = async () => {
        ready = await load();
    };

    return Outer;
}

const AdminLayout = later(async () => (await import('@/components/admin-layout')).AdminLayout);
const AppLayout = later(async () => (await import('@/components/app-layout')).AppLayout);
const AuthLayout = later(async () => (await import('@/components/auth-layout')).AuthLayout);

const alone = ['Error', 'Invitation', 'ChatInvitation', 'Admin/Login', 'Admin/Welcome'];
const bare = ['Shared', 'Guest', 'Landing', 'Legal', 'OpenSkill'];

function frameOf(name: string) {
    if (alone.includes(name) || name.startsWith('Auth/')) {
        return AuthLayout;
    }
    if (bare.includes(name)) {
        return undefined;
    }

    return name.startsWith('Admin/') ? AdminLayout : AppLayout;
}

startInstalled();
rememberPlaces();

const frame = frameOf(document.body.dataset.screen ?? '');
void Promise.all([loadLanguage(document.documentElement.lang), frame?.prepare()]).then(() =>
    createInertiaApp({
        title: (title) => (title ? `${title} · Chat` : 'Chat'),
        layout: (name) => frameOf(name) ?? Fragment,
        progress: { color: 'var(--brand)', showSpinner: false },
    }),
);

if (import.meta.env.DEV) {
    document.addEventListener('laravel:restarted', (event) => {
        event.preventDefault();
        router.reload();
    });
}
