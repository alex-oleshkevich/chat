import { Link } from '@inertiajs/react';
import { CornerUpLeftIcon, SplitIcon } from 'lucide-react';
import { useState } from 'react';

import { IconButton } from '@/components/icon-button';
import { Spinner } from '@/components/ui/spinner';
import { t } from '@/lib/i18n';
import type { Fork } from '@/types';

export interface Origin {
    /** Null when the old chat is deleted. */
    uid: string | null;
    title: string | null;
    message_id: number | null;
}

export function ForkButton({ onFork }: { onFork: () => Promise<void> }) {
    const [busy, setBusy] = useState(false);

    async function start() {
        setBusy(true);
        await onFork();
        setBusy(false);
    }

    return (
        <IconButton label={t('Continue in a new chat')} disabled={busy} onClick={start}>
            {busy ? <Spinner /> : <SplitIcon />}
        </IconButton>
    );
}

export function OriginLink({ origin }: { origin: Origin }) {
    if (origin.uid === null) {
        return null;
    }
    const label = t('Back to :chat', { chat: origin.title ?? '' });

    return (
        <Link
            href={`/c/${origin.uid}?at=${origin.message_id}`}
            aria-label={label}
            title={label}
            className="flex h-7 min-w-0 shrink-[2] items-center gap-1.5 rounded-lg bg-muted px-2 text-[13px] text-muted-foreground hover:text-foreground max-sm:shrink-0 max-sm:justify-center pointer-coarse:h-11 pointer-coarse:min-w-11"
        >
            <CornerUpLeftIcon className="size-3.5 shrink-0" />
            <span className="truncate max-sm:hidden">{origin.title}</span>
        </Link>
    );
}

export function Forks({ forks }: { forks: Fork[] }) {
    return (
        <ul aria-label={t('Chats started from here')} className="flex flex-wrap gap-2">
            {forks.map((fork) => (
                <li key={fork.uid} className="max-w-full">
                    <Link
                        href={`/c/${fork.uid}`}
                        className="flex h-8 items-center gap-1.5 rounded-lg bg-muted px-2.5 text-[13px] text-muted-foreground hover:text-foreground pointer-coarse:h-11"
                    >
                        <SplitIcon className="size-3.5 shrink-0" />
                        <span className="truncate">{fork.title}</span>
                    </Link>
                </li>
            ))}
        </ul>
    );
}
