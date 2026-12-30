import { Form, Head, router } from '@inertiajs/react';
import { CircleAlertIcon, CircleCheckIcon, EllipsisIcon, FlaskConicalIcon, RefreshCwIcon } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { AdminHead } from '@/components/admin-layout';
import { Confirm } from '@/components/confirm';
import { FormField } from '@/components/form-field';
import { IconButton } from '@/components/icon-button';
import { costOf, ModelSelect, priceOf, type Job } from '@/components/model-select';
import { ModelTrial } from '@/components/model-trial';
import { SectionHead } from '@/components/section-nav';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { reason, send } from '@/lib/http';
import { exact, money, shortDate, t, tn } from '@/lib/i18n';
import type { ProviderKind, Purpose, ServiceModel as Model } from '@/types';

interface Provider {
    id: number;
    kind: ProviderKind;
    name: string;
    base_url: string;
    key_hint: string;
    checked_at: number | null;
    problem: string | null;
    balance_nano: number | null;
}

interface Price {
    input_pico: number;
    output_pico: number;
    cache_read_pico: number;
    cache_write_pico: number;
    long_after_tokens: number | null;
    long_multiplier: number;
}

interface CatalogModel {
    slug: string;
    name: string;
    context_tokens: number | null;
    max_output_tokens: number | null;
    price: Price | null;
    purpose: Purpose;
    sees_images: boolean;
    uses_tools: boolean;
    thinks: boolean;
    unit_nano: number | null;
}

interface ModelRole {
    role: Job;
    model_id: number | null;
    spare_id: number | null;
}

interface Markup {
    kind: string;
    permille: number;
}

interface ModelsProps {
    providers: Provider[];
    models: Model[];
    roles: ModelRole[];
    markups: Markup[];
}

const KINDS: Record<ProviderKind, string> = {
    openrouter: 'OpenRouter',
    openai: 'OpenAI',
    anthropic: 'Anthropic',
    deepseek: 'DeepSeek',
    xai: 'xAI',
    compatible: 'OpenAI-compatible',
};

const perMillion = (pico: number) => money(pico * 1000);

export default function ModelsPage({ providers, models, roles, markups }: ModelsProps) {
    const [checking, setChecking] = useState(false);
    const open = models.filter((model) => model.featured);

    return (
        <>
            <Head title={t('Models')} />
            <AdminHead title={t('Models')}>
                <Button
                    variant="outline"
                    size="sm"
                    disabled={checking}
                    onClick={() =>
                        router.post(
                            '/admin/check',
                            {},
                            {
                                preserveScroll: true,
                                onStart: () => setChecking(true),
                                onFinish: () => setChecking(false),
                                onSuccess: () => toast(t('Checked. Prices and models are fresh.')),
                            },
                        )
                    }
                >
                    {checking ? <Spinner /> : <RefreshCwIcon />}
                    {t('Check all')}
                </Button>
            </AdminHead>
            <div className="flex max-w-5xl flex-col gap-11">
                <Providers providers={providers} models={open} />
                {models.length > 0 && <Roles roles={roles} models={models} markups={markups} />}
                <Models models={models} roles={roles} />
            </div>
        </>
    );
}

const jobs = (): { role: Job; purpose: Purpose; name: string; about: string }[] => [
    { role: 'chat', purpose: 'chat', name: t('Usual chat'), about: t('New chats start with it') },
    { role: 'fast', purpose: 'chat', name: t('Small things'), about: t('Titles, summaries, memory') },
    { role: 'free', purpose: 'chat', name: t('Free answers'), about: t('When a plan is used up') },
    {
        role: 'search',
        purpose: 'chat',
        name: t('Internet search'),
        about: t('Finds pages for any model, works through OpenRouter'),
    },
    { role: 'research', purpose: 'chat', name: t('Deep research'), about: t('Searches and reads pages') },
    { role: 'image', purpose: 'image', name: t('New picture'), about: t('Drawing from words') },
    { role: 'image_edit', purpose: 'image', name: t('Photo editing'), about: t('Brush and words') },
    { role: 'video', purpose: 'video', name: t('Video'), about: t('Short scenes, works through OpenRouter') },
    { role: 'transcription', purpose: 'transcription', name: t('Speech to text'), about: t('Dictation, recordings') },
    { role: 'speech', purpose: 'speech', name: t('Reading aloud'), about: t('Answers in a voice') },
    { role: 'music', purpose: 'music', name: t('Music'), about: t('Songs and jingles from words') },
    { role: 'embedding', purpose: 'embedding', name: t('Search by meaning'), about: t('Chats, files, knowledge') },
];

