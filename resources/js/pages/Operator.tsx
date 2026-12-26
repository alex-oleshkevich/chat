import { Form, Head, router, usePage } from '@inertiajs/react';
import { EllipsisIcon } from 'lucide-react';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { toast } from 'sonner';

import { Bar, Title } from '@/components/app-layout';
import { Confirm } from '@/components/confirm';
import { CopyLink } from '@/components/copy-link';
import { FormField } from '@/components/form-field';
import { IconButton } from '@/components/icon-button';
import { LimitDialog } from '@/components/limit-dialog';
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
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { reason, send } from '@/lib/http';
import { money, t, tn } from '@/lib/i18n';
import type { Model, ProviderKind } from '@/types';

interface Provider {
    id: number;
    kind: ProviderKind;
    name: string;
    base_url: string;
    key_hint: string;
}

interface Platform {
    signup_open: boolean;
    new_workspace_limit_nano: number;
    day_limit_nano: number;
}

interface Account {
    user_id: number;
    name: string;
    email: string;
    blocked: boolean;
    is_operator: boolean;
    workspace_name: string;
    people: number;
    month_cost_nano: number;
    month_limit_nano: number | null;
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
}

interface OperatorProps {
    providers: Provider[];
    platform: Platform;
    accounts: Account[];
    models: Model[];
    q: string;
}

const KINDS: Record<ProviderKind, string> = {
    openrouter: 'OpenRouter',
    openai: 'OpenAI',
    anthropic: 'Anthropic',
    compatible: 'OpenAI-compatible',
};

const perMillion = (pico: number) => money(pico * 1000);

export default function Operator({ providers, platform, accounts, models, q }: OperatorProps) {
    return (
        <>
            <Head title={t('Service')} />
            <Bar>
                <Title>{t('Service')}</Title>
            </Bar>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-16 md:px-6">
                <div className="flex max-w-4xl flex-col gap-12">
                    <Providers providers={providers} models={models} />
                    <Models models={models} />
                    <Limits platform={platform} />
                    <Accounts accounts={accounts} q={q} />
                </div>
            </div>
        </>
    );
}

function SectionHead({ title, children }: { title: string; children?: ReactNode }) {
    return (
        <header className="mb-2 flex h-9 items-center justify-between gap-4">
            <h2 className="text-base font-semibold tracking-tight">{title}</h2>
            {children}
        </header>
    );
}

