import { InfoIcon } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { Pill } from '@/components/pill';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { reason, send } from '@/lib/http';
import { t } from '@/lib/i18n';
import type { Ask, Step } from '@/types';

function Rows({ ask }: { ask: Ask }) {
    const rows = [...ask.rows, { label: t('Where it goes'), value: ask.to }];

    return (
        <dl className="max-h-[45dvh] divide-y overflow-y-auto">
            {rows.map((row) => (
                <div key={row.label} className="grid gap-x-4 gap-y-0.5 py-2.5 sm:grid-cols-[8.5rem_1fr]">
                    <dt className="text-muted-foreground first-letter:uppercase">{row.label}</dt>
                    <dd dir="auto" className="font-medium wrap-anywhere whitespace-pre-wrap">
                        {row.value}
                    </dd>
                </div>
            ))}
        </dl>
    );
}

function Why({ ask, fromScreen }: { ask: Ask; fromScreen?: boolean }) {
    const words = [
        fromScreen && t('We ask because the service drew this button, not we. This is what will really be sent.'),
        ask.destroys && t('This may change or delete something for good.'),
        ask.seen_by_all && t('Everyone in this chat will see what comes back.'),
    ].filter(Boolean);

    return words.length > 0 ? (
        <p className="flex items-start gap-2 text-[13.5px] text-muted-foreground">
            <InfoIcon className="mt-0.5 size-4 shrink-0" />
            {words.join(' ')}
        </p>
    ) : null;
}

export function AskCard({ step, base }: { step: Step; base: string }) {
    const [decided, setDecided] = useState(false);
    const ask = step.detail?.ask;
    if (!ask) {
        return null;
    }

    async function decide(allowed: boolean) {
        setDecided(true);
        try {
            await send('PUT', `${base}/steps/${encodeURIComponent(step.call_id)}`, { allowed });
        } catch (error) {
            setDecided(false);
            toast.error(reason(error));
        }
    }

    return <AskBox ask={ask} decided={decided} onDecide={(allowed) => void decide(allowed)} />;
}

interface AskBoxProps {
    ask: Ask;
    decided: boolean;
    onDecide: (allowed: boolean) => void;
}

export function AskBox({ ask, decided, onDecide }: AskBoxProps) {
    return (
        <section
            aria-label={ask.title}
            className="my-1.5 flex max-w-xl flex-col gap-3 rounded-2xl border bg-card p-4 shadow-lift sm:p-5"
        >
            <header className="flex items-start justify-between gap-3">
                <h3 className="text-base font-semibold tracking-tight first-letter:uppercase">{ask.title}</h3>
                <Pill tone="attn">{t('Needs you')}</Pill>
            </header>
            <Rows ask={ask} />
            <Why ask={ask} />
            <div className="flex flex-wrap gap-2">
                <Button disabled={decided} onClick={() => onDecide(true)}>
                    {t('Yes, do it')}
                </Button>
                <Button variant="outline" disabled={decided} onClick={() => onDecide(false)}>
                    {t('No')}
                </Button>
            </div>
        </section>
    );
}

interface AskDialogProps {
    ask: Ask;
    onDecide: (allowed: boolean) => void;
}

export function AskDialog({ ask, onDecide }: AskDialogProps) {
    return (
        <Dialog open onOpenChange={(open) => !open && onDecide(false)}>
            <DialogContent showCloseButton={false} className="gap-3 p-6">
                <header className="flex items-start justify-between gap-3">
                    <DialogTitle className="text-lg font-semibold tracking-tight first-letter:uppercase">
                        {ask.title}
                    </DialogTitle>
                    <Pill tone="attn">{t('Needs you')}</Pill>
                </header>
                <Rows ask={ask} />
                <Why ask={ask} fromScreen />
                <div className="flex flex-wrap gap-2">
                    <Button onClick={() => onDecide(true)}>{t('Yes, do it')}</Button>
                    <Button variant="outline" onClick={() => onDecide(false)}>
                        {t('No')}
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    );
}
