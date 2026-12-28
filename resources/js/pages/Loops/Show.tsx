import { Head, Link, router, usePage } from '@inertiajs/react';
import {
    EllipsisIcon,
    FolderIcon,
    HistoryIcon,
    MessageSquareIcon,
    PauseIcon,
    PencilIcon,
    PlayIcon,
    Trash2Icon,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { toast } from 'sonner';

import { Bar } from '@/components/app-layout';
import { Back } from '@/components/back';
import { Answer } from '@/components/chat/message-view';
import { SourceView } from '@/components/chat/source-view';
import { Steps } from '@/components/chat/steps';
import { Confirm } from '@/components/confirm';
import { IconButton } from '@/components/icon-button';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { Spinner } from '@/components/ui/spinner';
import { dayTime, describe, nextTime } from '@/lib/cadence';
import { reason, send } from '@/lib/http';
import { t } from '@/lib/i18n';
import { useVisible } from '@/lib/use-visible';
import type { Loop, Message, RunStatus } from '@/types';
import { cn } from 'cn';

const LOOK_EVERY = 1500;

interface Ran {
    id: number;
    status: RunStatus;
    reason: string | null;
    rehearsal: boolean;
    created_at: number;
    gist: string;
}

interface ShowProps {
    item: Loop;
    /** The newest is first. */
    runs: Ran[];
    shown: { run: number; message: Message | null } | null;
    /** The answer being written now. */
    work: Message | null;
    /** A run chosen in the history. */
    is_past: boolean;
    /** Where the task was ordered. It knows the rules and the memory of that folder. */
    folder: string | null;
}

function look() {
    router.reload({ only: ['item', 'runs', 'shown', 'work', 'is_past'] });
}

async function attempt(work: Promise<unknown>) {
    try {
        await work;
    } catch (error) {
        toast.error(reason(error));
    }
}

export default function ShowLoop({ item, runs, shown, work, is_past, folder }: ShowProps) {
    const [removing, setRemoving] = useState(false);
    const [looksBack, setLooksBack] = useState(false);
    const [starting, setStarting] = useState(false);
    const visible = useVisible();
    const { url } = usePage();
    const base = `/loops/${item.uid}`;
    const latest = runs.at(0);
    const working = latest?.status === 'running';
    const run = runs.find((candidate) => candidate.id === shown?.run);

    // A page from the history or loaded ahead may not know about the last run.
    useEffect(() => {
        if (visible) {
            look();
        }
    }, [url, visible]);

    useEffect(() => {
        if (!working) {
            return;
        }
        const timer = setInterval(look, LOOK_EVERY);

        return () => clearInterval(timer);
    }, [working]);

    const turn = (on: boolean) => attempt(send('PUT', `${base}/state`, { on }).then(look));
    const start = () => {
        setStarting(true);
        void attempt(send('POST', `${base}/runs`, { rehearsal: false }).then(() => router.visit(base))).finally(() =>
            setStarting(false),
        );
    };
    const remove = () => attempt(send('DELETE', base).then(() => router.visit('/loops')));

    return (
        <>
            <Head title={item.title} />
            <Bar>
                <Back to={{ href: '/loops', name: t('Tasks') }} />
                <span className="flex-1" />
                <Button variant="outline" size="sm" disabled={working || starting} onClick={start}>
                    <PlayIcon className="md:hidden" />
                    <span className="max-md:sr-only">{t('Run now')}</span>
                </Button>
                <Button variant="outline" size="sm" nativeButton={false} render={<Link href={`${base}/edit`} />}>
                    <PencilIcon className="md:hidden" />
                    <span className="max-md:sr-only">{t('Edit')}</span>
                </Button>
                <DropdownMenu>
                    <DropdownMenuTrigger
                        render={
                            <IconButton label={t('More')}>
                                <EllipsisIcon />
                            </IconButton>
                        }
                    />
                    <DropdownMenuContent align="end" className="w-48">
                        <DropdownMenuItem onClick={() => setLooksBack(true)}>
                            <HistoryIcon />
                            {t('History')}
                        </DropdownMenuItem>
                        {item.state === 'on' && (
                            <DropdownMenuItem onClick={() => turn(false)}>
                                <PauseIcon />
                                {t('Turn off')}
                            </DropdownMenuItem>
                        )}
                        <DropdownMenuItem variant="destructive" onClick={() => setRemoving(true)}>
                            <Trash2Icon />
                            {t('Delete')}
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </Bar>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-16 md:px-6">
                <div className="mx-auto flex max-w-[720px] flex-col gap-7 pt-3 md:pt-5">
                    <header>
                        <h1 dir="auto" className="text-2xl font-semibold tracking-tight text-balance">
                            {item.title}
                        </h1>
                        <p className="mt-1.5 text-[15px] text-muted-foreground first-letter:uppercase">
                            {describe(item.cadence)}
                            {item.next_at !== null && `. ${t('Next: :time', { time: nextTime(item, item.next_at) })}`}
                        </p>
                        {folder && (
                            <p className="mt-1 flex items-center gap-1.5 text-muted-foreground">
                                <FolderIcon className="size-4 shrink-0" />
                                <span className="truncate">{t('Works in the folder “:folder”', { folder })}</span>
                            </p>
                        )}
                    </header>
                    {!is_past && (
                        <>
                            {item.state !== 'on' && !working && (
                                <Notice
                                    title={t('The task is off')}
                                    action={
                                        <Button size="sm" onClick={() => turn(true)}>
                                            {t('Turn on')}
                                        </Button>
                                    }
                                >
                                    {item.state === 'stopped'
                                        ? t('We turned it off after two failures in a row.')
                                        : t('It does not run by itself until you turn it on.')}
                                </Notice>
                            )}
                            {working && <Working uid={item.uid} message={work} />}
                            {latest?.status === 'failed' && (
                                <Notice
                                    failed
                                    title={t('It did not work: :time', { time: dayTime(latest.created_at) })}
                                    action={
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            className="text-foreground"
                                            disabled={starting}
                                            onClick={start}
                                        >
                                            {t('Try again')}
                                        </Button>
                                    }
                                >
                                    {latest.reason}
                                </Notice>
                            )}
                            {latest?.status === 'same' && (
                                <p className="text-muted-foreground">
                                    {t('Checked :time, nothing has changed.', { time: dayTime(latest.created_at) })}
                                </p>
                            )}
                            {!latest && <p>{t('No results yet')}</p>}
                        </>
                    )}
                    {run && (
                        <section className="flex flex-col gap-3">
                            <h2 className="flex flex-wrap items-center gap-x-3 text-[13.5px] text-muted-foreground">
                                <span className="inline-block first-letter:uppercase">{dayTime(run.created_at)}</span>
                                {run.rehearsal && <span>{t('Trial')}</span>}
                                {is_past && (
                                    <Link href={base} className="text-brand hover:underline">
                                        {t('Show the latest')}
                                    </Link>
                                )}
                            </h2>
                            <Result uid={item.uid} run={run} message={shown?.message ?? null} />
                        </section>
                    )}
                </div>
            </div>
            <Sheet open={looksBack} onOpenChange={setLooksBack}>
                <SheetContent className="gap-2 overflow-y-auto p-3">
                    <SheetTitle className="px-3 pt-1.5">{t('History')}</SheetTitle>
                    {runs.length === 0 && <p className="px-3 text-muted-foreground">{t('No results yet')}</p>}
                    <ol>
                        {runs.map((candidate) => (
                            <li key={candidate.id}>
                                <Link
                                    href={`${base}?run=${candidate.id}`}
                                    aria-current={candidate.id === shown?.run ? 'page' : undefined}
                                    className={cn(
                                        'block rounded-xl px-3 py-2.5 hover:bg-accent',
                                        candidate.id === shown?.run && 'bg-accent',
                                    )}
                                    onClick={() => setLooksBack(false)}
                                >
                                    <span className="block text-[13px] text-muted-foreground first-letter:uppercase">
                                        {dayTime(candidate.created_at)}
                                    </span>
                                    <Gist run={candidate} />
                                </Link>
                            </li>
                        ))}
                    </ol>
                </SheetContent>
            </Sheet>
            <Confirm
                open={removing}
                title={t('Delete “:name”?', { name: item.title })}
                action={t('Delete')}
                onConfirm={remove}
                onClose={() => setRemoving(false)}
            >
                {t('It will not run any more, and its results will be gone too.')}
            </Confirm>
        </>
    );
}

interface NoticeProps {
    title: string;
    action: ReactNode;
    failed?: boolean;
    children: ReactNode;
}

function Notice({ title, action, failed = false, children }: NoticeProps) {
    return (
        <div
            role={failed ? 'alert' : undefined}
            className={cn(
                'flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl px-4 py-3.5',
                failed ? 'bg-destructive-soft text-destructive' : 'bg-muted',
            )}
        >
            <div className="min-w-48 flex-1">
                <p className="font-medium">{title}</p>
                <p>{children}</p>
            </div>
            {action}
        </div>
    );
}

function Working({ uid, message }: { uid: string; message: Message | null }) {
    return (
        <section className="flex flex-col gap-2 rounded-2xl bg-muted px-4 py-3.5">
            <div role="status">
                <p className="flex items-center gap-2 font-medium">
                    <Spinner className="size-4 text-brand" />
                    {t('Preparing a new result')}
                </p>
                <p className="text-muted-foreground">{t('You can leave this page, the result will wait here.')}</p>
            </div>
            {/* Only what it is busy with and its questions: the words come when they are ready. */}
            {message?.status === 'streaming' && message.steps.length > 0 && (
                <Answer
                    chatUid={uid}
                    message={{ ...message, content: '' }}
                    thinking={false}
                    busy
                    onOpenVersion={() => {}}
                    onEdit={() => {}}
                    onRetry={() => {}}
                    onSource={() => {}}
                    onArtifact={({ uid: artifact }) => router.visit(`/a/${artifact}`)}
                />
            )}
        </section>
    );
}

function isEmpty(message: Message) {
    return (
        message.content.trim() === '' &&
        [message.files, message.videos, message.artifacts, message.screens].every((made) => made.length === 0) &&
        !message.steps.some((step) => step.detail?.card)
    );
}

function Result({ uid, run, message }: { uid: string; run: Ran; message: Message | null }) {
    const [source, setSource] = useState<{ number: number; sentence: string }>();

    if (run.status === 'failed') {
        return <p className="text-destructive">{run.reason ?? t('It did not work')}</p>;
    }
    if (run.status === 'same') {
        return <p>{t('Nothing has changed since the previous result.')}</p>;
    }
    if (!message || isEmpty(message)) {
        return (
            <>
                <p>{t('This run left no text.')}</p>
                {message && <Steps steps={message.steps} growing={false} />}
                {message && <AskAbout uid={uid} message={message} />}
            </>
        );
    }

    return (
        <>
            <Answer
                plain
                reader
                chatUid={uid}
                message={message}
                thinking={false}
                busy
                onOpenVersion={() => {}}
                onEdit={() => {}}
                onRetry={() => {}}
                onSource={(_, number, sentence) => setSource({ number, sentence })}
                onArtifact={({ uid: artifact }) => router.visit(`/a/${artifact}`)}
            />
            <AskAbout uid={uid} message={message} />
            <Sheet open={source !== undefined} onOpenChange={(open) => !open && setSource(undefined)}>
                <SheetContent showCloseButton={false} className="bg-canvas p-0">
                    <SheetTitle className="sr-only">{t('Details')}</SheetTitle>
                    {source && (
                        <SourceView
                            chatUid={uid}
                            message={message}
                            number={source.number}
                            sentence={source.sentence}
                            onNumber={(number) => setSource({ number, sentence: '' })}
                            onClose={() => setSource(undefined)}
                        />
                    )}
                </SheetContent>
            </Sheet>
        </>
    );
}

function AskAbout({ uid, message }: { uid: string; message: Message }) {
    return (
        <Button
            variant="outline"
            className="self-start"
            nativeButton={false}
            render={<Link href={`/c/${uid}?at=${message.id}`} />}
        >
            <MessageSquareIcon />
            {t('Ask about this')}
        </Button>
    );
}

function Gist({ run }: { run: Ran }) {
    switch (run.status) {
        case 'running':
            return <span className="block">{t('Preparing a new result')}</span>;
        case 'failed':
            return <span className="block text-destructive">{t('It did not work')}</span>;
        case 'same':
            return <span className="block text-muted-foreground">{t('No changes')}</span>;
        case 'done':
            return (
                <span dir="auto" className="block truncate">
                    {run.gist || t('Result')}
                </span>
            );
    }
}