const suits = (model: Model, role: Job, purpose: Purpose) =>
    model.purpose === purpose &&
    (role !== 'free' || (model.input_pico === 0 && model.output_pico === 0 && !model.is_default)) &&
    (role !== 'research' || model.uses_tools);

interface RolesProps {
    roles: ModelRole[];
    models: Model[];
    markups: Markup[];
}

function Roles({ roles, models, markups }: RolesProps) {
    const [trying, setTrying] = useState<Job>();
    const free = roles.find((item) => item.role === 'free');

    /** What a person pays. The work of the service itself and free answers take nothing from the plan. */
    function charge(model: Model, role: Job) {
        const cost = costOf(model, role);
        const kind = role === 'search' ? 'search' : model.purpose === 'chat' ? 'text' : model.purpose;
        const permille = markups.find((markup) => markup.kind === kind)?.permille;
        if (role === 'free' || permille === undefined) {
            return <span className="text-muted-foreground">{t('not charged')}</span>;
        }

        return cost !== null && exact((cost * permille) / 1000);
    }

    return (
        <section>
            <SectionHead title={t('Which model does what')} />
            <Table>
                <TableHeader>
                    <TableRow>
                        <TableHead className="ps-0">{t('Work')}</TableHead>
                        <TableHead>{t('Model')}</TableHead>
                        <TableHead>{t('If it does not respond')}</TableHead>
                        <TableHead className="text-end">{t('We pay')}</TableHead>
                        <TableHead className="text-end">{t('We charge')}</TableHead>
                        <TableHead className="w-10 pe-0">
                            <span className="sr-only">{t('Try')}</span>
                        </TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {jobs().map(({ role, purpose, name, about }) => {
                        const able = models
                            .filter(
                                (model) =>
                                    suits(model, role, purpose) &&
                                    (role !== 'chat' || ![free?.model_id, free?.spare_id].includes(model.id)),
                            )
                            .sort((one, other) => Number(other.featured) - Number(one.featured));
                        // People do not see who writes down their speech, so nothing has to be opened to them first.
                        const fit = able.filter((model) => model.featured || purpose === 'transcription');
                        const now = roles.find((item) => item.role === role) ?? { model_id: null, spare_id: null };
                        const chosen =
                            role === 'chat' ? (fit.find((model) => model.is_default)?.id ?? null) : now.model_id;
                        const model = fit.find((item) => item.id === chosen);
                        const save = (model_id: number | null, spare_id: number | null) =>
                            router.put(
                                `/admin/roles/${role}`,
                                { model_id, spare_id: spare_id === model_id ? null : spare_id },
                                { preserveScroll: true, preserveState: true },
                            );

                        return (
                            <TableRow key={role}>
                                <TableCell className="min-w-44 ps-0 whitespace-normal">
                                    <span className="block font-medium">{name}</span>
                                    <span className="block text-[13px] text-muted-foreground">{about}</span>
                                    {model?.problem && (
                                        <span className="block text-[13px] text-destructive">
                                            {t('gone at the provider')}
                                        </span>
                                    )}
                                </TableCell>
                                <TableCell>
                                    <ModelSelect
                                        label={name}
                                        role={role}
                                        models={fit}
                                        value={chosen}
                                        optional={role !== 'chat'}
                                        onChange={(id) => save(id, now.spare_id)}
                                        className="w-48"
                                    />
                                </TableCell>
                                <TableCell>
                                    <ModelSelect
                                        label={`${name}: ${t('If it does not respond')}`}
                                        role={role}
                                        models={fit.filter((item) => item.id !== chosen)}
                                        value={now.spare_id}
                                        optional
                                        onChange={(id) => save(chosen, id)}
                                        className="w-48"
                                    />
                                </TableCell>
                                <TableCell className="text-end whitespace-nowrap tabular-nums">
                                    {model && priceOf(model, role)}
                                </TableCell>
                                <TableCell className="text-end whitespace-nowrap tabular-nums">
                                    {model && charge(model, role)}
                                </TableCell>
                                <TableCell className="pe-0">
                                    <IconButton
                                        label={t('Try: :name', { name })}
                                        disabled={able.length === 0}
                                        onClick={() => setTrying(role)}
                                    >
                                        <FlaskConicalIcon />
                                    </IconButton>
                                    {trying === role && (
                                        <ModelTrial
                                            role={role}
                                            title={name}
                                            models={able}
                                            mainId={chosen}
                                            onMain={(id) => save(id, now.spare_id)}
                                            onClose={() => setTrying(undefined)}
                                        />
                                    )}
                                </TableCell>
                            </TableRow>
                        );
                    })}
                </TableBody>
            </Table>
        </section>
    );
}

