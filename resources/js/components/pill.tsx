import type { ReactNode } from 'react';

import { cn } from 'cn';

const TONES = {
    plain: 'bg-accent text-foreground',
    brand: 'bg-brand-soft text-brand',
    attn: 'bg-attn-soft text-attn',
    fail: 'bg-destructive-soft text-destructive',
};

export type Tone = keyof typeof TONES;

export function Pill({ tone = 'plain', children }: { tone?: Tone; children: ReactNode }) {
    return (
        <span
            className={cn(
                'inline-flex h-6 shrink-0 items-center gap-1.5 rounded-lg px-2 text-[13px] font-medium whitespace-nowrap [&>svg]:size-3.5',
                TONES[tone],
            )}
        >
            {tone === 'attn' && <span aria-hidden className="size-1.5 rounded-full bg-current" />}
            {children}
        </span>
    );
}
