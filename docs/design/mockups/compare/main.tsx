import './mock.css';
import { createInertiaApp } from '@inertiajs/react';
import { createRoot } from 'react-dom/client';

import { AppLayout } from '@/components/app-layout';
import { loadLanguage } from '@/lib/i18n';

import { shared } from './data';
import { Mock } from './screens';

// У мокапа нет сервера: ответы пустые, поток событий молчит.
window.fetch = () => new Promise(() => undefined);

const params = new URLSearchParams(location.search);
document.documentElement.classList.toggle('dark', params.has('dark'));

void loadLanguage('ru').then(() =>
    createInertiaApp({
        page: { component: 'Mock', props: shared, url: ['menu', 'pick', 'set'].includes(params.get('screen') ?? 'menu') ? '/' : '/c/opt', version: '', flash: {}, rememberedState: {} } as never,
        resolve: () => ({ default: Mock }) as never,
        layout: () => AppLayout,
        setup: ({ el, App, props }) => createRoot(el!).render(<App {...props} />),
    }),
);
