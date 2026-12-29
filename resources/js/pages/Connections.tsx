import { Head, router } from '@inertiajs/react';
import { CheckIcon, RefreshCwIcon, SearchIcon, ServerIcon, UsersIcon } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import { Sectioned } from '@/components/section-nav';
import { useMySections } from '@/components/sections';
import { ServiceLogo } from '@/components/service-logo';
import { Confirm } from '@/components/confirm';
import { IconButton } from '@/components/icon-button';
import { Pill } from '@/components/pill';
import { Segments } from '@/components/segments';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { reason, send } from '@/lib/http';
import { shortDate, t } from '@/lib/i18n';
import { useWide } from '@/lib/use-wide';
import type { Connection } from '@/types';
import { cn } from 'cn';

type Permission = 'auto' | 'ask' | 'never';

interface Action {
    name: string;
    title: string;
    about: string;
    reads_only: boolean;
    destroys: boolean;
    screen: string | null;
    permission: Permission;
}

interface Opened {
    connection: Connection;
    host: string;
    actions: Action[];
    calls: { tool: string; words: string; status: 'done' | 'failed' | 'refused'; created_at: number }[];
}

interface Offer {
    name: string;
    url: string;
    icon: string;
    logo?: string;
    about: string;
    group: string;
}

interface Props {
    items: Connection[];
    open: Opened | null;
    problem: string | null;
    catalog: Offer[];
    may_share: boolean;
}

interface NewConnection {
    name: string;
    url: string;
    icon?: string;
    key?: string;
    header?: string;
}

async function connect(form: NewConnection) {
    const { uid, login } = await send<{ uid: string; login?: string }>('POST', '/connections', form);
    if (login) {
        location.assign(login);
    } else {
        router.visit(`/connections?open=${uid}`);
    }
}

async function attempt(work: Promise<unknown>) {
    try {
        await work;
        router.reload();
    } catch (error) {
        toast.error(reason(error));
    }
}

function about(connection: Connection) {
    const host = new URL(connection.url).host;
    if (connection.status === 'login') {
        return host;
    }
    if (connection.status === 'down') {
        return t(':host does not answer', { host });
    }

    return connection.mine ? host : t('Connected by :name for everyone', { name: connection.owner });
}

export default function Connections({ items, open, problem, catalog, may_share }: Props) {
    const [adding, setAdding] = useState(false);
    const [shown, setShown] = useState(open !== null);
    const wide = useWide();

    return (
        <>
            <Head title={t('Connections')} />
            <Sectioned
                title={t('Settings')}
                sections={useMySections()}
                actions={
                    <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
                        <ServerIcon />
                        {t('Add by address')}
                    </Button>
                }
            >
                {problem && (
                    <Alert variant="destructive" className="mb-4 max-w-3xl">
                        <AlertDescription>
                            {t('The service did not let you in. Press “Sign in” and try again.')}
                        </AlertDescription>
                    </Alert>
                )}
                {[
                    { title: t('Sign-in is needed'), rows: items.filter(({ status }) => status === 'login') },
                    { title: t('Connected'), rows: items.filter(({ status }) => status !== 'login') },
                ].map(
                    ({ title, rows }) =>
                        rows.length > 0 && (
                            <section key={title} className="mb-9 max-w-3xl">
                                <h2 className="mb-1 text-base font-semibold tracking-tight">{title}</h2>
                                <ul className="divide-y">
                                    {rows.map((item) => (
                                        <Row
                                            key={item.uid}
                                            item={item}
                                            onOpen={() => {
                                                setShown(true);
                                                router.visit(`/connections?open=${item.uid}`, {
                                                    only: ['open'],
                                                    preserveState: true,
                                                    preserveScroll: true,
                                                });
                                            }}
                                        />
                                    ))}
                                </ul>
                            </section>
                        ),
                )}
                <Catalog offers={catalog} connected={items} first={items.length === 0} />
            </Sectioned>
            <Sheet open={shown && open !== null} onOpenChange={setShown}>
                <SheetContent
                    side={wide ? 'right' : 'bottom'}
                    className={cn(
                        'overflow-y-auto bg-canvas p-0',
                        wide ? 'w-120! max-w-none!' : 'h-[88dvh]! rounded-t-2xl',
                    )}
                >
                    <SheetTitle className="sr-only">{t('Details')}</SheetTitle>
                    {open && <Details key={open.connection.uid} opened={open} mayShare={may_share} />}
                </SheetContent>
            </Sheet>
            {adding && <AddByAddress onClose={() => setAdding(false)} />}
        </>
    );
}

