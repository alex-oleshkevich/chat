import { ImagePlusIcon, MicIcon, PaperclipIcon, SquareIcon, XIcon } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';

import { Sound } from '@/components/cards/media';
import { clockText } from '@/components/cards/parts';
import { Markdown } from '@/components/chat/markdown';
import { IconButton } from '@/components/icon-button';
import { ModelSelect, priceOf, type Job } from '@/components/model-select';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { reason, send } from '@/lib/http';
import { exact, locale, t } from '@/lib/i18n';
import { record, type Recording } from '@/lib/voice';
import type { ServiceModel as Model } from '@/types';

type Made =
    | { kind: 'text' | 'picture' | 'sound' | 'film'; data: string }
    | { kind: 'pages'; data: { title: string; url: string }[] }
    | { kind: 'lines'; data: { text: string; near: number }[] };

interface Trial {
    ms: number;
    cost_nano: number;
    result: Made | null;
    refusal: string | null;
}

interface Tried extends Trial {
    id: number;
    model: Model;
}

/** A file with the address the page can show or play. */
interface Sample {
    file: File;
    url: string;
}

const PICTURES: Job[] = ['image', 'image_edit', 'video'];

function actionOf(role: Job) {
    switch (role) {
        case 'transcription':
            return t('Recognize');
        case 'speech':
            return t('Read it aloud');
        case 'search':
        case 'embedding':
            return t('Find');
        case 'image':
        case 'image_edit':
            return t('Draw it');
        case 'video':
        case 'music':
            return t('Make it');
        default:
            return t('Ask the model');
    }
}

function read(file: File) {
    return new Promise<Sample>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve({ file, url: reader.result as string });
        reader.onerror = () => reject(new Error(t('Something went wrong. Please try again.')));
        reader.readAsDataURL(file);
    });
}

interface ModelTrialProps {
    role: Job;
    title: string;
    /** All that can do this work. */
    models: Model[];
    mainId: number | null;
    onMain: (id: number) => void;
    onClose: () => void;
}

export function ModelTrial({ role, title, models, mainId, onMain, onClose }: ModelTrialProps) {
    const [modelId, setModelId] = useState<number | null>(mainId ?? models[0]?.id ?? null);
    const [text, setText] = useState('');
    const [lines, setLines] = useState('');
    const [sample, setSample] = useState<Sample>();
    const [tried, setTried] = useState<Tried[]>([]);
    const [busy, setBusy] = useState(false);
    const leaving = useRef(new AbortController());
    const model = models.find((item) => item.id === modelId);
    const ready =
        (role === 'transcription' || text.trim() !== '') &&
        (sample !== undefined || (role !== 'transcription' && role !== 'image_edit')) &&
        (role !== 'embedding' || lines.trim() !== '');

    useEffect(() => {
        const control = (leaving.current = new AbortController());

        return () => control.abort();
    }, []);

    async function run() {
        if (!model) {
            return;
        }
        const { signal } = leaving.current;
        const form = new FormData();
        form.set('role', role);
        form.set('text', text);
        form.set('lines', lines);
        if (sample) {
            form.set('file', sample.file);
        }
        setBusy(true);
        try {
            const trial = await send<Trial>('POST', `/admin/models/${model.id}/trials`, form, signal);
            setTried((all) => [{ ...trial, id: all.length, model }, ...all]);
        } catch (error) {
            if (!signal.aborted) {
                toast.error(reason(error));
            }
        }
        setBusy(false);
    }

    const words = (label: string, rows: number) => (
        <Textarea
            aria-label={label}
            placeholder={label}
            rows={rows}
            maxLength={4000}
            className="max-h-60 resize-none"
            value={text}
            onChange={(event) => setText(event.target.value)}
        />
    );

    return (
        <Dialog open onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="max-h-[min(100dvh-2rem,var(--tall))] grid-cols-[minmax(0,1fr)] gap-0 overflow-y-auto sm:max-w-2xl">
                <DialogHeader>
                    <DialogTitle className="pe-8">{title}</DialogTitle>
                </DialogHeader>
                <div className="mt-5 flex flex-col gap-2">
                    {role === 'transcription' ? (
                        <Voice value={sample} onChange={setSample} />
                    ) : role === 'embedding' ? (
                        <>
                            <Input
                                aria-label={t('What to look for')}
                                placeholder={t('What to look for')}
                                maxLength={4000}
                                value={text}
                                onChange={(event) => setText(event.target.value)}
                            />
                            <Textarea
                                aria-label={t('Where to look, one text on a line')}
                                placeholder={t('Where to look, one text on a line')}
                                rows={4}
                                maxLength={4000}
                                className="max-h-60 resize-none"
                                value={lines}
                                onChange={(event) => setLines(event.target.value)}
                            />
                        </>
                    ) : role === 'image_edit' ? (
                        <>
                            <Picture value={sample} onChange={setSample} />
                            {words(t('What to change'), 2)}
                        </>
                    ) : role === 'image' || role === 'video' ? (
                        words(t('What to draw'), 3)
                    ) : (
                        words(t('Your text'), 3)
                    )}
                </div>
                <div className="mt-3 flex min-h-8 flex-wrap items-center gap-x-3 gap-y-2">
                    <ModelSelect
                        label={t('Model')}
                        role={role}
                        models={models}
                        value={modelId}
                        onChange={setModelId}
                        className="max-w-64 min-w-0"
                    />
                    <span className="text-[13px] text-muted-foreground tabular-nums">
                        {model && priceOf(model, role)}
                    </span>
                    {ready && model && (
                        <Button size="sm" className="ms-auto" disabled={busy} onClick={() => void run()}>
                            {busy && <Spinner />}
                            {actionOf(role)}
                        </Button>
                    )}
                </div>
                {tried.length > 0 && (
                    <ul
                        aria-live="polite"
                        className={
                            PICTURES.includes(role)
                                ? 'mt-5 grid gap-x-4 gap-y-5 border-t pt-4 sm:grid-cols-2'
                                : 'mt-5 divide-y border-t'
                        }
                    >
                        {tried.map((trial) => (
                            <Result
                                key={trial.id}
                                trial={trial}
                                small={PICTURES.includes(role)}
                                isMain={trial.model.id === mainId}
                                onMain={() => onMain(trial.model.id)}
                            />
                        ))}
                    </ul>
                )}
            </DialogContent>
        </Dialog>
    );
}

