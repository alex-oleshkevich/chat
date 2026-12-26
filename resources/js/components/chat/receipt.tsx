import { ChevronDownIcon, SparklesIcon, WalletIcon } from 'lucide-react';
import { useState } from 'react';

import { approx, money, t, tn } from '@/lib/i18n';
import type { Message } from '@/types';

const WORDS_PER_TOKEN = 0.7;

export function Receipt({ message }: { message: Message }) {
    const [open, setOpen] = useState(false);
    const cost = message.cost_nano === null ? null : `${message.estimated ? '≈ ' : ''}${money(message.cost_nano)}`;

    return (
        <>
            <div className="flex h-8 min-w-0 items-center gap-3.5 text-[13px] text-muted-foreground">
                <span className="flex min-w-0 items-center gap-1.5">
                    <SparklesIcon className="size-3.5 shrink-0" />
                    <span className="truncate">{message.model_name}</span>
                </span>
                {cost && (
                    <span className="flex items-center gap-1.5 whitespace-nowrap tabular-nums">
                        <WalletIcon className="size-3.5" />
                        {cost}
                    </span>
                )}
                {cost && (
                    <button
                        type="button"
                        aria-expanded={open}
                        className="flex items-center gap-1 rounded-md font-medium text-foreground"
                        onClick={() => setOpen(!open)}
                    >
                        {t('Receipt')}
                        <ChevronDownIcon className={open ? 'size-3.5 rotate-180' : 'size-3.5'} />
                    </button>
                )}
            </div>
            {open && <Slip message={message} cost={cost} />}
        </>
    );
}

function words(tokens: number | null) {
    const count = Math.max(1, Math.round((tokens ?? 0) * WORDS_PER_TOKEN));

    return tn(count, 'about :about word', 'about :about words', { about: approx(count) });
}

function extraName(kind: string) {
    switch (kind) {
        case 'search':
            return t('Internet search');
        case 'image':
            return t('Pictures');
        case 'video':
            return t('Video');
        default:
            return t('Extra work');
    }
}

function Slip({ message, cost }: { message: Message; cost: string | null }) {
    const lines: [string, string][] = [
        [t('Read: the chat and your question'), words(message.input_tokens)],
        [t('Written'), words(message.output_tokens)],
    ];
    for (const [kind, extras] of Map.groupBy(message.extras, (extra) => extra.kind)) {
        const total = extras.reduce((sum, extra) => sum + extra.cost_nano, 0);
        lines.push([`${extraName(kind)}, ${extras[0].model}`, money(total)]);
    }
    if (message.duration_ms !== null) {
        lines.push([t('Time'), t(':count s', { count: Math.max(1, Math.round(message.duration_ms / 1000)) })]);
    }
    if (message.provider_name) {
        lines.push([t('The text went to'), message.provider_name]);
    }

    return (
        <dl className="order-last w-full max-w-md basis-full rounded-xl border bg-card px-4 py-3 text-[13.5px]">
            {lines.map(([name, value]) => (
                <div key={name} className="flex justify-between gap-4 py-1">
                    <dt className="text-muted-foreground">{name}</dt>
                    <dd className="text-end">{value}</dd>
                </div>
            ))}
            <div className="mt-2 flex justify-between gap-4 border-t pt-2.5 font-medium">
                <dt>{t('Total, paid by the workspace')}</dt>
                <dd className="tabular-nums">{cost}</dd>
            </div>
            {message.estimated && (
                <p className="mt-1 text-muted-foreground">
                    {t('≈ means the answer was cut short, so the price is our estimate.')}
                </p>
            )}
        </dl>
    );
}