function Row({ item, onOpen }: { item: Connection; onOpen: () => void }) {
    return (
        <li className="flex items-center gap-3 py-3">
            <button
                type="button"
                className="-ms-2 flex min-w-0 flex-1 items-center gap-3 rounded-xl p-2 text-start hover:bg-muted"
                onClick={onOpen}
            >
                <ServiceLogo icon={item.icon} logo={item.logo} />
                <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{item.name}</span>
                    <span className="block truncate text-[13px] text-muted-foreground">{about(item)}</span>
                </span>
            </button>
            {item.status === 'login' && item.mine ? (
                <SignIn uid={item.uid} />
            ) : item.status === 'down' ? (
                <Pill tone="fail">{t('Does not answer')}</Pill>
            ) : item.shared ? (
                <Pill>
                    <UsersIcon />
                    {t('For everyone')}
                </Pill>
            ) : (
                <Pill>
                    <CheckIcon className="text-brand" />
                    {t('Works')}
                </Pill>
            )}
        </li>
    );
}

function SignIn({ uid }: { uid: string }) {
    const [busy, setBusy] = useState(false);

    async function go() {
        setBusy(true);
        try {
            location.assign((await send<{ login: string }>('POST', `/connections/${uid}/login`)).login);
        } catch (error) {
            setBusy(false);
            toast.error(reason(error));
        }
    }

    return (
        <Button disabled={busy} onClick={go}>
            {busy && <Spinner />}
            {t('Sign in')}
        </Button>
    );
}

function groups(): Record<string, string> {
    return { work: t('Work'), files: t('Files and design'), sales: t('Sales and customers'), more: t('More') };
}

function Catalog({ offers, connected, first }: { offers: Offer[]; connected: Connection[]; first: boolean }) {
    const [words, setWords] = useState('');
    const [busy, setBusy] = useState<string>();
    const wanted = words.trim().toLowerCase();
    const known = new Set(connected.map((item) => new URL(item.url).host));
    const found = offers.filter(
        (offer) =>
            !known.has(new URL(offer.url).host) && `${offer.name} ${t(offer.about)}`.toLowerCase().includes(wanted),
    );

    async function add(offer: Offer) {
        setBusy(offer.url);
        try {
            await connect(offer);
        } catch (error) {
            toast.error(reason(error));
        }
        setBusy(undefined);
    }

    return (
        <section className="max-w-3xl">
            {first && (
                <p className="mb-6 text-[15px] text-muted-foreground">
                    {t(
                        'Connect the services you work with, and the models will find, read and do things there for you. You decide what they may do by themselves.',
                    )}
                </p>
            )}
            <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-semibold tracking-tight">{t('Can be added')}</h2>
                <InputGroup className="w-60">
                    <InputGroupAddon>
                        <SearchIcon />
                    </InputGroupAddon>
                    <InputGroupInput
                        type="search"
                        aria-label={t('Find a service')}
                        placeholder={t('Find a service')}
                        value={words}
                        onChange={(event) => setWords(event.target.value)}
                    />
                </InputGroup>
            </header>
            {Object.entries(groups()).map(([group, name]) => {
                const inside = found.filter((offer) => offer.group === group);

                return (
                    inside.length > 0 && (
                        <div key={group} className="mb-6">
                            <h3 className="mb-1 text-[13px] text-muted-foreground">{name}</h3>
                            <ul className="grid gap-x-8 sm:grid-cols-2">
                                {inside.map((offer) => {
                                    return (
                                        <li key={offer.url} className="flex items-center gap-3 py-2">
                                            <ServiceLogo icon={offer.icon} logo={offer.logo} />
                                            <span className="min-w-0 flex-1">
                                                <span className="block truncate font-medium">{offer.name}</span>
                                                <span className="block truncate text-[13px] text-muted-foreground">
                                                    {t(offer.about)}
                                                </span>
                                            </span>
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                aria-label={t('Add :name', { name: offer.name })}
                                                disabled={busy !== undefined}
                                                onClick={() => add(offer)}
                                            >
                                                {busy === offer.url && <Spinner />}
                                                {t('Add')}
                                            </Button>
                                        </li>
                                    );
                                })}
                            </ul>
                        </div>
                    )
                );
            })}
            {found.length === 0 && (
                <p className="text-muted-foreground">
                    {t('No such service here. If it has an address for connections, add it by address.')}
                </p>
            )}
        </section>
    );
}