interface ResultProps {
    trial: Tried;
    /** Two stand beside each other. */
    small: boolean;
    isMain: boolean;
    onMain: () => void;
}

function Result({ trial, small, isMain, onMain }: ResultProps) {
    const { model, ms, cost_nano, result, refusal } = trial;
    const seconds = t(':count s', { count: (ms / 1000).toLocaleString(locale(), { maximumFractionDigits: 1 }) });
    const about = (
        <div className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1">
            <p className="flex-1 wrap-anywhere">
                <span className="me-2.5 font-medium">{model.name}</span>
                <span className="text-[13px] whitespace-nowrap text-muted-foreground tabular-nums">
                    {result || cost_nano > 0 ? `${seconds} · ${exact(cost_nano)}` : seconds}
                </span>
            </p>
            {isMain ? (
                <span className="text-[13px] text-muted-foreground">{t('First choice')}</span>
            ) : (
                result && (
                    <Button variant="outline" size="sm" onClick={onMain}>
                        {t('Make the first choice')}
                    </Button>
                )
            )}
        </div>
    );
    const body = result ? (
        <Work made={result} model={model} />
    ) : (
        <p className="text-destructive wrap-anywhere">{refusal}</p>
    );

    return small ? (
        <li className="flex min-w-0 flex-col gap-2">
            {body}
            {about}
        </li>
    ) : (
        <li className="flex flex-col gap-2 py-4 last:pb-0">
            {about}
            {body}
        </li>
    );
}

function Work({ made, model }: { made: Made; model: Model }): ReactNode {
    const { name, purpose } = model;

    switch (made.kind) {
        case 'text':
            if (purpose === 'chat') {
                return <Markdown text={made.data} growing={false} />;
            }

            return made.data ? (
                <p className="leading-relaxed wrap-anywhere whitespace-pre-wrap">{made.data}</p>
            ) : (
                <p className="text-muted-foreground">{t('Nothing was heard.')}</p>
            );
        case 'picture':
            return <img src={made.data} alt={name} className="w-full rounded-xl" />;
        case 'film':
            return <video src={made.data} controls playsInline aria-label={name} className="w-full rounded-xl" />;
        case 'sound':
            return <Sound bare src={made.data} name={name} />;
        case 'pages':
            return made.data.length === 0 ? (
                <p className="text-muted-foreground">{t('Nothing found')}</p>
            ) : (
                <ol className="flex flex-col gap-2">
                    {made.data.map(({ title, url }) => (
                        <li key={url} className="min-w-0">
                            <a
                                href={url}
                                target="_blank"
                                rel="noreferrer"
                                className="block truncate hover:underline pointer-coarse:leading-10"
                            >
                                {title || url}
                            </a>
                            <span className="block truncate text-[13px] text-muted-foreground">{url}</span>
                        </li>
                    ))}
                </ol>
            );
        case 'lines':
            return (
                <ol className="flex flex-col gap-2">
                    {made.data.map(({ text, near }, index) => (
                        <li key={index} className="grid grid-cols-[minmax(0,1fr)_6rem_2.5rem] items-center gap-3">
                            <span className="truncate">{text}</span>
                            <span aria-hidden className="h-1.5 rounded-full bg-accent">
                                <span
                                    className="block h-full rounded-full bg-brand"
                                    style={{ width: `${near * 100}%` }}
                                />
                            </span>
                            <span className="text-end text-[13px] tabular-nums">{Math.round(near * 100)}%</span>
                        </li>
                    ))}
                </ol>
            );
    }
}

