import { CheckIcon, ColumnsIcon, XIcon } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { t, tn } from '@/lib/i18n';
import { offered } from '@/lib/models';
import { usePreference } from '@/lib/storage';
import type { Model } from '@/types';
import { cn } from 'cn';

const MOST = 3;

interface CompareButtonProps {
    count: number;
    onOpen: () => void;
    onOff: () => void;
}

/** Stands in the field while several models answer: a press opens their list, the cross goes back to one model. */
export function CompareButton({ count, onOpen, onOff }: CompareButtonProps) {
    const name = tn(count, ':count model', ':count models');

    return (
        <span className="flex shrink-0 items-center rounded-full bg-brand-soft text-brand">
            <button
                type="button"
                aria-label={t('Comparison: :name', { name })}
                className="flex h-8 items-center gap-1.5 rounded-s-full ps-3 text-sm font-medium pointer-coarse:h-11"
                onClick={onOpen}
            >
                <ColumnsIcon className="size-4" />
                <span className="@lg:hidden">{count}</span>
                <span className="hidden @lg:inline">{name}</span>
            </button>
            <button
                type="button"
                aria-label={t('Turn off the comparison')}
                className="grid h-8 w-8 place-items-center rounded-e-full pointer-coarse:h-11 pointer-coarse:w-10"
                onClick={onOff}
            >
                <XIcon className="size-3.5" />
            </button>
        </span>
    );
}

interface CompareDialogProps {
    models: Model[];
    /** Empty while the comparison is off. */
    chosen: number[];
    /** The part of the plan one answer of the first model takes. Null when nothing is taken from it. */
    answerPercent: number | null;
    onChoose: (ids: number[]) => void;
    onClose: () => void;
}

export function CompareDialog({ models, chosen, answerPercent, onChoose, onClose }: CompareDialogProps) {
    const listed = new Set([...offered(models).map((model) => model.id), ...chosen]);
    const short = models.filter((model) => listed.has(model.id));
    const [last, setLast] = usePreference<string>('compare', '');
    const [ids, setIds] = useState(() => {
        const before = chosen.length > 0 ? chosen : last.split(',').map(Number);

        return before.filter((id) => short.some((model) => model.id === id));
    });
    const taken = short.filter((model) => ids.includes(model.id));
    const percent = (answerPercent ?? 0) * taken.reduce((sum, model) => sum + model.weight, 0);

    function toggle(id: number) {
        setIds(ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id]);
    }

    function choose() {
        const inOrder = taken.map((model) => model.id);
        setLast(inOrder.join());
        onChoose(inOrder);
        onClose();
    }

    return (
        <Dialog open onOpenChange={(open) => !open && onClose()}>
            <DialogContent
                initialFocus={false}
                className="max-sm:top-auto max-sm:bottom-2 max-sm:max-w-[calc(100%-1rem)] max-sm:translate-y-0 sm:max-w-sm"
            >
                <DialogTitle>{t('Compare models')}</DialogTitle>
                <div className="-mx-2.5 max-h-[50dvh] overflow-y-auto">
                    {short.map((model) => {
                        const on = ids.includes(model.id);

                        return (
                            <button
                                key={model.id}
                                type="button"
                                role="checkbox"
                                aria-checked={on}
                                disabled={!on && ids.length >= MOST}
                                className="flex h-10 w-full items-center gap-3 rounded-lg px-2.5 text-start hover:bg-accent disabled:pointer-events-none disabled:opacity-50 max-md:h-12"
                                onClick={() => toggle(model.id)}
                            >
                                <span
                                    className={cn(
                                        'grid size-4 shrink-0 place-items-center rounded-[5px] shadow-[inset_0_0_0_1.5px_var(--input)]',
                                        on && 'bg-brand text-brand-foreground shadow-none',
                                    )}
                                >
                                    {on && <CheckIcon className="size-3" strokeWidth={3} />}
                                </span>
                                <span className="truncate">{model.name}</span>
                            </button>
                        );
                    })}
                </div>
                <div className="flex min-h-8 items-center justify-between gap-3">
                    <span className="text-muted-foreground">
                        {taken.length > 1 &&
                            percent > 0 &&
                            t(':percent % of the plan per question', {
                                percent: percent < 1 ? '< 1' : Math.round(percent),
                            })}
                    </span>
                    <Button disabled={taken.length < 2} onClick={choose}>
                        {chosen.length > 0 ? t('Save') : t('Turn on')}
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    );
}