function Providers({ providers, models }: { providers: Provider[]; models: Model[] }) {
    const [adding, setAdding] = useState(false);
    const [choosing, setChoosing] = useState<Provider>();
    const [removing, setRemoving] = useState<Provider>();

    return (
        <section>
            <SectionHead title={t('Where models come from')}>
                <Button onClick={() => setAdding(true)}>{t('Connect a provider')}</Button>
            </SectionHead>
            {providers.length === 0 && (
                <p className="text-muted-foreground">
                    {t('Connect a provider with your key, then choose the models people can use.')}
                </p>
            )}
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {providers.map((provider) => (
                    <li key={provider.id} className="flex flex-col gap-3 rounded-2xl p-4 shadow-hairline">
                        <div className="min-w-0 text-[13px] text-muted-foreground">
                            <p className="mb-1 flex items-center gap-2 text-sm font-medium text-foreground">
                                {provider.problem ? (
                                    <CircleAlertIcon className="size-4 text-destructive" />
                                ) : (
                                    <CircleCheckIcon className="size-4 text-brand" />
                                )}
                                <span className="truncate">{provider.name}</span>
                            </p>
                            <p className="truncate">
                                {provider.key_hint
                                    ? t('key …:end', { end: provider.key_hint })
                                    : new URL(provider.base_url).host}
                            </p>
                            <p className={provider.problem ? 'text-destructive' : undefined}>
                                {provider.problem
                                    ? t('does not respond, :time', { time: shortDate(provider.checked_at ?? 0) })
                                    : provider.balance_nano !== null
                                      ? t(':sum on the account', { sum: money(provider.balance_nano) })
                                      : tn(
                                            models.filter((model) => model.provider_id === provider.id).length,
                                            ':count model',
                                            ':count models',
                                        )}
                            </p>
                        </div>
                        <div className="flex gap-2">
                            <Button variant="outline" size="sm" onClick={() => setChoosing(provider)}>
                                {t('Add a model')}
                            </Button>
                            <Button variant="ghost" size="sm" onClick={() => setRemoving(provider)}>
                                {t('Disconnect')}
                            </Button>
                        </div>
                    </li>
                ))}
            </ul>
            <p className="mt-3 text-[13px] text-muted-foreground">
                {t('Keys are stored encrypted. Once saved, nobody sees them, you included.')}
            </p>
            {adding && <ProviderDialog onClose={() => setAdding(false)} />}
            {choosing && <ModelDialog provider={choosing} models={models} onClose={() => setChoosing(undefined)} />}
            <Confirm
                open={removing !== undefined}
                title={t('Disconnect :name?', { name: removing?.name ?? '' })}
                action={t('Disconnect')}
                onClose={() => setRemoving(undefined)}
                onConfirm={() => removing && router.delete(`/admin/providers/${removing.id}`, { preserveScroll: true })}
            >
                {t('Its models disappear for everyone and the key is erased. Chats and receipts stay.')}
            </Confirm>
        </section>
    );
}

