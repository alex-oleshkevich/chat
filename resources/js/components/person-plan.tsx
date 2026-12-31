import { useForm, router, usePage } from '@inertiajs/react';
import { useState } from 'react';

import { FormField } from '@/components/form-field';
import { Meter } from '@/components/meter';
import { Pill } from '@/components/pill';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { money, price, shortDate, t } from '@/lib/i18n';

export interface PersonPlanProps {
    base: string;
    plans: { id: number; name: string; hidden?: boolean; price_cents: number }[];
    standing: {
        plan_id: number | null;
        source: string | null;
        /** The name of the payment service, nothing for a gift. */
        paid_by: string | null;
        /** The person pays the prices of the list, not those of another service. */
        priced: boolean;
        state: 'active' | 'past_due' | null;
        ends: boolean;
        until: number | null;
        inside_nano: number;
        spent_nano: number;
        own_keys: boolean;
    };
    history: { at: number; what: string; plan_name: string | null; nano: number | null; who: string | null }[];
}

export function PersonPlan({ base, plans, standing }: Omit<PersonPlanProps, 'history'>) {
    const { currency } = usePage().props;
    const plan = plans.find((candidate) => candidate.id === standing.plan_id);

    function badge() {
        if (!plan) {
            return standing.own_keys ? t('with own keys') : null;
        }
        const date = shortDate(standing.until ?? 0);
        if (standing.source === 'gift') {
            return t('a gift, renews on :date', { date });
        }
        if (standing.state === 'past_due') {
            return t('not paid');
        }

        return standing.ends ? t('ends on :date', { date }) : t('paid until :date', { date });
    }
    const note = badge();

    return (
        <section className="flex flex-col gap-4">
            <header className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-lg font-semibold tracking-tight">
                    {plan
                        ? standing.priced
                            ? `${plan.name}, ${price(plan.price_cents, currency)}`
                            : plan.name
                        : t('Trial')}
                </h2>
                {note && <Pill tone={standing.state === 'past_due' ? 'fail' : 'plain'}>{note}</Pill>}
            </header>
            <div className="flex flex-col gap-2">
                <p className="flex justify-between gap-4">
                    <span className="text-muted-foreground">{t('Spent from the quota')}</span>
                    <span className="tabular-nums">
                        {t(':spent of :limit', {
                            spent: money(standing.spent_nano),
                            limit: money(standing.inside_nano),
                        })}
                    </span>
                </p>
                <Meter
                    share={standing.inside_nano > 0 ? standing.spent_nano / standing.inside_nano : 1}
                    label={t('Spent from the quota')}
                />
            </div>
            {standing.paid_by ? (
                <p className="text-[13px] text-muted-foreground">
                    {t('The person pays through :name. Refunds and receipts are there.', { name: standing.paid_by })}
                </p>
            ) : (
                <DropdownMenu>
                    <DropdownMenuTrigger render={<Button variant="outline" size="sm" className="self-start" />}>
                        {plan ? t('Change the gift') : t('Give a plan')}
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="w-52">
                        {plans.map((candidate) => (
                            <DropdownMenuItem
                                key={candidate.id}
                                disabled={candidate.id === standing.plan_id}
                                onClick={() =>
                                    router.put(`${base}/plan`, { plan_id: candidate.id }, { preserveScroll: true })
                                }
                            >
                                {candidate.name}
                                {candidate.hidden ? ' · ' + t('Hidden') : ''}
                            </DropdownMenuItem>
                        ))}
                        {plan && (
                            <>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                    variant="destructive"
                                    onClick={() =>
                                        router.put(`${base}/plan`, { plan_id: null }, { preserveScroll: true })
                                    }
                                >
                                    {t('Take the plan back')}
                                </DropdownMenuItem>
                            </>
                        )}
                    </DropdownMenuContent>
                </DropdownMenu>
            )}
        </section>
    );
}

export function AddVolume({ base, until }: { base: string; until: number | null }) {
    const [dollars, setDollars] = useState('');
    const form = useForm({ reason: '' });

    return (
        <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
                event.preventDefault();
                form.transform((data) => ({ ...data, nano: Math.round(Number(dollars) * 1e9) }));
                form.post(`${base}/extras`, {
                    preserveScroll: true,
                    onSuccess: () => {
                        form.reset();
                        setDollars('');
                    },
                });
            }}
        >
            <h2 className="text-lg font-semibold tracking-tight">{t('Add volume')}</h2>
            <div className="grid gap-3 sm:grid-cols-[7rem_1fr]">
                <FormField
                    name="dollars"
                    label={t('How much, $')}
                    type="number"
                    min={0.01}
                    max={1000}
                    step="0.01"
                    required
                    value={dollars}
                    onChange={(event) => setDollars(event.target.value)}
                />
                <FormField
                    name="reason"
                    label={t('Why')}
                    required
                    maxLength={200}
                    value={form.data.reason}
                    onChange={(event) => form.setData('reason', event.target.value)}
                    error={form.errors.reason}
                />
            </div>
            <p className="text-[13px] text-muted-foreground">
                {until
                    ? t('Works until the plan renews on :date. The person sees more room, but not the sum.', {
                          date: shortDate(until),
                      })
                    : t('The person sees more room, but not the sum.')}
            </p>
            <Button type="submit" size="sm" className="self-start" disabled={form.processing}>
                {t('Add')}
            </Button>
        </form>
    );
}

export function PlanHistory({ history }: Pick<PersonPlanProps, 'history'>) {
    function line({ what, plan_name, nano, who }: PersonPlanProps['history'][number]) {
        const plan = plan_name ?? '';
        const sum = money(nano ?? 0);
        switch (what) {
            case 'payment':
                return t('Paid :sum for :plan', { sum, plan });
            case 'refund':
                return t('Refunded :sum for :plan', { sum: money(-(nano ?? 0)), plan });
            case 'extra':
                return t(':who added :sum: :reason', { who: who ?? '', sum, reason: plan });
            case 'chosen':
                return t('Chose :plan', { plan });
            case 'changed':
                return t('Moved to :plan', { plan });
            case 'unpaid':
                return t('The payment for :plan did not go through', { plan });
            case 'ended':
                return t('The plan ended');
            case 'given':
                return t('Was given :plan', { plan });
            case 'taken_back':
                return t('The given plan was taken back');
            default:
                return what;
        }
    }

    return (
        <section>
            <h2 className="mb-2 text-base font-semibold tracking-tight">{t('History')}</h2>
            <ol className="divide-y">
                {history.map((item, index) => (
                    <li key={index} className="flex gap-6 py-2.5">
                        <span className="w-24 shrink-0 text-muted-foreground">{shortDate(item.at)}</span>
                        <span className="min-w-0 wrap-anywhere">{line(item)}</span>
                    </li>
                ))}
            </ol>
        </section>
    );
}
