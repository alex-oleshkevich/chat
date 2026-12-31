import { Head } from '@inertiajs/react';
import { BellIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { InstallDialog } from '@/components/install';
import { SectionHead, Sectioned } from '@/components/section-nav';
import { useMySections } from '@/components/sections';
import { Segments } from '@/components/segments';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { TIMEZONE } from '@/lib/cadence';
import { reason, send } from '@/lib/http';
import { t } from '@/lib/i18n';
import { isInsideApp, useInstall } from '@/lib/installed';
import { canPush, subscribe, subscription, unsubscribe } from '@/lib/push';

interface Wishes {
    answer: boolean;
    ask: boolean;
    loop: boolean;
    money: boolean;
    team: boolean;
    show_text: boolean;
    quiet_from: string;
    quiet_to: string;
}

type Topic = 'answer' | 'ask' | 'loop' | 'money' | 'team';

export default function Notifications({ wishes, push_key }: { wishes: Wishes; push_key: string }) {
    const [wanted, setWanted] = useState(wishes);
    const topics: Record<Topic, [string, string?]> = {
        answer: [t('An answer is ready')],
        ask: [t('My decision is needed'), t('An action waits for your yes')],
        loop: [t('A task brought news or failed'), t('Without changes we do not write')],
        money: [t('Spending'), t('Limits and requests to raise them')],
        team: [t('People'), t('Someone shared something with you or joined')],
    };

    async function change(patch: Partial<Wishes>) {
        const next = { ...wanted, ...patch };
        setWanted(next);
        try {
            await send('PUT', '/settings/notifications', { ...next, timezone: TIMEZONE });
        } catch (error) {
            setWanted(wanted);
            toast.error(reason(error));
        }
    }
    const quiet = wanted.quiet_from !== '';

    return (
        <Sectioned title={t('Settings')} sections={useMySections()}>
            <Head title={t('Notifications')} />
            <div className="grid max-w-4xl gap-x-10 gap-y-8 lg:grid-cols-[1fr_18rem]">
                <div className="flex flex-col gap-8">
                    <section>
                        <SectionHead title={t('Notifications')} />
                        <p className="-mt-2 mb-4 max-w-lg text-muted-foreground">
                            {t('We write only when something is needed from you or what you waited for is ready.')}
                        </p>
                        <ul className="divide-y border-y">
                            {(Object.entries(topics) as [Topic, [string, string?]][]).map(([topic, [title, about]]) => (
                                <li key={topic}>
                                    <label className="flex items-center justify-between gap-4 py-2.5">
                                        <span>
                                            <span className="block font-medium">{title}</span>
                                            {about && (
                                                <span className="text-[13px] text-muted-foreground">{about}</span>
                                            )}
                                        </span>
                                        <Switch
                                            checked={wanted[topic]}
                                            onCheckedChange={(on) => change({ [topic]: on })}
                                        />
                                    </label>
                                </li>
                            ))}
                        </ul>
                    </section>
                    <section>
                        <label className="flex items-center justify-between gap-4">
                            <span className="font-medium">{t('Quiet hours')}</span>
                            <Switch
                                checked={quiet}
                                onCheckedChange={(on) =>
                                    change(
                                        on
                                            ? { quiet_from: '22:00', quiet_to: '08:00' }
                                            : { quiet_from: '', quiet_to: '' },
                                    )
                                }
                            />
                        </label>
                        {quiet && (
                            <div className="mt-3 flex items-center gap-2">
                                <Input
                                    type="time"
                                    aria-label={t('Quiet from')}
                                    className="w-32"
                                    defaultValue={wanted.quiet_from}
                                    onBlur={(event) => event.target.value && change({ quiet_from: event.target.value })}
                                />
                                {t('until')}
                                <Input
                                    type="time"
                                    aria-label={t('Quiet until')}
                                    className="w-32"
                                    defaultValue={wanted.quiet_to}
                                    onBlur={(event) => event.target.value && change({ quiet_to: event.target.value })}
                                />
                            </div>
                        )}
                        <p className="mt-2 text-[13px] text-muted-foreground">
                            {t('What comes at this time waits under the bell without a sound.')}
                        </p>
                    </section>
                    <section className="flex flex-col items-start gap-2">
                        <h2 className="font-medium">{t('On the locked screen')}</h2>
                        <Segments
                            label={t('On the locked screen')}
                            value={wanted.show_text ? 'text' : 'hidden'}
                            options={{ hidden: t('Hide the text'), text: t('Show the text') }}
                            onChange={(value) => change({ show_text: value === 'text' })}
                        />
                    </section>
                </div>
                {!isInsideApp && <Device pushKey={push_key} />}
            </div>
        </Sectioned>
    );
}

function Device({ pushKey }: { pushKey: string }) {
    const [on, setOn] = useState<boolean>();
    const [busy, setBusy] = useState(false);
    const [explaining, setExplaining] = useState(false);
    const byHand = useInstall() === 'iphone';

    useEffect(() => {
        void subscription().then((known) => setOn(known !== null));
    }, []);

    async function attempt(work: () => Promise<unknown>) {
        setBusy(true);
        try {
            await work();
            setOn((await subscription()) !== null);
        } catch (error) {
            toast.error(reason(error));
        }
        setBusy(false);
    }

    return (
        <aside className="flex flex-col gap-3 self-start rounded-2xl bg-canvas p-5">
            <h2 className="font-medium">{t('This device')}</h2>
            {canPush ? (
                <>
                    <p className="text-[13.5px] text-muted-foreground">
                        {on ? t('Notifications come here.') : t('Notifications do not come here yet.')}
                    </p>
                    {on === false && (
                        <Button disabled={busy} onClick={() => attempt(() => subscribe(pushKey))}>
                            {busy ? <Spinner /> : <BellIcon />}
                            {t('Turn on')}
                        </Button>
                    )}
                    {on && (
                        <>
                            <Button
                                variant="outline"
                                disabled={busy}
                                onClick={() => attempt(() => send('POST', '/devices/test'))}
                            >
                                <BellIcon />
                                {t('Send a test')}
                            </Button>
                            <Button variant="ghost" disabled={busy} onClick={() => attempt(unsubscribe)}>
                                {t('Turn off here')}
                            </Button>
                        </>
                    )}
                </>
            ) : (
                <>
                    <p className="text-[13.5px] text-muted-foreground">
                        {byHand
                            ? t('On an iPhone notifications come only to the installed app.')
                            : t('This browser cannot show notifications.')}
                    </p>
                    {byHand && <Button onClick={() => setExplaining(true)}>{t('Install the app')}</Button>}
                    <InstallDialog open={explaining} onOpenChange={setExplaining} />
                </>
            )}
        </aside>
    );
}
