import { Head, Link } from '@inertiajs/react';
import { PlusIcon, RepeatIcon } from 'lucide-react';

import { Bar } from '@/components/app-layout';
import { NewsDot, useNews } from '@/components/bell';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { describe } from '@/lib/cadence';
import { t } from '@/lib/i18n';
import type { Loop, RunStatus } from '@/types';
import { cn } from 'cn';

interface Item extends Loop {
    /** How the last run ended. */
    last: RunStatus | null;
    /** The first words of the last result. */
    gist: string | null;
}

export default function Loops({ items }: { items: Item[] }) {
    return (
        <>
            <Head title={t('Recurring tasks')} />
            <Bar>
                <span className="flex-1" />
                <Button size="sm" nativeButton={false} render={<Link href="/loops/new" />}>
                    <PlusIcon />
                    {t('New task')}
                </Button>
            </Bar>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-10 md:px-6">
                <div className="mx-auto max-w-[720px] pt-3 md:pt-5">
                    <h1 className="text-2xl font-semibold tracking-tight">{t('Recurring tasks')}</h1>
                    {items.length === 0 ? (
                        <Nothing />
                    ) : (
                        <ul className="mt-5 divide-y border-t">
                            {items.map((item) => (
                                <Row key={item.uid} item={item} />
                            ))}
                        </ul>
                    )}
                </div>
            </div>
        </>
    );
}

function Row({ item }: { item: Item }) {
    const isNew = useNews().about(`/loops/${item.uid}`);
    const off = item.state === 'paused';

    return (
        <li>
            <Link
                href={`/loops/${item.uid}`}
                className="group -mx-3 grid gap-x-6 gap-y-1 rounded-xl px-3 py-4 hover:bg-muted/60 sm:grid-cols-[1fr_auto]"
            >
                <h2 className={cn('min-w-0 text-[15px] font-semibold', off && 'text-muted-foreground')}>
                    {item.title}
                    {isNew && <NewsDot className="ms-2 inline-block align-middle" />}
                </h2>
                <p className="text-[13.5px] leading-6 text-muted-foreground max-sm:row-start-3">
                    {off ? t('off') : describe(item.cadence)}
                </p>
                <Last item={item} />
            </Link>
        </li>
    );
}

function Last({ item: { state, last, gist } }: { item: Item }) {
    if (last === 'running') {
        return (
            <p className="flex items-center gap-2 text-[15px]">
                <Spinner className="size-3.5 text-brand" />
                {t('Preparing a new result')}
            </p>
        );
    }
    if (state === 'stopped' || last === 'failed') {
        return (
            <p className="text-[15px] text-destructive">
                {state === 'stopped' ? t('Turned off after two failures in a row') : t('It did not work last time')}
            </p>
        );
    }

    return (
        <p dir="auto" className="line-clamp-2 min-w-0 text-[15px] text-muted-foreground">
            {gist === null ? t('No results yet') : gist || t('Result')}
        </p>
    );
}

function Nothing() {
    const ideas = [
        t('Every Monday at 9 collect the news about electric cars and send me the main points'),
        t('Every day look at this page and tell me if the price changes'),
        t('On the first day of the month remind me what to pay and ask for receipts'),
    ];

    return (
        <div className="mx-auto mt-[8dvh] flex max-w-lg flex-col items-center gap-3 text-center">
            <RepeatIcon className="size-8 text-muted-foreground" />
            <h2 className="text-lg font-semibold tracking-tight">{t('Let it repeat without you')}</h2>
            <p className="text-muted-foreground">
                {t(
                    'Describe a task once in your own words. The result comes by schedule, and a bell tells you about it.',
                )}
            </p>
            <ul className="mt-3 flex w-full flex-col gap-2">
                {ideas.map((idea) => (
                    <li key={idea}>
                        <Link
                            href={`/loops/new?text=${encodeURIComponent(idea)}`}
                            className="block rounded-2xl border bg-card px-4 py-3 text-start hover:bg-muted"
                        >
                            {idea}
                        </Link>
                    </li>
                ))}
            </ul>
        </div>
    );
}
