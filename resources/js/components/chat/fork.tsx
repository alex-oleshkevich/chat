import { Link } from '@inertiajs/react';
import { CornerUpLeftIcon, MessagesSquareIcon, ScissorsLineDashedIcon, SplitIcon } from 'lucide-react';
import { useState } from 'react';

import { Markdown } from '@/components/chat/markdown';
import { IconButton } from '@/components/icon-button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Spinner } from '@/components/ui/spinner';
import { t } from '@/lib/i18n';
import type { Fork } from '@/types';

export type ForkKind = 'forks' | 'handoffs';

export interface Origin {
    /** Null when the old chat is deleted. */
    uid: string | null;
    title: string | null;
    message_id: number | null;
    /** What the model knows of the old chat instead of its messages. */
    brief: string | null;
}

export function ForkMenu({ onFork }: { onFork: (kind: ForkKind) => Promise<void> }) {
    const [busy, setBusy] = useState(false);

    async function start(kind: ForkKind) {
        setBusy(true);
        await onFork(kind);
        setBusy(false);
    }

    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                disabled={busy}
                render={
                    <IconButton label={busy ? t('Preparing the new chat') : t('A new chat from here')}>
                        {busy ? <Spinner /> : <SplitIcon />}
                    </IconButton>
                }
            />
            <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuItem onClick={() => start('forks')}>
                    <MessagesSquareIcon />
                    {t('Continue in a new chat')}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => start('handoffs')}>
                    <ScissorsLineDashedIcon />
                    {t('New chat with a brief')}
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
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

export function Brief({ text }: { text: string }) {
    return (
        <section className="mb-6 flex flex-col gap-2 rounded-2xl bg-muted px-4 py-3">
            <header className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
                <ScissorsLineDashedIcon className="size-3.5 shrink-0" />
                {t('Brief')}
            </header>
            <Markdown text={text} growing={false} />
        </section>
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