function ProviderDialog({ onClose }: { onClose: () => void }) {
    const [kind, setKind] = useState<ProviderKind>('openrouter');

    return (
        <Dialog open onOpenChange={(open) => !open && onClose()}>
            <DialogContent>
                <Form
                    method="post"
                    action="/admin/providers"
                    transform={(data) => ({ ...data, kind })}
                    options={{ preserveScroll: true, preserveState: true }}
                    className="flex flex-col gap-5"
                    onSuccess={onClose}
                >
                    {({ errors, processing }) => (
                        <>
                            <DialogHeader>
                                <DialogTitle>{t('Connect a provider')}</DialogTitle>
                                <DialogDescription>
                                    {t('We check the key now and store it encrypted.')}
                                </DialogDescription>
                            </DialogHeader>
                            <FieldGroup>
                                <Field>
                                    <FieldLabel>{t('Provider')}</FieldLabel>
                                    <Select items={KINDS} value={kind} onValueChange={(next) => next && setKind(next)}>
                                        <SelectTrigger aria-label={t('Provider')} className="w-full">
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectGroup>
                                                {Object.entries(KINDS).map(([value, name]) => (
                                                    <SelectItem key={value} value={value}>
                                                        {name}
                                                    </SelectItem>
                                                ))}
                                            </SelectGroup>
                                        </SelectContent>
                                    </Select>
                                </Field>
                                {kind === 'compatible' && (
                                    <>
                                        <FormField name="name" label={t('Name')} maxLength={80} />
                                        <FormField
                                            name="base_url"
                                            label={t('Address')}
                                            type="url"
                                            placeholder="https://llm.example.com/v1"
                                            required
                                            error={errors.base_url}
                                        />
                                    </>
                                )}
                                <FormField
                                    name="key"
                                    label={kind === 'compatible' ? t('Key, if the server needs one') : t('Key')}
                                    type="password"
                                    autoComplete="off"
                                    required={kind !== 'compatible'}
                                    error={errors.key ?? (kind === 'compatible' ? undefined : errors.base_url)}
                                />
                            </FieldGroup>
                            <DialogFooter>
                                <Button type="submit" disabled={processing}>
                                    {processing && <Spinner />}
                                    {t('Check and connect')}
                                </Button>
                            </DialogFooter>
                        </>
                    )}
                </Form>
            </DialogContent>
        </Dialog>
    );
}

interface ModelDialogProps {
    provider: Provider;
    models: Model[];
    onClose: () => void;
}

function ModelDialog({ provider, models, onClose }: ModelDialogProps) {
    const [catalog, setCatalog] = useState<CatalogModel[]>();
    const [chosen, setChosen] = useState<CatalogModel>();
    const [purpose, setPurpose] = useState<Purpose>('chat');

    useEffect(() => {
        const control = new AbortController();
        send<CatalogModel[]>('GET', `/admin/providers/${provider.id}/catalog`, undefined, control.signal).then(
            setCatalog,
            (error: unknown) => {
                if (!control.signal.aborted) {
                    toast.error(reason(error));
                }
            },
        );

        return () => control.abort();
    }, [provider.id]);

    const known = new Set(models.filter((model) => model.provider_id === provider.id).map((model) => model.slug));

    return (
        <Dialog open onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle>{chosen ? chosen.name : t('Models of :name', { name: provider.name })}</DialogTitle>
                    <DialogDescription>
                        {chosen
                            ? t('These prices go to every receipt. Check them on the provider’s site.')
                            : t('Choose what people can use.')}
                    </DialogDescription>
                </DialogHeader>
                {chosen ? (
                    <PriceForm
                        provider={provider}
                        model={chosen}
                        onBack={() => setChosen(undefined)}
                        onDone={onClose}
                    />
                ) : catalog ? (
                    <Command className="p-0">
                        <PurposePicker value={purpose} onChange={setPurpose} />
                        <CommandInput autoFocus placeholder={t('Find a model')} />
                        <CommandList className="mt-2 max-h-[50dvh]">
                            <CommandEmpty>{t('Nothing found')}</CommandEmpty>
                            {catalog
                                .filter((model) => model.purpose === purpose)
                                .map((model) => (
                                    <CommandItem
                                        key={model.slug}
                                        value={model.slug}
                                        keywords={[model.name]}
                                        disabled={known.has(model.slug)}
                                        onSelect={() => setChosen(model)}
                                    >
                                        <span className="flex min-w-0 flex-1 flex-col">
                                            <span className="truncate font-medium">{model.name}</span>
                                            <span className="truncate text-xs text-muted-foreground">{model.slug}</span>
                                        </span>
                                        <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                                            {model.purpose === 'chat'
                                                ? model.price &&
                                                  `${perMillion(model.price.input_pico)} / ${perMillion(model.price.output_pico)}`
                                                : model.unit_nano !== null && money(model.unit_nano)}
                                        </span>
                                    </CommandItem>
                                ))}
                        </CommandList>
                    </Command>
                ) : (
                    <Spinner className="mx-auto my-10" />
                )}
            </DialogContent>
        </Dialog>
    );
}

