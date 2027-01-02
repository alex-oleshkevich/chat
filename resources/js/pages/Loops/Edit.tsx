import { Head, Link, router, usePage } from '@inertiajs/react';
import {
    ChevronRightIcon,
    EllipsisIcon,
    FlaskConicalIcon,
    PlayIcon,
    Trash2Icon,
    WandSparklesIcon,
    PaperclipIcon,
} from 'lucide-react';
import { useEffect, useEffectEvent, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { toast } from 'sonner';

import { Bar } from '@/components/app-layout';
import { Back } from '@/components/back';
import { AttachmentTray, FilePicker, useAttachments, type PickerHandle } from '@/components/chat/attachments';
import { ModelPicker } from '@/components/chat/model-picker';
import { missing, SkillFields } from '@/components/chat/skill-picker';
import { Choice } from '@/components/choice';
import { Confirm } from '@/components/confirm';
import { IconButton } from '@/components/icon-button';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { dayTime, EVERY_MORNING, TIMEZONE, weekday, type Cadence } from '@/lib/cadence';
import { reason, send } from '@/lib/http';
import { t } from '@/lib/i18n';
import type { FileCard, Loop, Model, RunStatus, SkillField } from '@/types';
import { cn } from 'cn';

interface Ran {
    id: number;
    status: RunStatus;
    reason: string | null;
    created_at: number;
    gist: string;
    chat: string | null;
}

interface EditProps {
    item: Loop | null;
    /** The newest is first. */
    runs: Ran[];
    models: Model[];
    text: string | null;
    skill: { uid: string; title: string; instructions: string; fields: SkillField[] } | null;
    /** The files the task already has, by the label of their field. */
    attached: Record<string, FileCard[]>;
}

/** What the server takes for one task. */
const MOST_FILES = 20;

const numbers = (files: Record<string, FileCard[]>) =>
    Object.fromEntries(
        Object.entries(files)
            .filter(([, list]) => list.length > 0)
            .map(([label, list]) => [label, list.map((file) => file.uid)]),
    );

type Draft = Omit<Loop, 'uid' | 'state' | 'next_at'>;

interface Understood {
    title: string;
    prompt: string;
    cadence: Cadence;
    only_changes: boolean;
}

function emptyDraft(skill: EditProps['skill']): Draft {
    return {
        title: skill?.title ?? '',
        prompt: skill?.instructions ?? '',
        model_id: null,
        web: true,
        cadence: EVERY_MORNING,
        timezone: TIMEZONE,
        only_changes: false,
        filled: {},
    };
}

/** A chat that did not know the time zone wrote UTC, and nobody can choose UTC by hand. */
const byLocalClock = (item: Loop): Loop => (item.timezone === 'UTC' ? { ...item, timezone: TIMEZONE } : item);

/** A closed model is not on the form, so it must not be saved again. */
const byOpenModel = (item: Loop, models: Model[]): Loop =>
    models.some((model) => model.id === item.model_id) ? item : { ...item, model_id: null };

export default function EditLoop({ item, runs, models, text, skill, attached }: EditProps) {
    const looksBack = usePage().url.endsWith('?tab=history');
    const [removing, setRemoving] = useState(false);
    const [begun] = useState<Draft | undefined>(() =>
        item ? byOpenModel(byLocalClock(item), models) : skill ? emptyDraft(skill) : undefined,
    );
    const [draft, setDraft] = useState(begun);
    const [busy, setBusy] = useState<string>();
    const words = useRef<HTMLTextAreaElement>(null);
    /** A new task is saved before its trial, and a second try must not make a second task. */
    const made = useRef<string>(undefined);
    const [files, setFiles] = useState(attached);
    const [uploading, setUploading] = useState<Record<string, number>>({});
    const fields = skill?.fields ?? [];
    const lacks =
        draft &&
        fields.find(
            (field) =>
                field.required &&
                (field.kind === 'file' ? !files[field.label]?.length : missing([field], draft.filled, 0)),
        );
    const tooMany =
        fields.reduce((sum, field) => sum + (field.kind === 'file' ? (files[field.label]?.length ?? 0) : 0), 0) >
        MOST_FILES;
    const isUploading = Object.values(uploading).some(Boolean);
    const unready = busy !== undefined || isUploading || lacks !== undefined || tooMany;
    const title = item ? item.title : t('New task');
    const isChanged =
        draft !== undefined &&
        (JSON.stringify(draft) !== JSON.stringify(begun ?? emptyDraft(null)) ||
            JSON.stringify(numbers(files)) !== JSON.stringify(numbers(attached)));

    async function attempt(name: string, work: () => Promise<void>) {
        setBusy(name);
        try {
            await work();
        } catch (error) {
            toast.error(reason(error));
            setBusy(undefined);
        }
    }

    const understand = (event: FormEvent) => {
        event.preventDefault();
        const said = words.current?.value.trim();
        if (said) {
            void attempt('understand', async () => {
                const {
                    title: name,
                    prompt,
                    cadence,
                    only_changes,
                } = await send<Understood>('POST', '/loops/draft', {
                    text: said,
                });
                setDraft({ ...(draft ?? emptyDraft(null)), title: name, prompt, cadence, only_changes });
                setBusy(undefined);
            });
        }
    };

    async function save(on: boolean) {
        const body = { ...draft, on, files: numbers(files) };
        const known = item?.uid ?? made.current;
        const { uid } = known
            ? await send<{ uid: string }>('PUT', `/loops/${known}`, body)
            : await send<{ uid: string }>('POST', '/loops', { ...body, skill: skill?.uid });
        made.current = uid;

        return uid;
    }

    // A task that is off stays off until its own button turns it on.
    const submit = (event: FormEvent) => {
        event.preventDefault();
        if (unready) {
            return;
        }
        const on = !item || item.state === 'on' || (event.nativeEvent as SubmitEvent).submitter?.id === 'turn-on';
        void attempt('save', async () => {
            await save(on);
            router.visit('/loops');
        });
    };
    const run = async (uid: string, rehearsal: boolean) => {
        const { chat } = await send<{ chat: string }>('POST', `/loops/${uid}/runs`, { rehearsal });
        router.visit(`/c/${chat}`);
    };
    const rehearse = () => attempt('rehearse', async () => run(await save(false), true));
    const remove = (uid: string) =>
        attempt('remove', async () => {
            await send('DELETE', `/loops/${uid}`);
            router.visit('/loops');
        });

    const form = draft && (
        <form className="flex flex-col" onSubmit={submit}>
            {item?.state === 'stopped' && (
                <p className="text-destructive">{t('Turned off after two failures in a row')}</p>
            )}
            <Fields draft={draft} models={models} onChange={setDraft}>
                {skill && fields.length > 0 && (
                    <Line label={skill.title}>
                        <div className="flex flex-col gap-2.5">
                            <SkillFields
                                fields={fields}
                                filled={draft.filled}
                                onFill={(filled) => setDraft({ ...draft, filled })}
                                fileField={(field) => (
                                    <FieldFiles
                                        label={field.label}
                                        initial={files[field.label] ?? []}
                                        onChange={(list, pending) => {
                                            setFiles((known) => ({ ...known, [field.label]: list }));
                                            setUploading((known) => ({ ...known, [field.label]: pending }));
                                        }}
                                    />
                                )}
                            />
                            {tooMany && (
                                <p role="alert" className="text-destructive">
                                    {t('No more than :count files', { count: MOST_FILES })}
                                </p>
                            )}
                        </div>
                    </Line>
                )}
            </Fields>
            <div className="mt-6 flex flex-wrap items-center gap-2">
                {item && (
                    <Button type="submit" variant={item.state === 'on' ? 'default' : 'outline'} disabled={unready}>
                        {busy === 'save' && <Spinner />}
                        {t('Save')}
                    </Button>
                )}
                {item?.state !== 'on' && (
                    <Button id="turn-on" type="submit" disabled={unready}>
                        {busy === 'save' && !item && <Spinner />}
                        {t('Turn on')}
                    </Button>
                )}
                {item?.state !== 'on' && (
                    <Button
                        type="button"
                        variant="outline"
                        disabled={unready || !draft.title || !draft.prompt}
                        onClick={rehearse}
                    >
                        {busy === 'rehearse' ? <Spinner /> : <FlaskConicalIcon />}
                        {t('Try it once')}
                    </Button>
                )}
            </div>
        </form>
    );

    return (
        <>
            <Head title={title} />
            <Bar>
                <Back to={{ href: '/loops', name: t('Tasks') }} unsaved={isChanged && !busy} />
                <h1 className="flex min-w-0 flex-1 items-center gap-2 text-[15px] tracking-tight">
                    <span className="truncate font-semibold">{title}</span>
                </h1>
                {item && (
                    <>
                        <Button
                            variant="outline"
                            size="sm"
                            disabled={busy !== undefined || isUploading || (isChanged && unready)}
                            // What was changed on the page is saved first, or leaving it would lose the changes.
                            onClick={() =>
                                attempt('run', async () =>
                                    run(isChanged ? await save(item.state === 'on') : item.uid, false),
                                )
                            }
                        >
                            {busy === 'run' ? <Spinner /> : <PlayIcon className="md:hidden" />}
                            <span className="max-md:sr-only">{t('Run now')}</span>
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
                                <DropdownMenuItem variant="destructive" onClick={() => setRemoving(true)}>
                                    <Trash2Icon />
                                    {t('Delete')}
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </>
                )}
            </Bar>
            <div className="min-h-0 flex-1 overflow-y-auto bg-canvas md:p-6">
                <div className="mx-auto flex max-w-3xl flex-col gap-7 bg-card p-5 max-md:min-h-full md:rounded-2xl md:p-8 md:shadow-hairline">
                    {!item && (
                        <form className="flex flex-col gap-3" onSubmit={understand}>
                            <label htmlFor="words" className="text-base font-semibold tracking-tight">
                                {t('What should repeat and when?')}
                            </label>
                            <Textarea
                                id="words"
                                ref={words}
                                autoFocus
                                required
                                dir="auto"
                                maxLength={4000}
                                defaultValue={text ?? ''}
                                className="min-h-24 text-base"
                                placeholder={t(
                                    'Every day at nine look for new reviews and tell me only if there are any',
                                )}
                            />
                            <div className="flex flex-wrap items-center gap-2">
                                <Button
                                    type="submit"
                                    variant={draft ? 'outline' : 'default'}
                                    disabled={busy !== undefined}
                                >
                                    {busy === 'understand' ? <Spinner /> : <WandSparklesIcon />}
                                    {draft ? t('Fill in again') : t('Fill in the form')}
                                </Button>
                                {!draft && (
                                    <Button type="button" variant="ghost" onClick={() => setDraft(emptyDraft(null))}>
                                        {t('I will fill it in myself')}
                                    </Button>
                                )}
                            </div>
                        </form>
                    )}
                    {item ? (
                        <Tabs defaultValue={looksBack ? 'history' : 'task'}>
                            <TabsList className="w-full max-w-60">
                                <TabsTrigger value="task">{t('Task')}</TabsTrigger>
                                <TabsTrigger value="history">{t('History')}</TabsTrigger>
                            </TabsList>
                            <TabsContent value="task" keepMounted>
                                {form}
                            </TabsContent>
                            <TabsContent value="history">
                                <History runs={runs} />
                            </TabsContent>
                        </Tabs>
                    ) : (
                        form
                    )}
                </div>
            </div>
            {item && (
                <Confirm
                    open={removing}
                    title={t('Delete “:name”?', { name: item.title })}
                    action={t('Delete')}
                    onConfirm={() => remove(item.uid)}
                    onClose={() => setRemoving(false)}
                >
                    {t('Its results stay in your chats.')}
                </Confirm>
            )}
        </>
    );
}

interface FieldFilesProps {
    label: string;
    initial: FileCard[];
    onChange: (files: FileCard[], pending: number) => void;
}

function FieldFiles({ label, initial, onChange }: FieldFilesProps) {
    const files = useAttachments(initial);
    const picker = useRef<PickerHandle>(null);
    const report = useEffectEvent(() => onChange(files.files, files.pending.length));
    useEffect(() => report(), [files.files, files.pending]);

    return (
        <>
            <AttachmentTray {...files} />
            <button
                type="button"
                aria-label={`${label}: ${t('Choose or drop here')}`}
                className="flex h-10 items-center gap-2 rounded-lg border border-dashed px-3 text-muted-foreground hover:bg-accent"
                onClick={() => picker.current?.open()}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                    event.preventDefault();
                    void files.add(event.dataTransfer.files);
                }}
            >
                <PaperclipIcon className="size-4" />
                {t('Choose or drop here')}
            </button>
            <FilePicker ref={picker} onPick={files.add} />
        </>
    );
}

