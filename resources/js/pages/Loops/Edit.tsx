import { Head, router } from '@inertiajs/react';
import { FlaskConicalIcon, WandSparklesIcon } from 'lucide-react';
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { toast } from 'sonner';

import { Bar } from '@/components/app-layout';
import { Back } from '@/components/back';
import { ModelPicker } from '@/components/chat/model-picker';
import { Choice } from '@/components/choice';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { EVERY_MORNING, TIMEZONE, weekday, type Cadence } from '@/lib/cadence';
import { reason, send } from '@/lib/http';
import { t } from '@/lib/i18n';
import type { Loop, Model } from '@/types';
import { cn } from 'cn';

interface EditProps {
    item: Loop | null;
    models: Model[];
    text: string | null;
    skill: { uid: string; title: string; instructions: string } | null;
}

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
    };
}

/** A chat that did not know the time zone wrote UTC, and nobody can choose UTC by hand. */
const byLocalClock = (item: Loop): Loop => (item.timezone === 'UTC' ? { ...item, timezone: TIMEZONE } : item);

/** A closed model is not on the form, so it must not be saved again. */
const byOpenModel = (item: Loop, models: Model[]): Loop =>
    models.some((model) => model.id === item.model_id) ? item : { ...item, model_id: null };

export default function EditLoop({ item, models, text, skill }: EditProps) {
    const [begun] = useState<Draft | undefined>(() =>
        item ? byOpenModel(byLocalClock(item), models) : skill ? emptyDraft(skill) : undefined,
    );
    const [draft, setDraft] = useState(begun);
    const [busy, setBusy] = useState<string>();
    const words = useRef<HTMLTextAreaElement>(null);
    const title = item ? item.title : t('New task');
    const isChanged = draft !== undefined && JSON.stringify(draft) !== JSON.stringify(begun ?? emptyDraft(null));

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
        const body = { ...draft, on };
        const { uid } = item
            ? await send<{ uid: string }>('PUT', `/loops/${item.uid}`, body)
            : await send<{ uid: string }>('POST', '/loops', { ...body, skill: skill?.uid });

        return uid;
    }

    // A task that is off stays off, its page has the button to turn it on.
    const submit = (event: FormEvent) => {
        event.preventDefault();
        void attempt('save', async () => router.visit(`/loops/${await save(!item || item.state === 'on')}`));
    };
    const rehearse = () =>
        attempt('rehearse', async () => {
            const uid = await save(false);
            await send('POST', `/loops/${uid}/runs`, { rehearsal: true });
            router.visit(`/loops/${uid}`);
        });

    return (
        <>
            <Head title={title} />
            <Bar>
                <Back to={{ href: '/loops', name: t('Tasks') }} unsaved={isChanged && !busy} />
                <h1 className="flex min-w-0 flex-1 items-center gap-2 text-[15px] tracking-tight">
                    <span className="truncate font-semibold">{title}</span>
                </h1>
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
                    {draft && (
                        <form className="flex flex-col" onSubmit={submit}>
                            <Fields draft={draft} models={models} onChange={setDraft} />
                            <div className="mt-6 flex flex-wrap items-center gap-2">
                                <Button type="submit" disabled={busy !== undefined}>
                                    {busy === 'save' && <Spinner />}
                                    {item ? t('Save') : t('Turn on')}
                                </Button>
                                <Button
                                    type="button"
                                    variant="outline"
                                    disabled={busy !== undefined || !draft.title || !draft.prompt}
                                    onClick={rehearse}
                                >
                                    {busy === 'rehearse' ? <Spinner /> : <FlaskConicalIcon />}
                                    {t('Try it once')}
                                </Button>
                                <span className="text-[13px] text-muted-foreground">
                                    {t('A trial changes nothing outside and leaves the task off.')}
                                </span>
                            </div>
                        </form>
                    )}
                </div>
            </div>
        </>
    );
}

interface FieldsProps {
    draft: Draft;
    models: Model[];
    onChange: (draft: Draft) => void;
}

function Fields({ draft, models, onChange }: FieldsProps) {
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
        <label className="flex min-h-9 items-center gap-3">
            <Switch checked={checked} onCheckedChange={onChange} />
            {label}
        </label>
    );
}