function PurposePicker({ value, onChange }: { value: Purpose; onChange: (purpose: Purpose) => void }) {
    const names: Record<Purpose, string> = {
        chat: t('Text'),
        image: t('Pictures'),
        video: t('Video'),
        speech: t('Voice'),
        transcription: t('Hearing'),
        music: t('Music'),
        embedding: t('Meaning'),
    };

    return (
        <div role="group" aria-label={t('Kind')} className="mb-2 flex flex-wrap gap-1">
            {(Object.keys(names) as Purpose[]).map((purpose) => (
                <Button
                    key={purpose}
                    type="button"
                    size="sm"
                    variant={purpose === value ? 'secondary' : 'ghost'}
                    aria-pressed={purpose === value}
                    onClick={() => onChange(purpose)}
                >
                    {names[purpose]}
                </Button>
            ))}
        </div>
    );
}

interface PriceFormProps {
    provider: Provider;
    model: CatalogModel;
    onBack: () => void;
    onDone: () => void;
}

function PriceForm({ provider, model, onBack, onDone }: PriceFormProps) {
    const [error, setError] = useState<string>();
    const [saving, setSaving] = useState(false);
    const free = model.purpose === 'chat' ? undefined : 0;
    const dollars = (pico: number | undefined) => (pico === undefined ? '' : String(pico / 1e6));

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const pico = (name: string) => Math.round(Number(form.get(name) ?? 0) * 1e6);

        router.post(
            '/admin/models',
            {
                provider_id: provider.id,
                slug: model.slug,
                name: form.get('name') as string,
                context_tokens: model.context_tokens,
                max_output_tokens: model.max_output_tokens,
                input_pico: pico('input'),
                output_pico: pico('output'),
                cache_read_pico: pico('cache_read'),
                cache_write_pico: pico('cache_write'),
                long_after_tokens: model.price?.long_after_tokens ?? null,
                long_multiplier: model.price?.long_multiplier ?? 1,
                purpose: model.purpose,
                sees_images: model.sees_images,
                uses_tools: model.uses_tools,
                thinks: model.thinks,
                unit_nano: form.has('unit') ? Math.round(Number(form.get('unit')) * 1e9) : null,
            },
            {
                preserveScroll: true,
                preserveState: true,
                onStart: () => setSaving(true),
                onFinish: () => setSaving(false),
                onSuccess: onDone,
                onError: (errors) => setError(Object.values(errors)[0]),
            },
        );
    }

    const price = { type: 'number', min: 0, max: 1000, step: 'any', inputMode: 'decimal', required: true } as const;

    return (
        <form className="flex flex-col gap-5" onSubmit={submit}>
            <FieldGroup>
                <FormField name="name" label={t('Name for people')} defaultValue={model.name} maxLength={80} required />
                {model.purpose !== 'chat' && model.purpose !== 'embedding' && (
                    <FormField
                        name="unit"
                        label={
                            {
                                image: t('One picture, $'),
                                video: t('One second, $'),
                                speech: t('1000 letters, $'),
                                transcription: t('One minute, $'),
                                music: t('One song, $'),
                            }[model.purpose]
                        }
                        defaultValue={model.unit_nano === null ? '' : String(model.unit_nano / 1e9)}
                        {...price}
                    />
                )}
                <div className="grid grid-cols-2 gap-4">
                    <FormField
                        name="input"
                        label={t('Input, $ per million')}
                        defaultValue={dollars(model.price?.input_pico ?? free)}
                        {...price}
                    />
                    <FormField
                        name="output"
                        label={t('Output, $ per million')}
                        defaultValue={dollars(model.price?.output_pico ?? free)}
                        {...price}
                    />
                    <FormField
                        name="cache_read"
                        label={t('Cache read, $ per million')}
                        defaultValue={dollars(model.price?.cache_read_pico ?? free)}
                        {...price}
                    />
                    <FormField
                        name="cache_write"
                        label={t('Cache write, $ per million')}
                        defaultValue={dollars(model.price?.cache_write_pico ?? free)}
                        {...price}
                    />
                </div>
                {error && <FieldError>{error}</FieldError>}
            </FieldGroup>
            <DialogFooter>
                <Button type="button" variant="ghost" onClick={onBack}>
                    {t('Back')}
                </Button>
                <Button type="submit" disabled={saving}>
                    {t('Add')}
                </Button>
            </DialogFooter>
        </form>
    );
}