interface SampleProps {
    value: Sample | undefined;
    onChange: (sample: Sample | undefined) => void;
}

interface FileButtonProps {
    accept: string;
    disabled?: boolean;
    onFile: (file: File) => void;
    children: ReactNode;
}

function FileButton({ accept, disabled, onFile, children }: FileButtonProps) {
    const input = useRef<HTMLInputElement>(null);

    return (
        <>
            <input
                ref={input}
                type="file"
                accept={accept}
                hidden
                onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    if (file) {
                        onFile(file);
                    }
                }}
            />
            <Button type="button" variant="outline" disabled={disabled} onClick={() => input.current?.click()}>
                {children}
            </Button>
        </>
    );
}

function Voice({ value, onChange }: SampleProps) {
    const [phase, setPhase] = useState<'idle' | 'busy' | 'on'>('idle');
    const [seconds, setSeconds] = useState(0);
    const recording = useRef<Recording>(undefined);
    const gone = useRef(false);

    useEffect(() => {
        gone.current = false;

        return () => {
            gone.current = true;
            recording.current?.drop();
        };
    }, []);

    useEffect(() => {
        if (phase !== 'on') {
            return;
        }
        const since = Date.now();
        const timer = setInterval(() => setSeconds(Math.floor((Date.now() - since) / 1000)), 250);

        return () => clearInterval(timer);
    }, [phase]);

    async function take(file: File) {
        setPhase('busy');
        try {
            onChange(await read(file));
        } catch (error) {
            toast.error(reason(error));
        }
        setPhase('idle');
    }

    async function begin() {
        setPhase('busy');
        setSeconds(0);
        try {
            const started = await record(
                () => void finish(),
                () => undefined,
            );
            if (gone.current) {
                started.drop();
                return;
            }
            recording.current = started;
            setPhase('on');
        } catch (error) {
            toast.error(reason(error));
            setPhase('idle');
        }
    }

    async function finish() {
        const file = await recording.current?.finish();
        recording.current = undefined;
        if (file) {
            await take(file);
        } else {
            setPhase('idle');
        }
    }

    if (phase === 'on') {
        return (
            <div className="flex items-center gap-3 rounded-2xl bg-muted p-3">
                <IconButton
                    label={t('Stop')}
                    className="rounded-full bg-brand-soft text-brand hover:bg-brand-soft hover:text-brand"
                    onClick={() => void finish()}
                >
                    <SquareIcon className="size-3! fill-current" />
                </IconButton>
                <span className="flex-1">{t('Listening…')}</span>
                <span className="text-[13px] tabular-nums">{clockText(seconds)}</span>
            </div>
        );
    }
    if (value) {
        return (
            <div className="flex items-center gap-1 rounded-2xl bg-muted p-3">
                <div className="min-w-0 flex-1">
                    <Sound bare src={value.url} name={value.file.name} />
                </div>
                <IconButton label={t('Remove')} onClick={() => onChange(undefined)}>
                    <XIcon />
                </IconButton>
            </div>
        );
    }

    return (
        <div className="flex flex-wrap items-center justify-center gap-2 rounded-2xl bg-muted px-4 py-10">
            <Button type="button" disabled={phase === 'busy'} onClick={() => void begin()}>
                <MicIcon />
                {t('Record')}
            </Button>
            <FileButton accept="audio/*" disabled={phase === 'busy'} onFile={(file) => void take(file)}>
                <PaperclipIcon />
                {t('Choose a file')}
            </FileButton>
        </div>
    );
}

function Picture({ value, onChange }: SampleProps) {
    if (value) {
        return (
            <div className="flex justify-center rounded-2xl bg-muted p-3">
                <span className="relative">
                    <img src={value.url} alt={value.file.name} className="max-h-48 rounded-xl" />
                    <IconButton
                        label={t('Remove')}
                        variant="secondary"
                        className="absolute top-1.5 right-1.5"
                        onClick={() => onChange(undefined)}
                    >
                        <XIcon />
                    </IconButton>
                </span>
            </div>
        );
    }

    return (
        <div className="flex justify-center rounded-2xl bg-muted px-4 py-10">
            <FileButton
                accept="image/png,image/jpeg,image/webp"
                onFile={(file) =>
                    void read(file).then(onChange, (error: unknown) => {
                        toast.error(reason(error));
                    })
                }
            >
                <ImagePlusIcon />
                {t('Choose a picture')}
            </FileButton>
        </div>
    );
}
