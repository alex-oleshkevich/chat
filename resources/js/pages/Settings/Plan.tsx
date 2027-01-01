import { Head, Link, router, usePage } from '@inertiajs/react';
import { CircleAlertIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import { pay } from '@/lib/checkout';
import { send, reason } from '@/lib/http';
import { Textarea } from '@/components/ui/textarea';
import { Confirm } from '@/components/confirm';
import { Meter } from '@/components/meter';
import { Sectioned } from '@/components/section-nav';
import { useMySections } from '@/components/sections';
import { Button } from '@/components/ui/button';
import { price, shortDate, t } from '@/lib/i18n';

type Kind = 'chats' | 'pictures' | 'loops' | 'other';

interface PlanProps {
    plan: { id: number; computer_hours: number; name: string; price_cents: number | null } | null;
    paid_by: string | null;
    can: { change: boolean; resume: boolean; portal: boolean } | null;
    /** The plan is over for lack of payment, but the subscription is not. */
    lapsed: boolean;
    unpaid: boolean;
    ends: boolean;
    until: number | null;
    closes_at: number | null;
    percent: number;
    lasts_until: number | null;
    own_keys: boolean;
    shares: { kind: Kind; percent: number }[];
}

export default function PlanPage(props: PlanProps) {
    const { plan, paid_by, can, lapsed, unpaid, ends, until, closes_at, percent, lasts_until, own_keys, shares } =
        props;
    const { currency } = usePage().props;
    const [ending, setEnding] = useState(false);
    const kinds: Record<Kind, string> = {
        chats: t('Chats'),
        pictures: t('Pictures and videos'),
        loops: t('Tasks'),
        other: t('Search and the rest'),
    };

    function when() {
        if (!plan) {
            return own_keys
                ? t('Your own keys work first. This is what you have besides them.')
                : t('To look around. It is given once and does not renew.');
        }
        if (unpaid) {
            return t('Waiting for the payment, without it the plan ends on :date', { date: shortDate(closes_at ?? 0) });
        }
        const date = shortDate(until ?? 0);

        return ends ? t('Ends on :date', { date }) : t('Renews on :date', { date });
    }

    return (
        <>
            <Head title={t('Plan')} />
            <Sectioned title={t('Settings')} sections={useMySections()}>
                <div className="flex max-w-2xl flex-col gap-10">
                    {unpaid && (
                        <section className="flex gap-3.5 rounded-2xl p-5 shadow-lift" role="alert">
                            <CircleAlertIcon className="mt-0.5 size-5 shrink-0 text-destructive" />
                            <div className="flex flex-col items-start gap-3">
                                <div>
                                    <h2 className="font-semibold">{t('The payment did not go through')}</h2>
                                    {!lapsed && (
                                        <p className="text-muted-foreground">
                                            {ends
                                                ? t('Everything works until :date.', {
                                                      date: shortDate(closes_at ?? 0),
                                                  })
                                                : t(
                                                      'Everything works until :date. We will try the card again, or you can put in another one.',
                                                      { date: shortDate(closes_at ?? 0) },
                                                  )}
                                        </p>
                                    )}
                                </div>
                                {can?.portal ? (
                                    <Button size="sm" onClick={() => router.post('/plan/portal')}>
                                        {t('Change the card')}
                                    </Button>
                                ) : (
                                    plan && (
                                        <Button size="sm" onClick={() => void pay(plan.id)}>
                                            {t('Pay with another card')}
                                        </Button>
                                    )
                                )}
                            </div>
                        </section>
                    )}
                    <section className="flex flex-col gap-7">
                        <header className="flex flex-wrap items-start justify-between gap-4">
                            <div>
                                <h2 className="text-2xl font-semibold tracking-tight">
                                    {plan?.price_cents
                                        ? t(':plan, :price a month', {
                                              plan: plan.name,
                                              price: price(plan.price_cents, currency),
                                          })
                                        : (plan?.name ?? t('Trial'))}
                                </h2>
                                <p className="mt-1 text-muted-foreground">{when()}</p>
                            </div>
                            {!(lapsed && can?.change) && (
                                <Button
                                    variant={plan ? 'outline' : 'default'}
                                    nativeButton={false}
                                    render={<Link href="/plans" />}
                                >
                                    {plan ? t('Change the plan') : t('Choose a plan')}
                                </Button>
                            )}
                        </header>
                        <div className="flex flex-col gap-2.5">
                            <p className="flex items-baseline justify-between gap-4">
                                <span className="text-[44px] leading-none font-semibold tracking-tight tabular-nums">
                                    {percent} %
                                </span>
                                <span className="text-muted-foreground">{plan ? t('used this month') : t('used')}</span>
                            </p>
                            <Meter share={percent / 100} label={t('Used')} />
                            {plan && (
                                <p className="text-muted-foreground">
                                    {lasts_until === null
                                        ? t('At this pace it is enough until the renewal.')
                                        : t('At this pace it lasts until :date', { date: shortDate(lasts_until) })}
                                </p>
                            )}
                        </div>
                    </section>
                    {plan && plan.computer_hours > 0 && <Computer hours={plan.computer_hours} />}
                    {shares.length > 0 && (
                        <section className="flex flex-col gap-4">
                            <h2 className="text-base font-semibold tracking-tight">{t('What it went to')}</h2>
                            <ul className="grid gap-x-10 gap-y-4 sm:grid-cols-2">
                                {shares.map(({ kind, percent: part }) => (
                                    <li key={kind} className="flex flex-col gap-1.5">
                                        <span className="flex justify-between gap-4">
                                            {kinds[kind]}
                                            <span className="text-muted-foreground tabular-nums">{part} %</span>
                                        </span>
                                        <Meter share={part / 100} label={kinds[kind]} />
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )}
                    {paid_by && can && (
                        <section className="divide-y">
                            {can.portal && (
                                <Line
                                    title={t('Card and receipts')}
                                    about={t('They are kept by :name, our payment service', { name: paid_by })}
                                >
                                    <Button variant="outline" size="sm" onClick={() => router.post('/plan/portal')}>
                                        {t('Open')}
                                    </Button>
                                </Line>
                            )}
                            {ends ? (
                                <Line
                                    title={t('The plan will not renew')}
                                    about={t('Until then everything works as before')}
                                >
                                    {can.resume && (
                                        <Button
                                            size="sm"
                                            onClick={() => router.delete('/plan/end', { preserveScroll: true })}
                                        >
                                            {t('Keep the plan')}
                                        </Button>
                                    )}
                                </Line>
                            ) : (
                                <Line
                                    title={t('End the subscription')}
                                    about={
                                        lapsed
                                            ? undefined
                                            : t('The plan works until :date', { date: shortDate(until ?? 0) })
                                    }
                                >
                                    <Button variant="outline" size="sm" onClick={() => setEnding(true)}>
                                        {t('End')}
                                    </Button>
                                </Line>
                            )}
                        </section>
                    )}
                </div>
            </Sectioned>
            <Confirm
                open={ending}
                title={t('End the subscription?')}
                action={t('End the subscription')}
                onConfirm={() => router.post('/plan/end', {}, { preserveScroll: true })}
                onClose={() => setEnding(false)}
            >
                {lapsed
                    ? t('Chats, files and everything you made stay here.')
                    : t(
                          'The plan works until :date, then new answers and tasks stop. Chats, files and everything you made stay here.',
                          { date: shortDate(until ?? 0) },
                      )}{' '}
                {can && !can.resume && t('This cannot be undone, the plan can only be bought again.')}
            </Confirm>
        </>
    );
}

function Line({ title, about, children }: { title: string; about?: string; children?: ReactNode }) {
    return (
        <div className="flex items-center justify-between gap-4 py-3.5">
            <div>
                <p className="font-medium">{title}</p>
                {about && <p className="text-[13px] text-muted-foreground">{about}</p>}
            </div>
            {children}
        </div>
    );
}

function Computer({ hours }: { hours: number }) {
    const [busy, setBusy] = useState(false);
    const [output, setOutput] = useState('');
    return (
        <form
            id="computer"
            className="space-y-3"
            onSubmit={async (event) => {
                event.preventDefault();
                if (busy) return;
                const command = new FormData(event.currentTarget).get('command');
                setBusy(true);
                try {
                    setOutput((await send<string>('POST', '/computer', { command })) || t('Done'));
                } catch (error) {
                    setOutput(reason(error));
                } finally {
                    setBusy(false);
                }
            }}
        >
            <h2 className="font-semibold">
                {t('My computer')} · {hours} {t('hours per month')}
            </h2>
            <p className="text-sm text-muted-foreground">
                {t('Files persist between runs. Commands stop after 25 seconds.')}
            </p>
            <Textarea
                name="command"
                aria-label={t('Command')}
                required
                maxLength={8192}
                className="font-mono"
                placeholder="pwd"
            />
            <Button type="submit" disabled={busy}>
                {busy ? t('Running…') : t('Run command')}
            </Button>
            <pre aria-live="polite" className="max-h-72 overflow-auto whitespace-pre-wrap">
                {output}
            </pre>
        </form>
    );
}
