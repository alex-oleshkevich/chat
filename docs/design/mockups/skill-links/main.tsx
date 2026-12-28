import '../css/app.css';
import { createRoot } from 'react-dom/client';

import { loadLanguage } from '@/lib/i18n';
import { screens } from './screens';

document.documentElement.lang = 'ru';
// Окну просмотра не нужны ответы сервера.
window.fetch = async () => new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
void loadLanguage('ru').then(() => {
    const Screen = screens[location.hash.slice(1)];
    createRoot(document.getElementById('app')!).render(<Screen />);
});