function Details({ opened, mayShare }: { opened: Opened; mayShare: boolean }) {
    const { connection, host, actions, calls } = opened;
    const [leaving, setLeaving] = useState(false);
    const [all, setAll] = useState(false);
    const base = `/connections/${connection.uid}`;
    const visible = all ? actions : actions.slice(0, 12);
    const patch = (body: Partial<Connection>) => attempt(send('PATCH', base, body));

    return (
        <div className="flex min-h-full flex-col gap-7 p-6">
            <header className="flex items-start gap-3 pe-7">
                <ServiceLogo icon={connection.icon} logo={connection.logo} />
                <div className="min-w-0 flex-1">
                    <h2 className="truncate text-base font-semibold tracking-tight">{connection.name}</h2>
                    <p className="truncate text-[13px] text-muted-foreground">
                        {host}
                        {connection.checked_at && `, ${t('checked :when', { when: shortDate(connection.checked_at) })}`}
                    </p>
                    {connection.problem && (
                        <p className="mt-1 text-[13px] wrap-anywhere text-destructive">{connection.problem}</p>
                    )}
                </div>
                {connection.mine && (
                    <IconButton
                        label={t('Check now')}
                        className="-mt-3"
                        onClick={() => attempt(send('POST', `${base}/check`))}
                    >
                        <RefreshCwIcon />
                    </IconButton>
                )}
            </header>
            {connection.status === 'login' && connection.mine && <SignIn uid={connection.uid} />}
            {actions.length > 0 && (
                <section>
                    <h3 className="mb-1 font-medium">{t('What it may do')}</h3>
                    <ul className="divide-y">
                        {visible.map((action) => (
                            <li key={action.name} className="flex items-center justify-between gap-3 py-2">
                                <span className="min-w-0 flex-1 text-[14px]" title={action.about}>
                                    <span className="line-clamp-2 wrap-anywhere first-letter:uppercase">
                                        {action.title}
                                    </span>
                                </span>
                                {connection.mine ? (
                                    <Segments
                                        label={action.title}
                                        value={action.permission}
                                        options={{ auto: t('By itself'), ask: t('Ask'), never: t('Never') }}
                                        onChange={(permission: Permission) =>
                                            attempt(send('PUT', `${base}/actions`, { action: action.name, permission }))
                                        }
                                    />
                                ) : (
                                    <span className="text-[13px] text-muted-foreground">
                                        {{ auto: t('By itself'), ask: t('Ask'), never: t('Never') }[action.permission]}
                                    </span>
                                )}
                            </li>
                        ))}
                    </ul>
                    {actions.length > visible.length && (
                        <Button variant="ghost" size="sm" className="mt-1 -ms-2.5" onClick={() => setAll(true)}>
                            {t('Show all :count', { count: actions.length })}
                        </Button>
                    )}
                    <p className="mt-2 text-[13px] text-muted-foreground">
                        {t('What the service marks as deleting always asks, even when “By itself” is chosen.')}
                    </p>
                </section>
            )}
            {connection.mine && (
                <section className="flex flex-col gap-2.5">
                    <h3 className="font-medium">{t('Where it works')}</h3>
                    <Toggle
                        name={t('In my chats')}
                        on={connection.in_chats}
                        onChange={(in_chats) => patch({ in_chats })}
                    />
                    <Toggle
                        name={t('In shared chats, only when I ask')}
                        on={connection.in_rooms}
                        onChange={(in_rooms) => patch({ in_rooms })}
                    />
                    <Toggle
                        name={t('In tasks')}
                        on={connection.in_loops}
                        onChange={(in_loops) => patch({ in_loops })}
                    />
                    {mayShare && (
                        <Toggle
                            name={t('For everyone in the workspace, under my account')}
                            on={connection.shared}
                            onChange={(shared) => patch({ shared })}
                        />
                    )}
                </section>
            )}
            {calls.length > 0 && (
                <section>
                    <h3 className="mb-1 font-medium">{t('Last actions')}</h3>
                    <ul className="flex flex-col gap-1.5 text-[14px]">
                        {calls.map((call) => (
                            <li key={call.created_at} className="flex items-baseline gap-3">
                                <span className="min-w-0 flex-1 truncate">
                                    <span className="inline-block first-letter:uppercase">{call.tool}</span>
                                    {call.words && <span className="text-muted-foreground"> {call.words}</span>}
                                </span>
                                {call.status !== 'done' && (
                                    <span
                                        className={
                                            call.status === 'failed' ? 'text-destructive' : 'text-muted-foreground'
                                        }
                                    >
                                        {call.status === 'failed' ? t('did not work') : t('you said no')}
                                    </span>
                                )}
                                <time className="text-[13px] whitespace-nowrap text-muted-foreground tabular-nums">
                                    {shortDate(call.created_at)}
                                </time>
                            </li>
                        ))}
                    </ul>
                </section>
            )}
            {connection.mine && (
                <Button
                    variant="outline"
                    className="mt-auto self-start text-destructive hover:text-destructive"
                    onClick={() => setLeaving(true)}
                >
                    {t('Disconnect and forget the access')}
                </Button>
            )}
            <Confirm
                open={leaving}
                title={t('Disconnect :name?', { name: connection.name })}
                action={t('Disconnect')}
                onConfirm={() =>
                    send('DELETE', base).then(
                        () => router.visit('/connections'),
                        (error: unknown) => toast.error(reason(error)),
                    )
                }
                onClose={() => setLeaving(false)}
            >
                {t('The saved access is erased at once. Old answers stay in the chats.')}
            </Confirm>
        </div>
    );
}

