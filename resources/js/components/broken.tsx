import { Component, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { send } from '@/lib/http';
import { t } from '@/lib/i18n';

interface BrokenProps {
    url: string;
    page: string;
    children: ReactNode;
}

/** An old page asks for scripts that a new release has replaced. */
const OLD_PAGE = /dynamically imported module|importing a module script/i;

/** Keeps the menu alive when a page fails to draw. */
export class Broken extends Component<BrokenProps, { failed: boolean; url: string }> {
    state = { failed: false, url: this.props.url };

    static getDerivedStateFromProps({ url }: BrokenProps, state: { url: string }) {
        return url === state.url ? null : { failed: false, url };
    }

    static getDerivedStateFromError() {
        return { failed: true };
    }

    componentDidCatch(error: unknown) {
        const { name, message, stack } = error instanceof Error ? error : { name: 'Error', message: '', stack: '' };
        if (OLD_PAGE.test(message)) {
            return;
        }
        // The message may repeat words of a chat, so it stays here.
        const known = /Minified React error #\d+/.exec(message)?.[0] ?? '';
        const places = stack?.split('\n').filter((line) => /\/assets\/\S+\.js:\d/.test(line)) ?? [];
        void send('POST', '/crashes', {
            page: this.props.page,
            error: `${name}: ${known}`,
            stack: places.join('\n').slice(0, 8000),
        }).catch(() => undefined);
    }

    render() {
        if (!this.state.failed) {
            return this.props.children;
        }

        return (
            <div role="alert" className="m-auto flex max-w-sm flex-col items-center gap-3 p-6 text-center">
                <h1 className="text-lg font-semibold tracking-tight">{t('This page did not open')}</h1>
                <p className="text-muted-foreground">{t('Your chats and files are safe. Open the page again.')}</p>
                <Button onClick={() => location.reload()}>{t('Open again')}</Button>
            </div>
        );
    }
}
