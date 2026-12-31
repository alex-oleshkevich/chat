import { router } from '@inertiajs/react';
import { CheckIcon, CopyIcon, EyeIcon, EyeOffIcon, UserPlusIcon, XIcon } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import { Choice } from '@/components/choice';
import { IconButton } from '@/components/icon-button';
import { Monogram } from '@/components/sidebar';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { reason, send } from '@/lib/http';
import { shortDate, t } from '@/lib/i18n';
import { cn } from 'cn';

type Part = 'writer' | 'reader';

interface Shared {
    people: { id: number; name: string; email: string; role: 'owner' | Part; colleague: boolean }[];
    invites: { id: number; email: string; role: Part; link: string }[];
    link: { token: string; live: boolean; with_files: boolean; expires_at: number } | null;
    colleagues: { id: number; name: string; email: string }[];
}

const DAYS = 30;

function parts(): Record<Part, string> {
    return { writer: t('Reads and writes'), reader: t('Only reads') };
}

async function copy(text: string) {
    await navigator.clipboard.writeText(text);
    toast(t('Link copied.'));
}

interface ShareDialogProps {
    uid: string;
    me: number;
    onClose: () => void;
}

export function ShareDialog({ uid, me, onClose }: ShareDialogProps) {
    const [shared, setShared] = useState<Shared>();
    const base = `/c/${uid}`;

    useEffect(() => {
        let ignore = false;
        send<Shared>('GET', `/c/${uid}/people`).then(
            (found) => !ignore && setShared(found),
            (error: unknown) => toast.error(reason(error)),
        );

        return () => {
            ignore = true;
        };
    }, [uid]);

    async function change(work: Promise<Shared>) {
        try {
            setShared(await work);
            router.reload({ only: ['sidebar', 'chat'] });
        } catch (error) {
            toast.error(reason(error));
        }
    }

    const owner = shared?.people.find((person) => person.role === 'owner')?.id === me;

    return (
        <Dialog open onOpenChange={(open) => !open && onClose()}>
            <DialogContent
                className={cn(
                    'max-h-[min(92dvh,var(--tall))] gap-0 overflow-y-auto p-0',
                    owner ? 'sm:max-w-[880px] md:grid-cols-[1fr_380px]' : 'sm:max-w-lg',
                )}
            >
                {shared === undefined ? (
                    <div className="grid h-72 place-items-center md:col-span-2">
                        <DialogTitle className="sr-only">{t('Share the chat')}</DialogTitle>
                        <Spinner />
                    </div>
                ) : (
                    <>
                        <div className="flex min-w-0 flex-col gap-6 p-6">
                            <DialogTitle className="text-base font-semibold tracking-tight">
                                {owner ? t('Share the chat') : t('Who is in this chat')}
                            </DialogTitle>
                            <div className="flex flex-col gap-2">
                                {owner && <InviteForm shared={shared} base={base} onDone={change} />}
                                <People shared={shared} base={base} me={me} owner={owner} onDone={change} />
                            </div>
                            {owner && <LinkModes shared={shared} base={base} onDone={change} />}
                        </div>
                        {owner && <GuestView shared={shared} base={base} onDone={change} onClose={onClose} />}
                    </>
                )}
            </DialogContent>
        </Dialog>
    );
}

interface PartProps {
    shared: Shared;
    base: string;
    onDone: (work: Promise<Shared>) => Promise<void>;
}

function InviteForm({ shared, base, onDone }: PartProps) {
    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const form = event.currentTarget;
        const typed = (new FormData(form).get('email') as string).trim();
        const colleague = shared.colleagues.find((person) => person.name.toLowerCase() === typed.toLowerCase());
        const email = colleague?.email ?? typed;
        await onDone(
            send<Shared>('POST', `${base}/people`, { email, role: 'writer' }).then((next) => {
                form.reset();

                return next;
            }),
        );
    }

    return (
        <form className="flex gap-2" onSubmit={submit}>
            <Input
                name="email"
                required
                list="colleagues"
                autoComplete="off"
                aria-label={t('Name or email')}
                placeholder={t('Name or email')}
            />
            <datalist id="colleagues">
                {shared.colleagues.map((person) => (
                    <option key={person.id} value={person.email}>
                        {person.name}
                    </option>
                ))}
            </datalist>
            <Button type="submit" className="h-10">
                <UserPlusIcon />
                {t('Invite')}
            </Button>
        </form>
    );
}

