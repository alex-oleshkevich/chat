import { Head, Link, router } from '@inertiajs/react';
import { PlusIcon, RepeatIcon } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { Sectioned } from '@/components/section-nav';
import { useMySections } from '@/components/sections';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { describe } from '@/lib/cadence';
import { reason, send } from '@/lib/http';
import { t } from '@/lib/i18n';
import type { Loop } from '@/types';
import { cn } from 'cn';

type Item = Pick<Loop, 'uid' | 'title' | 'cadence' | 'state'>;

export default function Loops({ items }: { items: Item[] }) {
    return (
        <>
            <Head title={t('Tasks')} />
            <Sectioned
                title={t('Settings')}
                sections={useMySections()}
                actions={
                    <Button size="sm" nativeButton={false} render={<Link href="/loops/new" />}>
                        <PlusIcon />
                        {t('New task')}
                    </Button>
                }
            >
                {items.length === 0 ? (
                    <Nothing />
                ) : (
                    <ul className="max-w-2xl divide-y">
                        {items.map((item) => (
                            <Row key={item.uid} item={item} />
                        ))}
                    </ul>
                )}
            </Sectioned>
        </>
    );
}

function Row({ item }: { item: Item }) {
    const [turning, setTurning] = useState<boolean>();
    const on = turning ?? item.state === 'on';
    const stopped = item.state === 'stopped' && !on;

    async function turn(next: boolean) {
        setTurning(next);
        try {
            await send('PUT', `/loops/${item.uid}/state`, { on: next });
        } catch (error) {
            toast.error(reason(error));
        }
        router.reload({ only: ['items', 'sidebar'], onFinish: () => setTurning(undefined) });
    }

    return (
        <li className="flex items-center gap-4">
            <Link href={`/loops/${item.uid}`} className="min-w-0 flex-1 py-3">
                <span dir="auto" className={cn('block truncate font-medium', !on && 'text-muted-foreground')}>
                    {item.title}
                </span>
                <span
                    className={cn(
                        'block text-[13px] first-letter:uppercase',
                        stopped ? 'text-destructive' : 'text-muted-foreground',
                    )}
                >
                    {stopped ? t('Turned off after two failures in a row') : describe(item.cadence)}
                </span>
            </Link>
            <Switch
                aria-label={item.title}
                checked={on}
                disabled={turning !== undefined}
                onCheckedChange={(next) => void turn(next)}
            />
        </li>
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
            <ul className="mt-3 flex w-full flex-col gap-2">
                {ideas.map((idea) => (
                    <li key={idea}>
                        <Link
                            href={`/loops/new?text=${encodeURIComponent(idea)}`}
                            className="block rounded-2xl bg-card px-4 py-3 text-start shadow-lift hover:bg-muted"
                        >
                            {idea}
                        </Link>
                    </li>
                ))}
            </ul>
        </div>
    );
}