function History({ runs }: { runs: Ran[] }) {
    if (runs.length === 0) {
        return <p className="py-3 text-muted-foreground">{t('No results yet')}</p>;
    }

    return (
        <ol className="divide-y">
            {runs.map((run) => {
                const row = (
                    <>
                        <span className="text-[13px] text-muted-foreground first-letter:uppercase max-sm:col-span-2 sm:w-36">
                            {dayTime(run.created_at)}
                        </span>
                        <Ended run={run} />
                        {run.chat && <ChevronRightIcon className="size-4 text-muted-foreground" />}
                    </>
                );
                const shape =
                    'grid min-h-11 grid-cols-[1fr_auto] items-center gap-x-4 py-2.5 sm:grid-cols-[auto_1fr_auto]';

                return (
                    <li key={run.id}>
                        {run.chat ? (
                            <Link
                                href={`/c/${run.chat}`}
                                className={cn(shape, '-mx-2 rounded-[10px] px-2 hover:bg-muted')}
                            >
                                {row}
                            </Link>
                        ) : (
                            <div className={shape}>{row}</div>
                        )}
                    </li>
                );
            })}
        </ol>
    );
}

function Ended({ run }: { run: Ran }) {
    switch (run.status) {
        case 'running':
            return <span className="text-muted-foreground">{t('Preparing a new result')}</span>;
        case 'failed':
            return <span className="text-destructive">{run.reason ?? t('It did not work')}</span>;
        case 'same':
            return <span className="text-muted-foreground">{t('No changes')}</span>;
        case 'done':
            return (
                <span dir="auto" className="truncate">
                    {run.gist || t('Result')}
                </span>
            );
    }
}

