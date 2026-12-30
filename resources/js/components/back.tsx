import { Link, router } from '@inertiajs/react';
import { ArrowLeftIcon } from 'lucide-react';
import { useEffect } from 'react';

import { Button } from '@/components/ui/button';
import { Unsaved, unlessUnsaved } from '@/components/unsaved';
import { cameFrom } from '@/lib/came-from';
import { t } from '@/lib/i18n';
import { isInsideApp } from '@/lib/installed';

declare global {
    interface Window {
        /**
         * Our Android app calls it before it leaves an editor. The step leads to the page before, when there is one.
         * Otherwise the address "app:leave" tells the app to go on, after the person was asked about work that is not saved.
         */
        leave?: (isStep: boolean) => true;
    }
}

interface BackProps {
    /** Without it the way out leads to the page the person came from. */
    to?: { href: string; name: string };
    unsaved?: boolean;
    /** Leads out without another page, when the editor lies over the chat. */
    onLeave?: () => void;
}

function origin() {
    const href = cameFrom();
    if (href.startsWith('/c/')) {
        return { href, name: t('Back to the chat') };
    }

    return { href, name: href.startsWith('/library') ? t('Library') : t('Back') };
}

export function Back({ to, unsaved = false, onLeave }: BackProps) {
    const { href, name } = to ?? origin();
    const list = to?.href;

    useEffect(() => {
        if (!isInsideApp) {
            return;
        }
        window.leave = (isStep) => {
            if (isStep && onLeave) {
                unlessUnsaved(onLeave);
            } else if (isStep && list) {
                router.visit(list, { replace: true });
            } else {
                unlessUnsaved(() => location.assign('app:leave'));
            }

            return true;
        };

        return () => {
            delete window.leave;
        };
    }, [list, onLeave]);

    if (isInsideApp) {
        return <Unsaved unsaved={unsaved} />;
    }

    return (
        <>
            <Button
                variant="outline"
                size="sm"
                nativeButton={false}
                className="shrink-0"
                render={
                    <Link
                        href={href}
                        onClick={(event) => {
                            if (onLeave) {
                                event.preventDefault();
                                unlessUnsaved(onLeave);
                            }
                        }}
                    />
                }
            >
                <ArrowLeftIcon />
                <span className="max-sm:sr-only">{name}</span>
            </Button>
            <Unsaved unsaved={unsaved} />
        </>
    );
}
