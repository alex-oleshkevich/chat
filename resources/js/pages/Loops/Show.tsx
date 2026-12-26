import { Head, Link, router } from '@inertiajs/react';
import { FlaskConicalIcon, MessageSquareIcon, PlayIcon, SettingsIcon, Trash2Icon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { Bar } from '@/components/app-layout';
import { Answer } from '@/components/chat/message-view';
import { SourceView } from '@/components/chat/source-view';
import { Confirm } from '@/components/confirm';
import { IconButton } from '@/components/icon-button';
import { Meter } from '@/components/meter';
import { Pill } from '@/components/pill';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { Switch } from '@/components/ui/switch';
import { dateTime, describe } from '@/lib/cadence';
import { reason, send } from '@/lib/http';
import { money, shortDate, t } from '@/lib/i18n';
import { LoopState, RunState } from '@/pages/Loops/Index';
import type { Loop, Message, RunStatus } from '@/types';
import { cn } from 'cn';

const LOOK_EVERY = 1500;
const NOTHING_NEW = 'NOTHING_NEW';

interface Ran {
    id: number;
    status: RunStatus;
    reason: string | null;
    rehearsal: boolean;
    created_at: number;
    message_id: number | null;
}

interface ShowProps {
    item: Loop;
    runs: Ran[];
    run_id: number | null;
    message: Message | null;
    month_cost_nano: number;
}

export default function ShowLoop({ item, runs, run_id, message, month_cost_nano }: ShowProps) {
    const [removing, setRemoving] = useState(false);
    const [source, setSource] = useState<{ number: number; sentence: string }>();
    const base = `/loops/${item.uid}`;
    const run = runs.find((candidate) => candidate.id === run_id);
    const working = runs.some((candidate) => candidate.status === 'running');

    useEffect(() => {
        if (!working) {
            return;
        }
        const timer = setInterval(
            () => router.reload({ only: ['item', 'runs', 'message', 'month_cost_nano'] }),
            LOOK_EVERY,
        );

        return () => clearInterval(timer);
    }, [working]);

    async function attempt(work: Promise<unknown>) {
        try {
            await work;
        } catch (error) {
            toast.error(reason(error));
        }
    }
    const turn = (on: boolean) => attempt(send('PUT', `${base}/state`, { on }).then(() => router.reload()));
    const start = (rehearsal: boolean) =>
        attempt(
            send<{ run: number }>('POST', `${base}/runs`, { rehearsal }).then(({ run: id }) =>
                router.visit(`${base}?run=${id}`),
            ),
        );
    const remove = () => attempt(send('DELETE', base).then(() => router.visit('/loops')));

    return (
        <>
            <Head title={item.title} />
            <Bar>
                <h1 className="flex min-w-0 flex-1 items-center gap-2 text-[15px] tracking-tight">
                    <Link href="/loops" className="text-muted-foreground hover:text-foreground">
                        {t('Loops')}
                    </Link>
                    <span aria-hidden className="text-input">
                        /
                    </span>
                    <span className="truncate font-semibold">{item.title}</span>
                    <LoopState state={item.state} last={runs.find((candidate) => !candidate.rehearsal)?.status} />
                </h1>
                <Button variant="outline" size="sm" disabled={working} onClick={() => start(true)}>
                    <FlaskConicalIcon />
                    <span className="max-md:sr-only">{t('Trial')}</span>
                </Button>
                <Button variant="outline" size="sm" disabled={working} onClick={() => start(false)}>
                    <PlayIcon />
                    <span className="max-md:sr-only">{t('Run now')}</span>
                </Button>
                <IconButton
                    label={t('Change the loop')}
                    nativeButton={false}
                    render={<Link href={`${base}/edit`} aria-label={t('Change the loop')} />}
                >
                    <SettingsIcon />
                </IconButton>
            </Bar>
            <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-4 pb-10 lg:flex-row lg:overflow-hidden lg:pe-3 lg:pb-3 lg:ps-3.5">
                <nav aria-label={t('Runs')} className="shrink-0 lg:w-58 lg:overflow-y-auto">
                    <h2 className="px-2.5 pb-2 text-[13px] text-muted-foreground">{t('Runs')}</h2>
                    {runs.length === 0 && <p className="px-2.5">{t('It has not run yet.')}</p>}
                    <ol className="flex gap-1 overflow-x-auto lg:flex-col">
                        {runs.map((candidate) => (
                            <li key={candidate.id} className="shrink-0">
                                <Link
                                    href={`${base}?run=${candidate.id}`}
                                    preserveState
                                    aria-current={candidate.id === run_id ? 'page' : undefined}
                                    className={cn(
                                        'flex h-10 items-center justify-between gap-3 rounded-[10px] px-2.5 hover:bg-accent pointer-coarse:h-11',
                                        candidate.id === run_id && 'bg-accent font-medium',
                                    )}
                                >
                                    <span className="whitespace-nowrap">{shortDate(candidate.created_at)}</span>
                                    {candidate.rehearsal ? (
                                        <Pill>{t('Trial')}</Pill>
                                    ) : (
                                        <RunState status={candidate.status} />
                                    )}
                                </Link>
                            </li>
                        ))}
                    </ol>
                </nav>
                <section className="min-w-0 flex-1 lg:overflow-y-auto">
                    {run && (
                        <div className="mx-auto flex max-w-[720px] flex-col gap-4 pb-8">
                            <h2 className="text-base font-semibold tracking-tight">
                                {t('Result of :date', { date: dateTime(run.created_at, item.timezone) })}
                            </h2>
                            {run.reason && run.status === 'failed' && (
                                <p role="alert" className="rounded-xl bg-destructive-soft px-4 py-2.5 text-destructive">
                                    {run.reason}
                                </p>
                            )}
                            {run.status === 'same' ? (
                                <p>{t('Nothing has changed since the previous run, so we did not write to you.')}</p>
                            ) : (
                                message && (
                                    <Answer
                                        chatUid={item.uid}
                                        message={
                                            message.content.trim() === NOTHING_NEW
                                                ? { ...message, content: '' }
                                                : message
                                        }
                                        thinking={false}
                                        busy
                                        onOpenVersion={() => {}}
                                        onEdit={() => {}}
                                        onRetry={() => {}}
                                        onSource={(_, number, sentence) => setSource({ number, sentence })}
                                        onArtifact={({ uid }) => router.visit(`/a/${uid}`)}
                                    />
                                )
                            )}
                            {message && run.status === 'done' && (
                                <Button
                                    variant="outline"
                                    className="self-start"
                                    nativeButton={false}
                                    render={<Link href={`/c/${item.uid}?at=${message.id}`} />}
                                >
                                    <MessageSquareIcon />
                                    {t('Ask about this result')}
                                </Button>
                            )}
                        </div>
                    )}
                </section>
                <aside className="flex shrink-0 flex-col gap-7 rounded-2xl bg-canvas p-5 lg:w-76 lg:overflow-y-auto">
                    <section>
                        <h2 className="flex items-center justify-between font-medium">
                            {t('When')}
                            <Switch
                                aria-label={t('The loop is on')}
                                checked={item.state === 'on'}
                                onCheckedChange={turn}
                            />
                        </h2>
                        <p className="mt-1.5 first-letter:uppercase">{describe(item.cadence)}</p>
                        {item.next_at !== null && (
                            <p className="mt-1 text-[13px] text-muted-foreground">
                                {t('Next run: :time', { time: dateTime(item.next_at) })}
                            </p>
                        )}
                    </section>
                    <section>
                        <h2 className="font-medium">{t('What it does')}</h2>
                        <p dir="auto" className="mt-1.5 line-clamp-8 whitespace-pre-wrap">
                            {item.prompt}
                        </p>
                        <p className="mt-1.5 text-[13px] text-muted-foreground">
                            {item.web ? t('May search the internet') : t('Without the internet')}
                            {item.only_changes && `. ${t('Writes only if something has changed')}`}
                        </p>
                    </section>
                    <section>
                        <h2 className="mb-2 font-medium">{t('Spending this month')}</h2>
                        <Meter share={month_cost_nano / item.month_limit_nano} label={t('Spending this month')} />
                        <p className="mt-2 text-[13px] text-muted-foreground">
                            {t(':spent of :limit. When the limit ends, the loop writes to you and waits.', {
                                spent: money(month_cost_nano),
                                limit: money(item.month_limit_nano),
                            })}
                        </p>
                    </section>
                    <section>
                        <h2 className="font-medium">{t('If it fails')}</h2>
                        <p className="mt-1.5">{t('We write to you. After two failures in a row the loop stops.')}</p>
                    </section>
                    <Button variant="ghost" className="self-start text-destructive" onClick={() => setRemoving(true)}>
                        <Trash2Icon />
                        {t('Delete the loop')}
                    </Button>
                </aside>
            </div>
            <Sheet open={source !== undefined} onOpenChange={(open) => !open && setSource(undefined)}>
                <SheetContent showCloseButton={false} className="bg-canvas p-0">
                    <SheetTitle className="sr-only">{t('Details')}</SheetTitle>
                    {source && message && (
                        <SourceView
                            chatUid={item.uid}
                            message={message}
                            number={source.number}
                            sentence={source.sentence}
                            onNumber={(number) => setSource({ number, sentence: '' })}
                            onClose={() => setSource(undefined)}
                        />
                    )}
                </SheetContent>
            </Sheet>
            <Confirm
                open={removing}
                title={t('Delete “:name”?', { name: item.title })}
                action={t('Delete')}
                onConfirm={remove}
                onClose={() => setRemoving(false)}
            >
                {t('It will not run any more. Results already sent to you stay in the inbox.')}
            </Confirm>
        </>
    );
}
