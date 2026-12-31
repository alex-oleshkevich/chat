import { Head, Link, router } from '@inertiajs/react';
import { PlusIcon, RepeatIcon, Share2Icon, Trash2Icon, XIcon } from 'lucide-react';
import { useEffect, useEffectEvent, useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import { Bar } from '@/components/app-layout';
import { Back } from '@/components/back';
import { Choice } from '@/components/choice';
import { Confirm } from '@/components/confirm';
import { IconButton } from '@/components/icon-button';
import { Pill } from '@/components/pill';
import { Segments } from '@/components/segments';
import { SkillShare } from '@/components/skill-share';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { unlessUnsaved } from '@/components/unsaved';
import { reason, send } from '@/lib/http';
import { shortDate, t } from '@/lib/i18n';
import type { Skill, SkillDraft, SkillField } from '@/types';

const MOST_FIELDS = 12;

interface EditProps {
    item: Skill | null;
    versions: (SkillDraft & { number: number; author: string; created_at: number })[];
    chat_uid: string | null;
    may_change: boolean;
}

const draftOf = ({ title, about, instructions, fields }: SkillDraft): SkillDraft => ({
    title,
    about,
    instructions,
    fields,
});

export default function EditSkill({ item, versions, chat_uid, may_change }: EditProps) {
    const [saved] = useState<SkillDraft>(() => draftOf(item ?? { title: '', about: '', instructions: '', fields: [] }));
    const [draft, setDraft] = useState(saved);
    const [busy, setBusy] = useState(chat_uid !== null);
    const [shown, setShown] = useState<number>();
    const [removing, setRemoving] = useState(false);
    const [sharing, setSharing] = useState(false);
    const base = `/skills/${item?.uid}`;
    const title = item?.title ?? t('New skill');
    const isSame = (other: SkillDraft) => JSON.stringify(draftOf(other)) === JSON.stringify(draft);
    const isChanged = !isSame(saved);
    const isUnsaved = isChanged && !versions.some(isSame);
    const change = (patch: Partial<SkillDraft>) => setDraft((known) => ({ ...known, ...patch }));

    function show(version: EditProps['versions'][number]) {
        setDraft(draftOf(version));
        setShown(version.number);
    }

    async function attempt(work: Promise<unknown>) {
        setBusy(true);
        try {
            await work;
        } catch (error) {
            toast.error(reason(error));
        }
        setBusy(false);
    }

    const collect = useEffectEvent(() => {
        if (chat_uid) {
            void attempt(send<SkillDraft>('POST', `/c/${chat_uid}/skill`).then((made) => setDraft(draftOf(made))));
        }
    });
    useEffect(() => collect(), []);

    function save(event: FormEvent) {
        event.preventDefault();
        void attempt(
            send<{ uid: string }>(item ? 'PUT' : 'POST', item ? base : '/skills', { ...draft, chat: chat_uid }).then(
                ({ uid }) => {
                    toast.success(t('Saved. Write / in any chat to use it.'));
                    router.visit(`/skills/${uid}`);
                },
            ),
        );
    }

    return (
        <>
            <Head title={title} />
            <Bar>
                <Back to={{ href: '/skills', name: t('Skills') }} unsaved={isUnsaved && !busy} />
                <h1 className="flex min-w-0 flex-1 items-center gap-2 text-[15px] tracking-tight">
                    <span className="truncate font-semibold">{title}</span>
                    {item && <Pill>{t('Version :number', { number: item.number })}</Pill>}
                </h1>
                {item && (
                    <>
                        {item.mine && (
                            <Button variant="outline" size="sm" onClick={() => setSharing(true)}>
                                <Share2Icon />
                                <span className="max-md:sr-only compact:sr-only">{t('Share')}</span>
                            </Button>
                        )}
                        <Button
                            variant="outline"
                            size="sm"
                            nativeButton={false}
                            render={<Link href={`/loops/new?skill=${item.uid}`} />}
                        >
                            <RepeatIcon />
                            <span className="max-md:sr-only compact:sr-only">{t('By schedule')}</span>
                        </Button>
                        <Button size="sm" nativeButton={false} render={<Link href={`/?skill=${item.uid}`} />}>
                            {t('Use')}
                        </Button>
                    </>
                )}
            </Bar>
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-canvas lg:flex-row lg:overflow-hidden">
                <form className="min-w-0 flex-1 md:p-6 lg:overflow-y-auto" onSubmit={save}>
                    <fieldset
                        disabled={busy || !may_change}
                        className="mx-auto max-w-3xl bg-card p-5 md:rounded-2xl md:p-8 md:shadow-hairline"
                    >
                        {chat_uid && busy && (
                            <p role="status" className="mb-4 flex items-center gap-2 text-muted-foreground">
                                <Spinner className="text-brand" />
                                {t('Collecting your way of working from the chat')}
                            </p>
                        )}
                        <FieldGroup>
                            <Field>
                                <FieldLabel htmlFor="title">{t('Name')}</FieldLabel>
                                <Input
                                    id="title"
                                    required
                                    maxLength={80}
                                    dir="auto"
                                    value={draft.title}
                                    onChange={(event) => change({ title: event.target.value })}
                                />
                            </Field>
                            <Field>
                                <FieldLabel htmlFor="about">{t('What it gives, in one line')}</FieldLabel>
                                <Input
                                    id="about"
                                    maxLength={200}
                                    dir="auto"
                                    value={draft.about}
                                    onChange={(event) => change({ about: event.target.value })}
                                />
                            </Field>
                            <Field>
                                <FieldLabel htmlFor="instructions">{t('How to do it')}</FieldLabel>
                                <Textarea
                                    id="instructions"
                                    required
                                    maxLength={20_000}
                                    dir="auto"
                                    className="min-h-44"
                                    placeholder={t('Steps, tone, length, what to avoid. Write as to a new colleague.')}
                                    value={draft.instructions}
                                    onChange={(event) => change({ instructions: event.target.value })}
                                />
                            </Field>
                            <Fields key={shown} fields={draft.fields} onChange={(fields) => change({ fields })} />
                            <Button type="submit" className="self-start" disabled={item !== null && !isChanged}>
                                {busy && <Spinner />}
                                {item ? t('Save a new version') : t('Save')}
                            </Button>
                        </FieldGroup>
                    </fieldset>
                </form>
                {item && (
                    <aside className="flex shrink-0 flex-col gap-7 bg-background p-5 max-lg:border-t lg:w-80 lg:overflow-y-auto lg:border-s">
                        <section className="flex flex-col items-start gap-2">
                            <h2 className="font-medium">{t('Who sees it')}</h2>
                            {item.mine ? (
                                <Segments
                                    label={t('Who sees it')}
                                    value={item.shared ? 'all' : 'me'}
                                    options={{ me: t('Only me'), all: t('The workspace') }}
                                    onChange={(value) =>
                                        attempt(
                                            send('PUT', `${base}/access`, { shared: value === 'all' }).then(() =>
                                                router.reload(),
                                            ),
                                        )
                                    }
                                />
                            ) : (
                                <p>{t('Made by :name', { name: item.author })}</p>
                            )}
                            <p className="text-[13px] text-muted-foreground">
                                {t('Everyone runs it in their own chats and within their own limit.')}
                            </p>
                        </section>
                        <section>
                            <h2 className="mb-1 font-medium">{t('Versions')}</h2>
                            <ol className="divide-y">
                                {versions.map((version) => (
                                    <li key={version.number}>
                                        <button
                                            type="button"
                                            aria-pressed={isSame(version)}
                                            className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-lg px-2 py-2 text-start hover:bg-accent aria-pressed:bg-accent pointer-coarse:min-h-11"
                                            onClick={() => unlessUnsaved(() => show(version))}
                                        >
                                            <span className="w-5 font-medium tabular-nums">{version.number}</span>
                                            <span className="min-w-0 flex-1 truncate">{version.author}</span>
                                            <time className="text-[13px] text-muted-foreground">
                                                {shortDate(version.created_at)}
                                            </time>
                                        </button>
                                    </li>
                                ))}
                            </ol>
                        </section>
                        {may_change && (
                            <Button
                                variant="ghost"
                                className="self-start text-destructive"
                                onClick={() => setRemoving(true)}
                            >
                                <Trash2Icon />
                                {t('Delete the skill')}
                            </Button>
                        )}
                    </aside>
                )}
            </div>
            {item && sharing && <SkillShare uid={item.uid} onClose={() => setSharing(false)} />}
            <Confirm
                open={removing}
                title={t('Delete “:name”?', { name: title })}
                action={t('Delete')}
                onConfirm={() => attempt(send('DELETE', base).then(() => router.visit('/skills')))}
                onClose={() => setRemoving(false)}
            >
                {t('Chats that used it stay as they are.')}
            </Confirm>
        </>
    );
}

interface FieldsProps {
    fields: SkillField[];
    onChange: (fields: SkillField[]) => void;
}

function Fields({ fields, onChange }: FieldsProps) {
    const change = (index: number, patch: Partial<SkillField>) =>
        onChange(fields.map((field, position) => (position === index ? { ...field, ...patch } : field)));

    return (
        <section className="flex flex-col gap-3">
            <h2 className="font-medium">{t('What it asks every time')}</h2>
            <FieldDescription className="-mt-2">
                {t('A person fills this in before the start. The model never invents what is missing.')}
            </FieldDescription>
            <ul className="flex flex-col gap-2">
                {fields.map((field, index) => (
                    <li key={index} className="flex flex-wrap items-center gap-2 rounded-xl border p-2">
                        <Input
                            required
                            maxLength={80}
                            dir="auto"
                            className="min-w-40 flex-1"
                            aria-label={t('Name of the field')}
                            value={field.label}
                            onChange={(event) => change(index, { label: event.target.value })}
                        />
                        <Choice
                            label={t('Kind')}
                            className="w-36"
                            value={field.kind}
                            options={{
                                line: t('One line'),
                                text: t('Long text'),
                                choice: t('Choice'),
                                file: t('File or picture'),
                            }}
                            onChange={(kind) => change(index, { kind })}
                        />
                        <label className="flex items-center gap-2 px-1 text-[13px] pointer-coarse:min-h-11">
                            <Switch
                                checked={field.required}
                                onCheckedChange={(required) => change(index, { required })}
                            />
                            {t('required')}
                        </label>
                        <IconButton
                            type="button"
                            label={t('Remove :name', { name: field.label })}
                            onClick={() => onChange(fields.filter((_, position) => position !== index))}
                        >
                            <XIcon />
                        </IconButton>
                        {field.kind === 'choice' && (
                            <Input
                                required
                                className="w-full"
                                aria-label={t('Options, separated by commas')}
                                placeholder={t('Options, separated by commas')}
                                defaultValue={field.options.join(', ')}
                                onChange={(event) =>
                                    change(index, {
                                        options: event.target.value
                                            .split(',')
                                            .map((option) => option.trim())
                                            .filter(Boolean),
                                    })
                                }
                            />
                        )}
                    </li>
                ))}
            </ul>
            {fields.length < MOST_FIELDS && (
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="self-start"
                    onClick={() => onChange([...fields, { label: '', kind: 'line', required: true, options: [] }])}
                >
                    <PlusIcon />
                    {t('Add a field')}
                </Button>
            )}
        </section>
    );
}