function Toggle({ name, on, onChange }: { name: string; on: boolean; onChange: (on: boolean) => void }) {
    return (
        <label className="flex min-h-7 items-center justify-between gap-4 text-[14px]">
            {name}
            <Switch checked={on} onCheckedChange={onChange} />
        </label>
    );
}

function AddByAddress({ onClose }: { onClose: () => void }) {
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState('');
    const [withKey, setWithKey] = useState(false);

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const form = Object.fromEntries(new FormData(event.currentTarget)) as unknown as NewConnection;
        setBusy(true);
        setProblem('');
        try {
            await connect(form);
        } catch (error) {
            setProblem(reason(error));
        }
        setBusy(false);
    }

    return (
        <Dialog open onOpenChange={(open) => !open && onClose()}>
            <DialogContent>
                <form className="flex flex-col gap-5" onSubmit={submit}>
                    <DialogHeader>
                        <DialogTitle>{t('Add a service by address')}</DialogTitle>
                        <DialogDescription>
                            {t('Many services have such an address in their help, under the letters MCP.')}
                        </DialogDescription>
                    </DialogHeader>
                    <FieldGroup>
                        <Field data-invalid={problem !== '' || undefined}>
                            <FieldLabel htmlFor="connection-url">{t('Address')}</FieldLabel>
                            <Input
                                id="connection-url"
                                name="url"
                                type="url"
                                required
                                autoFocus
                                maxLength={1000}
                                placeholder="https://"
                                aria-invalid={problem !== '' || undefined}
                                aria-describedby="connection-problem"
                            />
                            <FieldDescription
                                id="connection-problem"
                                role={problem ? 'alert' : undefined}
                                className={problem ? 'text-destructive' : undefined}
                            >
                                {problem || t('If the service wants you to sign in, its page will open.')}
                            </FieldDescription>
                        </Field>
                        <Field>
                            <FieldLabel htmlFor="connection-name">{t('Name')}</FieldLabel>
                            <Input
                                id="connection-name"
                                name="name"
                                maxLength={60}
                                placeholder={t('As the service calls itself')}
                            />
                        </Field>
                        {withKey ? (
                            <>
                                <Field>
                                    <FieldLabel htmlFor="connection-key">{t('Key')}</FieldLabel>
                                    <Input
                                        id="connection-key"
                                        name="key"
                                        type="password"
                                        autoComplete="off"
                                        maxLength={4000}
                                    />
                                    <FieldDescription>
                                        {t('It is stored encrypted and never shown again, not even to you.')}
                                    </FieldDescription>
                                </Field>
                                <Field>
                                    <FieldLabel htmlFor="connection-header">{t('Name of the header')}</FieldLabel>
                                    <Input
                                        id="connection-header"
                                        name="header"
                                        maxLength={100}
                                        placeholder="Authorization: Bearer"
                                    />
                                </Field>
                            </>
                        ) : (
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="-ms-2.5 self-start"
                                onClick={() => setWithKey(true)}
                            >
                                {t('I have a key')}
                            </Button>
                        )}
                    </FieldGroup>
                    <DialogFooter>
                        <Button type="submit" disabled={busy}>
                            {busy && <Spinner />}
                            {t('Connect')}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
