import { CopyIcon, XIcon } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import { IconButton } from '@/components/icon-button';
import { Segments } from '@/components/segments';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { reason, send } from '@/lib/http';
import { t } from '@/lib/i18n';

interface Access {
    link: { token: string; for_all: boolean } | null;
    people: { id: number; email: string }[];
}

export function SkillShare({ uid, onClose }: { uid: string; onClose: () => void }) {
    const [access, setAccess] = useState<Access>();
    const [email, setEmail] = useState('');
    const [busy, setBusy] = useState(false);
    const base = `/skills/${uid}`;
    const link = access?.link;
    const address = link ? `${location.origin}/k/${link.token}` : '';

    useEffect(() => {
        const leaving = new AbortController();
        send<Access>('GET', `/skills/${uid}/link`, undefined, leaving.signal)
            .then(setAccess)
            .catch((error: unknown) => {
                if (!leaving.signal.aborted) {
                    toast.error(reason(error));
                }
            });

        return () => leaving.abort();
    }, [uid]);

    async function change(work: Promise<Access>) {
        setBusy(true);
        try {
            setAccess(await work);

            return true;
        } catch (error) {
            toast.error(reason(error));

            return false;
        } finally {
            setBusy(false);
        }
    }

    async function add(event: FormEvent) {
        event.preventDefault();
        if (await change(send<Access>('POST', `${base}/people`, { email: email.trim() }))) {
            setEmail('');
        }
    }

    async function copy() {
        await navigator.clipboard.writeText(address);
        toast.success(t('Copied'));
    }

    return (
        <Dialog open onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="grid-cols-[minmax(0,1fr)] gap-4 p-6 sm:max-w-[440px]">
                <DialogTitle className="text-base font-semibold tracking-tight">{t('Share the skill')}</DialogTitle>
                <fieldset disabled={busy || !access} className="contents">
                    <div className="flex">
                        <Segments
                            label={t('Who can open it')}
                            value={link ? (link.for_all ? 'all' : 'some') : undefined}
                            options={{ all: t('Everyone with the link'), some: t('By email') }}
                            onChange={(value) =>
                                change(send<Access>('PUT', `${base}/link`, { for_all: value === 'all' }))
                            }
                        />
                    </div>
                    {link && !link.for_all && (
                        <div>
                            <form className="flex gap-2" onSubmit={add}>
                                <Input
                                    type="email"
                                    required
                                    maxLength={254}
                                    placeholder={t('Email')}
                                    aria-label={t('Email')}
                                    value={email}
                                    onChange={(event) => setEmail(event.target.value)}
                                />
                                <Button type="submit" variant="outline" className="h-10">
                                    {t('Add')}
                                </Button>
                            </form>
                            {access.people.length > 0 && (
                                <ul className="max-h-60 divide-y overflow-y-auto pt-1">
                                    {access.people.map((person) => (
                                        <li key={person.id} className="flex items-center justify-between gap-2 py-1.5">
                                            <span className="truncate">{person.email}</span>
                                            <IconButton
                                                label={t('Remove :name', { name: person.email })}
                                                onClick={() =>
                                                    change(send<Access>('DELETE', `${base}/people/${person.id}`))
                                                }
                                            >
                                                <XIcon />
                                            </IconButton>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    )}
                    {link && (
                        <>
                            <div className="flex gap-2">
                                <Input
                                    readOnly
                                    value={address}
                                    aria-label={t('Link')}
                                    onFocus={(event) => event.target.select()}
                                />
                                <Button className="h-10" onClick={copy}>
                                    <CopyIcon />
                                    {t('Copy')}
                                </Button>
                            </div>
                            <Button
                                variant="ghost"
                                size="sm"
                                className="-ms-3 -mb-2 justify-self-start text-destructive"
                                onClick={() => change(send<Access>('DELETE', `${base}/link`))}
                            >
                                {t('Close access')}
                            </Button>
                        </>
                    )}
                </fieldset>
            </DialogContent>
        </Dialog>
    );
}