interface FieldsProps {
    draft: Draft;
    models: Model[];
    onChange: (draft: Draft) => void;
    /** What the skill asks for, under the words of the task. */
    children: ReactNode;
}

function Fields({ draft, models, onChange, children }: FieldsProps) {
    const { cadence } = draft;
    const change = (patch: Partial<Draft>) => onChange({ ...draft, ...patch });
    const repeat = (patch: Partial<Cadence>) => change({ cadence: { ...cadence, ...patch } });
    const model = models.find((candidate) => candidate.id === draft.model_id) ?? models[0];

    return (
        <>
            <Line label={t('Name')} htmlFor="title">
                <Input
                    id="title"
                    required
                    maxLength={120}
                    dir="auto"
                    value={draft.title}
                    onChange={(event) => change({ title: event.target.value })}
                />
            </Line>
            <Line label={t('What it does')} htmlFor="prompt">
                <Textarea
                    id="prompt"
                    required
                    maxLength={20_000}
                    dir="auto"
                    className="max-h-80 min-h-28"
                    value={draft.prompt}
                    onChange={(event) => change({ prompt: event.target.value })}
                />
            </Line>
            {children}
            <Line label={t('When')}>
                <div className="flex flex-wrap items-center gap-2">
                    <Choice
                        label={t('How often')}
                        className="w-40"
                        value={cadence.every}
                        options={{
                            hour: t('every hour'),
                            day: t('every day'),
                            week: t('every week'),
                            month: t('every month'),
                        }}
                        onChange={(every) => repeat({ every })}
                    />
                    {cadence.every === 'month' && (
                        <Input
                            type="number"
                            min={1}
                            max={31}
                            required
                            aria-label={t('Day of the month')}
                            className="w-20"
                            value={cadence.month_day || 1}
                            onChange={(event) => repeat({ month_day: event.target.valueAsNumber || 1 })}
                        />
                    )}
                    <Input
                        type="time"
                        required
                        aria-label={t('Time')}
                        className="w-36"
                        value={cadence.time}
                        onChange={(event) => repeat({ time: event.target.value })}
                    />
                    <span className="text-[13px] text-muted-foreground">{draft.timezone.replaceAll('_', ' ')}</span>
                </div>
                {cadence.every === 'week' && (
                    <div role="group" aria-label={t('Days of the week')} className="mt-2 flex flex-wrap gap-1.5">
                        {[1, 2, 3, 4, 5, 6, 7].map((day) => {
                            const chosen = cadence.weekdays.includes(day);
                            const rest = cadence.weekdays.filter((known) => known !== day);

                            return (
                                <button
                                    key={day}
                                    type="button"
                                    aria-pressed={chosen}
                                    title={weekday(day)}
                                    className={cn(
                                        'h-9 min-w-11 rounded-[10px] border px-2.5 pointer-coarse:h-11',
                                        chosen && 'border-transparent bg-brand-soft font-medium text-brand',
                                    )}
                                    onClick={() =>
                                        (!chosen || rest.length > 0) &&
                                        repeat({ weekdays: chosen ? rest : [...rest, day] })
                                    }
                                >
                                    {weekday(day, 'short')}
                                </button>
                            );
                        })}
                    </div>
                )}
            </Line>
            <Line label={t('Model')}>
                <ModelPicker models={models} value={model?.id ?? null} onChange={(model_id) => change({ model_id })} />
            </Line>
            <Line label={t('Internet')}>
                <Toggle
                    label={t('May search and read pages')}
                    checked={draft.web}
                    onChange={(web) => change({ web })}
                />
            </Line>
            <Line label={t('When to write to you')}>
                <Toggle
                    label={t('Only if something has changed')}
                    checked={draft.only_changes}
                    onChange={(only_changes) => change({ only_changes })}
                />
            </Line>
        </>
    );
}

function Line({ label, htmlFor, children }: { label: string; htmlFor?: string; children: ReactNode }) {
    return (
        <div className="grid gap-x-4 gap-y-1.5 border-b py-3 last-of-type:border-0 md:grid-cols-[9rem_1fr]">
            <label htmlFor={htmlFor} className="pt-2 text-muted-foreground">
                {label}
            </label>
            <div className="min-w-0">{children}</div>
        </div>
    );
}

interface ToggleProps {
    label: string;
    checked: boolean;
    onChange: (checked: boolean) => void;
}

function Toggle({ label, checked, onChange }: ToggleProps) {
    return (
        <label className="flex min-h-9 items-center gap-3 pointer-coarse:min-h-11">
            <Switch checked={checked} onCheckedChange={onChange} />
            {label}
        </label>
    );
}
