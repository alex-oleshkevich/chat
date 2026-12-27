import { Component, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { t } from '@/lib/i18n';

interface BrokenProps {
    url: string;
    children: ReactNode;
}

/** Keeps the menu alive when a page fails to draw. */
export class Broken extends Component<BrokenProps, { failed: boolean; url: string }> {
    state = { failed: false, url: this.props.url };

    static getDerivedStateFromProps({ url }: BrokenProps, state: { url: string }) {
        return url === state.url ? null : { failed: false, url };
    }

    static getDerivedStateFromError() {
        return { failed: true };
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