function People({ shared, base, me, owner, onDone }: PartProps & { me: number; owner: boolean }) {
    return (
        <ul className="divide-y">
            {shared.people.map((person) => (
                <li key={person.id} className="flex min-h-14 items-center gap-3 py-2">
                    <Monogram name={person.name} round />
                    <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{person.name}</span>
                        <span className="block truncate text-[13px] text-muted-foreground">
                            {person.id === me
                                ? t('this is you')
                                : person.colleague
                                  ? t('in the workspace')
                                  : t('guest')}
                        </span>
                    </span>
                    {person.role === 'owner' ? (
                        <span className="text-muted-foreground">{t('Owner')}</span>
                    ) : owner ? (
                        <>
                            <Choice
                                label={t('What :name may do', { name: person.name })}
                                className="w-44"
                                value={person.role}
                                options={parts()}
                                onChange={(role: Part) =>
                                    onDone(send<Shared>('PUT', `${base}/people/${person.id}`, { role }))
                                }
                            />
                            <IconButton
                                label={t('Remove :name', { name: person.name })}
                                onClick={() => onDone(send<Shared>('DELETE', `${base}/people/${person.id}`))}
                            >
                                <XIcon />
                            </IconButton>
                        </>
                    ) : person.id === me ? (
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() =>
                                send('DELETE', `${base}/people/${me}`).then(
                                    () => router.visit('/'),
                                    (error: unknown) => toast.error(reason(error)),
                                )
                            }
                        >
                            {t('Leave')}
                        </Button>
                    ) : (
                        <span className="text-[13px] text-muted-foreground">{parts()[person.role]}</span>
                    )}
                </li>
            ))}
            {shared.invites.map((invite) => (
                <li key={invite.id} className="flex min-h-14 items-center gap-2 py-2">
                    <span className="min-w-0 flex-1 ps-1">
                        <span className="block truncate font-medium">{invite.email}</span>
                        <span className="block text-[13px] text-muted-foreground">
                            {t('Send them this link, it works once')}
                        </span>
                    </span>
                    <Button variant="outline" size="sm" onClick={() => copy(invite.link)}>
                        <CopyIcon />
                        {t('Copy the link')}
                    </Button>
                    <IconButton
                        label={t('Cancel the invitation')}
                        onClick={() => onDone(send<Shared>('DELETE', `${base}/invites/${invite.id}`))}
                    >
                        <XIcon />
                    </IconButton>
                </li>
            ))}
        </ul>
    );
}

function modeOf(shared: Shared) {
    return shared.link === null ? 'closed' : shared.link.live ? 'live' : 'copy';
}

function setLink(base: string, mode: string, with_files: boolean) {
    return send<Shared>('PUT', `${base}/link`, { mode, with_files, days: DAYS });
}

function LinkModes({ shared, base, onDone }: PartProps) {
    const mode = modeOf(shared);
    const modes = {
        closed: [t('Closed'), t('Only the people above can open it')],
        copy: [t('Only a copy'), t('Shows the chat as it is now, without new messages')],
        live: [t('Always fresh'), t('New messages show up too, but nobody can write')],
    };

    return (
        <fieldset>
            <legend className="mb-2 font-medium">{t('By a link')}</legend>
            {Object.entries(modes).map(([key, [name, about]]) => (
                <label
                    key={key}
                    className={cn(
                        'flex cursor-pointer items-start gap-3 rounded-xl px-3.5 py-2.5',
                        mode === key && 'bg-accent',
                    )}
                >
                    <input
                        type="radio"
                        name="link"
                        className="mt-1 size-4 shrink-0 accent-brand"
                        checked={mode === key}
                        onChange={() => onDone(setLink(base, key, shared.link?.with_files ?? false))}
                    />
                    <span>
                        <span className="block font-medium">{name}</span>
                        <span className="block text-[13px] text-muted-foreground">{about}</span>
                    </span>
                </label>
            ))}
        </fieldset>
    );
}

function GuestView({ shared, base, onDone, onClose }: PartProps & { onClose: () => void }) {
    const { link } = shared;
    const address = link && `${location.origin}/t/${link.token}`;
    const mode = modeOf(shared);

    return (
        <div className="flex min-w-0 flex-col gap-4 bg-canvas p-6">
            <h3 className="text-base font-semibold tracking-tight">{t('What a guest will see')}</h3>
            {link === null || address === null ? (
                <p className="flex-1 text-muted-foreground">{t('Nothing: the chat is closed for guests.')}</p>
            ) : (
                <>
                    <ul className="flex flex-1 flex-col gap-3">
                        <Seen yes>
                            {mode === 'live'
                                ? t('The open version of the chat, with new messages')
                                : t('The messages up to now')}
                        </Seen>
                        <Seen yes>{t('Pictures and pages the models made')}</Seen>
                        <Seen yes={link.with_files}>
                            <label className="flex flex-1 items-center justify-between gap-3 pointer-coarse:-my-3 pointer-coarse:min-h-11">
                                {t('Files you attached')}
                                <Switch
                                    checked={link.with_files}
                                    onCheckedChange={(on) => onDone(setLink(base, mode, on))}
                                />
                            </label>
                        </Seen>
                        <Seen yes>{t('A guest can continue in a copy of their own, and it stays with them')}</Seen>
                        <Seen yes={false}>{t('Memory and screens of services are hidden')}</Seen>
                    </ul>
                    <div className="flex gap-2">
                        <Input
                            readOnly
                            value={address}
                            aria-label={t('Link')}
                            className="bg-card"
                            onFocus={(event) => event.target.select()}
                        />
                        <Button variant="outline" className="h-10" aria-label={t('Copy')} onClick={() => copy(address)}>
                            <CopyIcon />
                        </Button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <Button
                            variant="outline"
                            nativeButton={false}
                            render={<a href={address} target="_blank" rel="noreferrer" />}
                        >
                            <EyeIcon />
                            {t('Open as a guest')}
                        </Button>
                        <span className="text-[13px] text-muted-foreground">
                            {t('works until :date', { date: shortDate(link.expires_at) })}
                        </span>
                    </div>
                    <p className="text-[13px] text-muted-foreground">
                        {t('You can close the link at any moment, it stops working at once.')}
                    </p>
                </>
            )}
            <Button onClick={onClose}>{t('Done')}</Button>
        </div>
    );
}

function Seen({ yes, children }: { yes: boolean; children: React.ReactNode }) {
    const Icon = yes ? CheckIcon : EyeOffIcon;

    return (
        <li className="flex items-start gap-2.5">
            <Icon className={cn('mt-0.5 size-4 shrink-0', yes ? 'text-brand' : 'text-destructive')} />
            <div className="min-w-0 flex-1">{children}</div>
        </li>
    );
}
