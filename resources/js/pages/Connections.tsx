import { Head, router } from '@inertiajs/react';
import { PencilIcon, PlusIcon, RefreshCwIcon, UsersIcon } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import { Sectioned } from '@/components/section-nav';
import { useMySections } from '@/components/sections';
import { ServiceGroups, ServiceSearch } from '@/components/service-groups';
import { ServiceLogo } from '@/components/service-logo';
import { Confirm } from '@/components/confirm';
import { IconButton } from '@/components/icon-button';
import { Pill } from '@/components/pill';
import { Segments } from '@/components/segments';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldError, FieldGroup, FieldLabel, FieldTitle } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { reason, send } from '@/lib/http';
import { shortDate, t } from '@/lib/i18n';
import { useWide } from '@/lib/use-wide';
import type { Connection, Offer } from '@/types';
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
    auth?: string;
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

interface Service {
    key: string;
    /** Missing when the service is not in our list or is not offered any more. */
    offer?: Offer;
    accounts: Connection[];
}

function addressOf({ url }: { url: string }) {
    return new URL(url).href;
}

function servicesOf(items: Connection[], catalog: Offer[]): Service[] {
    const keyOf = (item: Connection) => `${item.listed ? 'ours' : 'own'} ${addressOf(item)}`;

    return [...new Set(items.map(keyOf))].map((key) => ({
        key,
        offer: catalog.find((offer) => key === `ours ${addressOf(offer)}`),
        accounts: items.filter((item) => keyOf(item) === key),
    }));
}

function freeName(name: string, items: Connection[]) {
    const taken = new Set(items.map((item) => item.name.toLowerCase()));
    let number = 2;
    while (taken.has(`${name} ${number}`.toLowerCase())) {
        number += 1;
    }

    return `${name} ${number}`;
}

export default function Connections({ items, open, problem, catalog, may_share }: Props) {
    const [words, setWords] = useState('');
    const [adding, setAdding] = useState(false);
    const [more, setMore] = useState<Offer>();
    const [shown, setShown] = useState(open !== null);
    const wide = useWide();
    const wanted = words.trim().toLowerCase();
    const services = servicesOf(items, catalog);
    const known = new Set(items.filter(({ listed }) => listed).map(addressOf));

    function show(uid: string) {
        setShown(true);
        router.visit(`/connections?open=${uid}`, { only: ['open'], preserveState: true, preserveScroll: true });
    }

    return (
        <>
            <Head title={t('Connections')} />
            <Sectioned title={t('Settings')} sections={useMySections()}>
                <div className="max-w-3xl pt-1">
                    {problem && (
                        <Alert variant="destructive" className="mb-4">
                            <AlertDescription>
                                {t('The service did not let you in. Press “Sign in” and try again.')}
                            </AlertDescription>
                        </Alert>
                    )}
                    <ServiceSearch className="mb-4 sm:w-full" words={words} onChange={setWords} />
                    <ul className="mb-6 divide-y empty:hidden">
                        {services
                            .filter(({ offer, accounts }) =>
                                [offer?.name, ...accounts.map((item) => item.name)]
                                    .join(' ')
                                    .toLowerCase()
                                    .includes(wanted),
                            )
                            .map((service) => (
                                <Connected key={service.key} service={service} onOpen={show} onMore={setMore} />
                            ))}
                    </ul>
                    <Catalog offers={catalog.filter((offer) => !known.has(addressOf(offer)))} words={words} />
                    <ul className="grid gap-x-8 sm:grid-cols-2">
                        <Addable
                            name={t('Your own service')}
                            icon=""
                            about={t('By address')}
                            onAdd={() => setAdding(true)}
                        />
                    </ul>
                </div>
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
            {adding && <AddOwn onClose={() => setAdding(false)} />}
            {more && (
                <NameDialog
                    title={t('Another :name', { name: more.name })}
                    name={freeName(more.name, items)}
                    action={t('Sign in to :name', { name: more.name })}
                    onSubmit={(name) => connect({ name, url: more.url, icon: more.icon, auth: 'oauth' })}
                    onClose={() => setMore(undefined)}
                />
            )}
        </>
    );
}

interface ConnectedProps {
    service: Service;
    onOpen: (uid: string) => void;
    onMore: (offer: Offer) => void;
}

