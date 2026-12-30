import { Head, router } from '@inertiajs/react';
import { PlusIcon, RefreshCwIcon } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import { Sectioned } from '@/components/section-nav';
import { useMySections } from '@/components/sections';
import { ServiceGroup, ServiceGroups, ServiceSearch } from '@/components/service-groups';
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

export default function Connections({ items, open, problem, catalog, may_share }: Props) {
    const [adding, setAdding] = useState(false);
    const [shown, setShown] = useState(open !== null);
    const [words, setWords] = useState('');
    const wide = useWide();
    const wanted = words.trim().toLowerCase();
    const found = items.filter((item) => item.name.toLowerCase().includes(wanted));
    const known = new Set(items.map((item) => new URL(item.url).href));

    return (
        <>
            <Head title={t('Connections')} />
            <Sectioned title={t('Settings')} sections={useMySections()}>
                <div className="max-w-3xl">
                    {problem && (
                        <Alert variant="destructive" className="mb-4">
                            <AlertDescription>
                                {t('The service did not let you in. Press “Sign in” and try again.')}
                            </AlertDescription>
                        </Alert>
                    )}
                    <div className="mb-6 flex items-center justify-between gap-3">
                        <ServiceSearch words={words} onChange={setWords} />
                        <Button variant="outline" onClick={() => setAdding(true)}>
                            <PlusIcon />
                            {t('Your own')}
                        </Button>
                    </div>
                    {[
                        { title: t('Sign-in is needed'), rows: found.filter(({ status }) => status === 'login') },
                        { title: t('Connected'), rows: found.filter(({ status }) => status !== 'login') },
                    ].map(
                        ({ title, rows }) =>
                            rows.length > 0 && (
                                <ServiceGroup key={title} name={title}>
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
                                </ServiceGroup>
                            ),
                    )}
                    <Catalog offers={catalog.filter((offer) => !known.has(new URL(offer.url).href))} words={words} />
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
        </>
    );
}

const ROW = '-mx-2 flex min-w-0 flex-1 items-center gap-3 rounded-xl p-2 text-start hover:bg-muted';

function Row({ item, onOpen }: { item: Connection; onOpen: () => void }) {
    return (
        <li className="flex items-center gap-3">
            <button type="button" className={ROW} onClick={onOpen}>
                <ServiceLogo icon={item.icon} logo={item.logo} />
                <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{item.name}</span>
                    {!item.mine && (
                        <span className="block truncate text-[13px] text-muted-foreground">
                            {t('Connected by :name for everyone', { name: item.owner })}
                        </span>
                    )}
                </span>
            </button>
            {item.status === 'login' && item.mine && item.auth !== 'key' && <SignIn uid={item.uid} />}
            {item.status === 'login' && item.mine && item.auth === 'key' && (
                <Pill tone="fail">{t('The key does not work')}</Pill>
            )}
            {item.status === 'down' && <Pill tone="fail">{t('Does not answer')}</Pill>}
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
        <ServiceGroups offers={offers} words={words}>
            {(offer) => (
                <li key={offer.url} className="flex">
                    <button
                        type="button"
                        className={ROW}
                        aria-label={t('Add :name', { name: offer.name })}
                        disabled={busy !== undefined}
                        onClick={() => add(offer)}
                    >
                        <ServiceLogo icon={offer.icon} logo={offer.logo} />
                        <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium">{offer.name}</span>
                            <span className="block truncate text-[13px] text-muted-foreground">{t(offer.about)}</span>
                        </span>
                        {busy === offer.url ? <Spinner /> : <PlusIcon className="size-4 text-muted-foreground" />}
                    </button>
                </li>
            )}
        </ServiceGroups>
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
            {connection.mine && connection.auth === 'key' && (
                <Key uid={connection.uid} broken={connection.status === 'login'} />
            )}
            {connection.status === 'login' && connection.mine && connection.auth !== 'key' && (
                <SignIn uid={connection.uid} />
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