function Providers({ providers, models }: { providers: Provider[]; models: Model[] }) {
    const [adding, setAdding] = useState(false);
    const [choosing, setChoosing] = useState<Provider>();
    const [removing, setRemoving] = useState<Provider>();

    return (
        <section>
            <SectionHead title={t('Providers')}>
                <Button onClick={() => setAdding(true)}>{t('Connect a provider')}</Button>
            </SectionHead>
            {providers.length === 0 && (
                <p className="text-muted-foreground">
                    {t('Connect a provider with your key, then choose the models people can use.')}
                </p>
            )}
            <ul className="divide-y">
                {providers.map((provider) => (
                    <li key={provider.id} className="flex items-center gap-3 py-3">
                        <div className="min-w-0 flex-1">
                            <p className="truncate font-medium">{provider.name}</p>
                            <p className="truncate text-[13px] text-muted-foreground">
                                {provider.base_url}
                                {provider.key_hint && ` · …${provider.key_hint}`}
                            </p>
                        </div>
                        <Button variant="outline" size="sm" onClick={() => setChoosing(provider)}>
                            {t('Add a model')}
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => setRemoving(provider)}>
                            {t('Disconnect')}
                        </Button>
                    </li>
                ))}
            </ul>
            {adding && <ProviderDialog onClose={() => setAdding(false)} />}
            {choosing && <ModelDialog provider={choosing} models={models} onClose={() => setChoosing(undefined)} />}
            <Confirm
                open={removing !== undefined}
                title={t('Disconnect :name?', { name: removing?.name ?? '' })}
                action={t('Disconnect')}
                onClose={() => setRemoving(undefined)}
                onConfirm={() =>
                    removing && router.delete(`/operator/providers/${removing.id}`, { preserveScroll: true })
                }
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
                    action="/operator/providers"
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

    useEffect(() => {
        const control = new AbortController();
        send<CatalogModel[]>('GET', `/operator/providers/${provider.id}/catalog`, undefined, control.signal).then(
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
                        <CommandInput autoFocus placeholder={t('Find a model')} />
                        <CommandList className="mt-2 max-h-[50dvh]">
                            <CommandEmpty>{t('Nothing found')}</CommandEmpty>
                            {catalog.map((model) => (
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
                                    {model.price && (
                                        <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                                            {perMillion(model.price.input_pico)} / {perMillion(model.price.output_pico)}
                                        </span>
                                    )}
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

interface PriceFormProps {
    provider: Provider;
    model: CatalogModel;
    onBack: () => void;
    onDone: () => void;
}

function PriceForm({ provider, model, onBack, onDone }: PriceFormProps) {
    const [error, setError] = useState<string>();
    const [saving, setSaving] = useState(false);
    const dollars = (pico: number | undefined) => (pico === undefined ? '' : String(pico / 1e6));

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const pico = (name: string) => Math.round(Number(form.get(name)) * 1e6);

        router.post(
            '/operator/models',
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
                <div className="grid grid-cols-2 gap-4">
                    <FormField
                        name="input"
                        label={t('Input, $ per million')}
                        defaultValue={dollars(model.price?.input_pico)}
                        {...price}
                    />
                    <FormField
                        name="output"
                        label={t('Output, $ per million')}
                        defaultValue={dollars(model.price?.output_pico)}
                        {...price}
                    />
                    <FormField
                        name="cache_read"
                        label={t('Cache read, $ per million')}
                        defaultValue={dollars(model.price?.cache_read_pico)}
                        {...price}
                    />
                    <FormField
                        name="cache_write"
                        label={t('Cache write, $ per million')}
                        defaultValue={dollars(model.price?.cache_write_pico)}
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

function Models({ models }: { models: Model[] }) {
    if (models.length === 0) {
        return null;
    }

    return (
        <section>
            <SectionHead title={t('Models for people')} />
            <ul className="divide-y">
                {models.map((model) => (
                    <li key={model.id} className="flex items-center gap-3 py-3">
                        <div className="min-w-0 flex-1">
                            <p className="flex items-center gap-2 font-medium">
                                <span className="truncate">{model.name}</span>
                                {model.is_default && <Badge variant="secondary">{t('First choice')}</Badge>}
                            </p>
                            <p className="truncate text-[13px] text-muted-foreground tabular-nums">
                                {model.provider_name} ·{' '}
                                {t(':input in, :output out per million', {
                                    input: perMillion(model.input_pico),
                                    output: perMillion(model.output_pico),
                                })}
                            </p>
                        </div>
                        <DropdownMenu>
                            <DropdownMenuTrigger
                                render={
                                    <IconButton label={t('Actions: :name', { name: model.name })}>
                                        <EllipsisIcon />
                                    </IconButton>
                                }
                            />
                            <DropdownMenuContent align="end" className="w-52">
                                {!model.is_default && (
                                    <DropdownMenuItem
                                        onClick={() =>
                                            router.put(
                                                `/operator/models/${model.id}/default`,
                                                {},
                                                { preserveScroll: true },
                                            )
                                        }
                                    >
                                        {t('Make the first choice')}
                                    </DropdownMenuItem>
                                )}
                                <DropdownMenuItem
                                    variant="destructive"
                                    onClick={() =>
                                        router.delete(`/operator/models/${model.id}`, { preserveScroll: true })
                                    }
                                >
                                    {t('Remove')}
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </li>
                ))}
            </ul>
        </section>
    );
}

function Limits({ platform }: { platform: Platform }) {
    const [editing, setEditing] = useState<'new_workspace_limit_nano' | 'day_limit_nano'>();

    function change(patch: Partial<Platform>) {
        router.put('/operator/platform', { ...platform, ...patch }, { preserveScroll: true });
    }

    return (
        <section>
            <SectionHead title={t('Sign-up and protection')} />
            <ul className="divide-y">
                <li className="flex items-center justify-between gap-4 py-3">
                    <label htmlFor="signup">{t('Anyone can create an account')}</label>
                    <Switch
                        id="signup"
                        checked={platform.signup_open}
                        onCheckedChange={(signup_open) => change({ signup_open })}
                    />
                </li>
                <li className="flex items-center justify-between gap-4 py-2">
                    <span>{t('Monthly limit of a new account')}</span>
                    <Button variant="outline" size="sm" onClick={() => setEditing('new_workspace_limit_nano')}>
                        {money(platform.new_workspace_limit_nano)}
                    </Button>
                </li>
                <li className="flex items-center justify-between gap-4 py-2">
                    <span>{t('The whole service, per day')}</span>
                    <Button variant="outline" size="sm" onClick={() => setEditing('day_limit_nano')}>
                        {money(platform.day_limit_nano)}
                    </Button>
                </li>
            </ul>
            {editing && (
                <LimitDialog
                    title={
                        editing === 'day_limit_nano'
                            ? t('The whole service, per day')
                            : t('Monthly limit of a new account')
                    }
                    limitNano={platform[editing]}
                    onSave={(nano) => change({ [editing]: nano ?? 0 })}
                    onClose={() => setEditing(undefined)}
                />
            )}
        </section>
    );
}

function Accounts({ accounts, q }: { accounts: Account[]; q: string }) {
    const { flash } = usePage();
    const [limiting, setLimiting] = useState<Account>();

    function change(account: Account, patch: Partial<Pick<Account, 'blocked' | 'month_limit_nano'>>) {
        const { blocked, month_limit_nano } = { ...account, ...patch };
        router.put(
            `/operator/accounts/${account.user_id}`,
            { blocked, month_limit_nano },
            {
                preserveScroll: true,
                preserveState: true,
                onError: (errors) => toast.error(Object.values(errors)[0]),
            },
        );
    }

    return (
        <section>
            <SectionHead title={t('Accounts')} />
            {flash.reset_link && (
                <div className="mb-4">
                    <CopyLink link={flash.reset_link}>
                        {t('Password link. Pass it only to the owner of the account.')}
                    </CopyLink>
                </div>
            )}
            <Input
                type="search"
                defaultValue={q}
                aria-label={t('Find by email')}
                placeholder={t('Find by email')}
                onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                        router.get(
                            '/operator',
                            { q: event.currentTarget.value },
                            { preserveScroll: true, preserveState: true },
                        );
                    }
                }}
            />
            <ul className="mt-2 divide-y">
                {accounts.map((account) => (
                    <li key={account.user_id} className="flex items-center gap-3 py-3">
                        <div className="min-w-0 flex-1">
                            <p className="flex items-center gap-2 font-medium">
                                <span className="truncate">{account.name}</span>
                                {account.blocked && <Badge variant="destructive">{t('Blocked')}</Badge>}
                            </p>
                            <p className="truncate text-[13px] text-muted-foreground">
                                {account.email} · {tn(account.people, ':count person', ':count people')}
                            </p>
                        </div>
                        <p className="text-end tabular-nums">
                            {account.month_limit_nano === null
                                ? money(account.month_cost_nano)
                                : t(':spent of :limit', {
                                      spent: money(account.month_cost_nano),
                                      limit: money(account.month_limit_nano),
                                  })}
                        </p>
                        <DropdownMenu>
                            <DropdownMenuTrigger
                                render={
                                    <IconButton label={t('Actions: :name', { name: account.name })}>
                                        <EllipsisIcon />
                                    </IconButton>
                                }
                            />
                            <DropdownMenuContent align="end" className="w-56">
                                <DropdownMenuItem onClick={() => setLimiting(account)}>
                                    {t('Limit for a month')}
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                    onClick={() =>
                                        router.post(
                                            `/operator/accounts/${account.user_id}/reset-link`,
                                            {},
                                            { preserveScroll: true },
                                        )
                                    }
                                >
                                    {t('Password link')}
                                </DropdownMenuItem>
                                {!account.is_operator && (
                                    <>
                                        <DropdownMenuSeparator />
                                        <DropdownMenuItem
                                            variant={account.blocked ? 'default' : 'destructive'}
                                            onClick={() => change(account, { blocked: !account.blocked })}
                                        >
                                            {account.blocked ? t('Unblock') : t('Block')}
                                        </DropdownMenuItem>
                                    </>
                                )}
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </li>
                ))}
            </ul>
            {limiting && (
                <LimitDialog
                    title={t('Limit for :name', { name: limiting.workspace_name })}
                    limitNano={limiting.month_limit_nano}
                    onSave={(month_limit_nano) => change(limiting, { month_limit_nano })}
                    onClose={() => setLimiting(undefined)}
                />
            )}
        </section>
    );
}