function Connected({ service, onOpen, onMore }: ConnectedProps) {
    const { offer, accounts } = service;
    const [first] = accounts;
    const nested = accounts.length > 1;
    const face = (
        <>
            <ServiceLogo icon={first.icon} logo={first.logo} />
            <span className="min-w-0 truncate font-medium">
                {nested ? (offer?.name ?? new URL(first.url).host) : first.name}
            </span>
            {!nested && <Owner item={first} />}
        </>
    );

    return (
        <li className="py-2">
            <div className="flex items-center gap-2">
                {nested ? (
                    <h2 className="flex min-w-0 flex-1 items-center gap-3">{face}</h2>
                ) : (
                    <button
                        type="button"
                        className={cn(ACCOUNT, 'gap-3 rounded-xl pointer-coarse:min-h-11')}
                        onClick={() => onOpen(first.uid)}
                    >
                        {face}
                    </button>
                )}
                {!nested && <State item={first} />}
                {offer &&
                    accounts.some(({ auth, status, mine }) => auth === 'oauth' && !(mine && status === 'login')) && (
                        <Button
                            variant="ghost"
                            size="sm"
                            className="text-muted-foreground"
                            onClick={() => onMore(offer)}
                        >
                            <PlusIcon />
                            <span className="max-md:sr-only">{t('Add another')}</span>
                            <span className="sr-only">{offer.name}</span>
                        </Button>
                    )}
            </div>
            {nested && (
                <ul className="ms-[15px] mt-1.5 border-s-2 ps-[27px]">
                    {accounts.map((item) => (
                        <li key={item.uid} className="flex min-h-10 items-center gap-2 pointer-coarse:min-h-12">
                            <button
                                type="button"
                                className={cn(ACCOUNT, 'h-9 gap-3 rounded-lg px-2 -ms-2 pointer-coarse:h-11')}
                                onClick={() => onOpen(item.uid)}
                            >
                                <span className="truncate">{item.name}</span>
                                <Owner item={item} />
                            </button>
                            <State item={item} />
                        </li>
                    ))}
                </ul>
            )}
        </li>
    );
}

const ACCOUNT = 'flex min-w-0 flex-1 items-center text-start hover:bg-muted';

function Owner({ item }: { item: Connection }) {
    return !item.mine && <span className="truncate text-[13px] text-muted-foreground">{item.owner}</span>;
}

function State({ item }: { item: Connection }) {
    if (item.status === 'login' && item.mine) {
        return item.auth === 'key' ? <Pill tone="fail">{t('The key does not work')}</Pill> : <SignIn uid={item.uid} />;
    }
    if (item.status !== 'ok') {
        return <Pill tone="fail">{item.status === 'login' ? t('Sign-in is needed') : t('Does not answer')}</Pill>;
    }

    return (
        item.shared &&
        item.mine && (
            <Pill>
                <UsersIcon />
                {t('For everyone')}
            </Pill>
        )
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
        <Button size="sm" disabled={busy} onClick={go}>
            {busy && <Spinner />}
            {t('Sign in')}
        </Button>
    );
}

function Catalog({ offers, words }: { offers: Offer[]; words: string }) {
    const [busy, setBusy] = useState<string>();

    async function add({ name, url, icon }: Offer) {
        setBusy(url);
        try {
            await connect({ name, url, icon });
        } catch (error) {
            toast.error(reason(error));
        }
        setBusy(undefined);
    }

    return (
        <ServiceGroups offers={offers} words={words} quiet>
            {(offer) => (
                <Addable
                    key={offer.url}
                    {...offer}
                    about={t(offer.about)}
                    busy={busy === offer.url}
                    disabled={busy !== undefined}
                    onAdd={() => add(offer)}
                />
            )}
        </ServiceGroups>
    );
}

interface AddableProps {
    name: string;
    icon: string;
    logo?: string;
    about: string;
    busy?: boolean;
    disabled?: boolean;
    onAdd: () => void;
}

function Addable({ name, icon, logo, about, busy, disabled, onAdd }: AddableProps) {
    return (
        <li className="flex items-center gap-3 py-2">
            <ServiceLogo icon={icon} logo={logo} />
            <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{name}</span>
                <span className="block truncate text-[13px] text-muted-foreground">{about}</span>
            </span>
            <Button
                variant="outline"
                size="sm"
                aria-label={t('Add :name', { name })}
                disabled={disabled}
                onClick={onAdd}
            >
                {busy && <Spinner />}
                {t('Add')}
            </Button>
        </li>
    );
}

interface NameDialogProps {
    title: string;
    name: string;
    action: string;
    onSubmit: (name: string) => Promise<unknown>;
    onClose: () => void;
}