function Models({ models, roles }: { models: Model[]; roles: ModelRole[] }) {
    const [purpose, setPurpose] = useState<Purpose>('chat');
    const [text, setText] = useState('');
    // The open ones stand first, but a row stays in its place while it is switched.
    const [first] = useState(() => new Set(models.filter((model) => model.featured).map((model) => model.id)));
    if (models.length === 0) {
        return null;
    }

    const words = text.trim().toLowerCase();
    const found = models
        .filter(
            (model) =>
                model.purpose === purpose &&
                (model.featured || purpose !== 'transcription') &&
                `${model.name} ${model.slug}`.toLowerCase().includes(words),
        )
        .sort((one, other) => Number(first.has(other.id)) - Number(first.has(one.id)));

    return (
        <section>
            <SectionHead title={t('Models for people')} />
            <PurposePicker value={purpose} onChange={setPurpose} />
            <Input
                type="search"
                aria-label={t('Find a model')}
                placeholder={t('Find a model')}
                value={text}
                onChange={(event) => setText(event.target.value)}
            />
            {found.length === 0 && (
                <p className="py-6 text-center text-muted-foreground">
                    {words ? t('Nothing found') : t('None yet. Press “Add a model” at a provider.')}
                </p>
            )}
            <ul className="divide-y">
                {found.map((model) => (
                    <ModelRow
                        key={model.id}
                        model={model}
                        busy={
                            model.is_default ||
                            ['transcription', 'embedding'].includes(model.purpose) ||
                            roles.some((role) => [role.model_id, role.spare_id].includes(model.id))
                        }
                    />
                ))}
            </ul>
        </section>
    );
}

/** A busy model does some work of the service, so it cannot be closed. */
function ModelRow({ model, busy }: { model: Model; busy: boolean }) {
    return (
        <li className="flex items-center gap-3 py-3">
            <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 font-medium">
                    <span className="truncate">{model.name}</span>
                    {model.featured && busy && <Badge variant="secondary">{t('In use')}</Badge>}
                    {model.problem && <Badge variant="destructive">{t('gone at the provider')}</Badge>}
                </p>
                <p className="truncate text-[13px] text-muted-foreground tabular-nums">
                    {model.provider_name} ·{' '}
                    {model.purpose === 'chat'
                        ? t(':input in, :output out per million', {
                              input: perMillion(model.input_pico),
                              output: perMillion(model.output_pico),
                          })
                        : priceOf(model)}
                </p>
            </div>
            {model.featured && (
                <DropdownMenu>
                    <DropdownMenuTrigger
                        render={
                            <IconButton label={t('Actions: :name', { name: model.name })}>
                                <EllipsisIcon />
                            </IconButton>
                        }
                    />
                    <DropdownMenuContent align="end" className="w-52">
                        <DropdownMenuItem
                            variant="destructive"
                            onClick={() => router.delete(`/admin/models/${model.id}`, { preserveScroll: true })}
                        >
                            {t('Remove')}
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            )}
            <Switch
                aria-label={model.name}
                checked={model.featured}
                disabled={model.featured && busy}
                onCheckedChange={(open) =>
                    router
                        .optimistic<ModelsProps>(({ models }) => ({
                            models: models.map((other) =>
                                other.id === model.id ? { ...other, featured: open } : other,
                            ),
                        }))
                        .put(
                            `/admin/models/${model.id}/open`,
                            { open },
                            {
                                preserveScroll: true,
                                preserveState: true,
                                onError: (errors) => {
                                    toast.error(errors.open);
                                    router.reload();
                                },
                            },
                        )
                }
            />
        </li>
    );
}
