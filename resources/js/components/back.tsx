import { Link, router } from '@inertiajs/react';
import { ArrowLeftIcon } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Unsaved, leaveInApp, navigation, placeInHistory, unlessUnsaved } from '@/components/unsaved';
import { EDITORS, cameFrom } from '@/lib/came-from';
import { t } from '@/lib/i18n';
import { isInsideApp } from '@/lib/installed';

/** Where the app signs the person in, never a page to go back to. */
const DOORS = /^\/(enter|login)$/;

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

/** Steps over every saved version to the page the editor was opened from, when that page is in the history. */
function stepOut() {
    const origin = navigation
        ?.entries()
        .slice(0, placeInHistory())
        .findLast(({ url }) => {
            const path = url && new URL(url).pathname;

            return path && !EDITORS.test(path) && !DOORS.test(path);
        });
    if (origin) {
        navigation?.traverseTo(origin.key);
    } else {
        leaveInApp();
    }
}

export function Back({ to, unsaved = false, onLeave }: BackProps) {
    const { href, name } = to ?? origin();

    if (isInsideApp) {
        const onStep = onLeave ?? (to ? () => router.visit(to.href, { replace: true }) : stepOut);

        return <Unsaved unsaved={unsaved} onStep={onStep} />;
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