function NameDialog({ title, name: first, action, onSubmit, onClose }: NameDialogProps) {
    const [name, setName] = useState(first);
    const [busy, setBusy] = useState(false);

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setBusy(true);
        try {
            await onSubmit(name);
        } catch (error) {
            setBusy(false);
            toast.error(reason(error));
        }
    }

    return (
        <Dialog open onOpenChange={(open) => !open && onClose()}>
            <DialogContent>
                <form className="flex flex-col gap-5" onSubmit={submit}>
                    <DialogHeader>
                        <DialogTitle>{title}</DialogTitle>
                    </DialogHeader>
                    <Input
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        required
                        pattern=".*\S.*"
                        maxLength={60}
                        aria-label={t('Name')}
                        autoFocus
                        onFocus={(event) => event.target.select()}
                    />
                    <DialogFooter>
                        <Button type="submit" disabled={busy}>
                            {busy && <Spinner />}
                            {action}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

function Details({ opened, mayShare }: { opened: Opened; mayShare: boolean }) {
    const { connection, host, actions, calls } = opened;
    const [leaving, setLeaving] = useState(false);
    const [renaming, setRenaming] = useState(false);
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
                    {!connection.mine && (
                        <p className="truncate text-[13px] text-muted-foreground">
                            {t('Connected by :name for everyone', { name: connection.owner })}
                        </p>
                    )}
                    {connection.problem && (
                        <p className="mt-1 text-[13px] wrap-anywhere text-destructive">{connection.problem}</p>
                    )}
                </div>
                {connection.mine && (
                    <div className="-mt-3 flex">
                        <IconButton label={t('Rename')} onClick={() => setRenaming(true)}>
                            <PencilIcon />
                        </IconButton>
                        <IconButton label={t('Check now')} onClick={() => attempt(send('POST', `${base}/check`))}>
                            <RefreshCwIcon />
                        </IconButton>
                    </div>
                )}
            </header>
            {connection.mine && connection.auth === 'key' && (
                <Key uid={connection.uid} broken={connection.status === 'login'} />
            )}
            {connection.status === 'login' && connection.mine && connection.auth !== 'key' && (
                <div>
                    <SignIn uid={connection.uid} />
                </div>
            )}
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
            {renaming && (
                <NameDialog
                    title={t('Rename')}
                    name={connection.name}
                    action={t('Save')}
                    onSubmit={async (name) => {
                        await send('PATCH', base, { name });
                        setRenaming(false);
                        router.reload();
                    }}
                    onClose={() => setRenaming(false)}
                />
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
        <label className="flex min-h-7 items-center justify-between gap-4 text-[14px] pointer-coarse:min-h-11">
            {name}
            <Switch checked={on} onCheckedChange={onChange} />
        </label>
    );
}

function Key({ uid, broken }: { uid: string; broken: boolean }) {
    const [open, setOpen] = useState(broken);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState('');

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setBusy(true);
        setProblem('');
        try {
            await send('PUT', `/connections/${uid}/key`, { key: new FormData(event.currentTarget).get('key') });
            setOpen(false);
            router.reload();
        } catch (error) {
            setProblem(reason(error));
        }
        setBusy(false);
    }

    if (!open) {
        return (
            <div className="flex items-center justify-between gap-3">
                <h3 className="font-medium">{t('Key')}</h3>
                <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
                    {t('Replace')}
                </Button>
            </div>
        );
    }

    return (
        <form onSubmit={submit}>
            <Field data-invalid={problem !== '' || undefined}>
                <div className="flex gap-2">
                    <Input
                        name="key"
                        type="password"
                        autoComplete="off"
                        autoFocus
                        required
                        maxLength={4000}
                        aria-label={t('New key')}
                        placeholder={t('New key')}
                        aria-invalid={problem !== '' || undefined}
                        aria-describedby={problem ? 'key-problem' : undefined}
                    />
                    <Button type="submit" className="h-10" disabled={busy}>
                        {busy && <Spinner />}
                        {t('Save')}
                    </Button>
                </div>
                {problem && <FieldError id="key-problem">{problem}</FieldError>}
            </Field>
        </form>
    );
}

function AddOwn({ onClose }: { onClose: () => void }) {
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState('');
    const [auth, setAuth] = useState('oauth');

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const form = Object.fromEntries(new FormData(event.currentTarget)) as unknown as NewConnection;
        setBusy(true);
        setProblem('');
        try {
            await connect({ ...form, auth });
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
                        <DialogTitle>{t('Your own service')}</DialogTitle>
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
                                aria-describedby={problem ? 'connection-problem' : undefined}
                            />
                            {problem && <FieldError id="connection-problem">{problem}</FieldError>}
                        </Field>
                        <Field>
                            <FieldLabel htmlFor="connection-name">{t('Name')}</FieldLabel>
                            <Input id="connection-name" name="name" maxLength={60} placeholder={t('Optional')} />
                        </Field>
                        <Field>
                            <FieldTitle id="connection-auth">{t('Sign-in')}</FieldTitle>
                            <Tabs value={auth} onValueChange={setAuth}>
                                <TabsList aria-labelledby="connection-auth">
                                    <TabsTrigger value="oauth">OAuth</TabsTrigger>
                                    <TabsTrigger value="header">{t('Header')}</TabsTrigger>
                                    <TabsTrigger value="none">{t('No sign-in')}</TabsTrigger>
                                </TabsList>
                                <TabsContent value="header" className="grid gap-3 sm:grid-cols-2">
                                    <Field>
                                        <FieldLabel htmlFor="connection-header">{t('Name')}</FieldLabel>
                                        <Input
                                            id="connection-header"
                                            name="header"
                                            required
                                            maxLength={100}
                                            pattern="[A-Za-z0-9\-]+"
                                            defaultValue="Authorization"
                                        />
                                    </Field>
                                    <Field>
                                        <FieldLabel htmlFor="connection-key">{t('Value')}</FieldLabel>
                                        <Input
                                            id="connection-key"
                                            name="key"
                                            type="password"
                                            autoComplete="off"
                                            required
                                            maxLength={4000}
                                            placeholder="Bearer …"
                                        />
                                    </Field>
                                </TabsContent>
                            </Tabs>
                        </Field>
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
