import { Head, Link, router, usePage } from '@inertiajs/react';
import { CheckIcon, KeyRoundIcon, XIcon } from 'lucide-react';
import { useState } from 'react';

import { Bar, Title } from '@/components/app-layout';
import { Confirm } from '@/components/confirm';
import { Pill } from '@/components/pill';
import { Button } from '@/components/ui/button';
import { pay } from '@/lib/checkout';
import { count, price, t, tn } from '@/lib/i18n';
import type { PlanCard } from '@/types';
import { cn } from 'cn';

interface PlansProps {
    plans: PlanCard[];
    current_id: number | null;
    paid: boolean;
    /** The payment service moves a paid plan to another one, otherwise it is bought anew. */
    changes: boolean;
    /** The plan of this person ends for good, so it may be bought again. */
    again: boolean;
    model: string | null;
    open: boolean;
}

export default function Plans({ plans, current_id, paid, changes, again, model, open }: PlansProps) {
    const { own_keys_open, currency } = usePage().props;
    const [next, setNext] = useState<PlanCard>();
    const current = plans.find((plan) => plan.id === current_id);

    function choose(plan: PlanCard) {
        if (paid) {
            setNext(plan);
        } else {
            void pay(plan.id);
        }
    }

    return (
        <>
            <Head title={t('Plans')} />
            <Bar>
                <Title>{t('Plans')}</Title>
                <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t('Close')}
                    nativeButton={false}
                    render={<Link href="/settings/plan" />}
                >
                    <XIcon />
                </Button>
            </Bar>
            <div className="flex min-h-0 flex-1 flex-col gap-8 overflow-y-auto px-4 pt-2 pb-12 md:px-8">
                <header className="max-w-2xl">
                    <h2 className="text-3xl font-semibold tracking-tight">{t('Choose how much you need')}</h2>
                    <p className="mt-2 text-muted-foreground">
                        {t(
                            'Every plan has all the models and all the features. The only difference is how much fits in.',
                        )}
                    </p>
                </header>
                <ul className="grid gap-x-3 gap-y-3 sm:grid-cols-2 xl:grid-cols-4">
                    {plans.map((plan) => {
                        const mine = plan.id === current_id;

                        return (
                            <li
                                key={plan.id}
                                className={cn('flex flex-col rounded-2xl p-6 shadow-hairline', mine && 'bg-muted')}
                            >
                                <h3 className="flex min-h-6 items-center gap-2 font-semibold">
                                    {plan.name}
                                    {mine && <Pill tone="brand">{t('now')}</Pill>}
                                </h3>
                                <p className="mt-1">
                                    <span className="text-3xl font-semibold tracking-tight tabular-nums">
                                        {price(plan.price_cents, currency)}
                                    </span>{' '}
                                    <span className="text-muted-foreground">{t('a month')}</span>
                                </p>
                                <ul className="mt-5 mb-6 flex flex-1 flex-col gap-2.5">
                                    <Item>{t('about :count answers', { count: count(plan.answers) })}</Item>
                                    {plan.pictures !== null && (
                                        <Item>{t('or :count pictures', { count: count(plan.pictures) })}</Item>
                                    )}
                                    <Item>{t(':count GB for files', { count: plan.files_gb })}</Item>
                                    <Item>
                                        {tn(plan.loops, ':count task on a schedule', ':count tasks on a schedule')}
                                    </Item>
                                </ul>
                                {mine && !again ? (
                                    <p className="flex h-9 items-center text-muted-foreground">{t('Your plan')}</p>
                                ) : (
                                    <Button
                                        variant={plan.price_cents > (current?.price_cents ?? 0) ? 'default' : 'outline'}
                                        disabled={!open || !plan.on_sale}
                                        onClick={() => choose(plan)}
                                    >
                                        {mine ? t('Buy again') : current ? t('Switch') : t('Choose')}
                                    </Button>
                                )}
                            </li>
                        );
                    })}
                </ul>
                <div className="flex max-w-3xl flex-col gap-2 text-muted-foreground">
                    {model && (
                        <p>
                            {t(
                                'Answers are counted for ordinary questions to :model. Long files and stronger models take more, lighter ones less. Everything shares one volume, mix it as you like.',
                                { model },
                            )}
                        </p>
                    )}
                    {!open && !paid && <p>{t('Paying is not switched on yet.')}</p>}
                </div>
                {own_keys_open && (
                    <section className="flex max-w-3xl flex-wrap items-center gap-4 border-t pt-6">
                        <KeyRoundIcon className="size-5 text-brand" />
                        <div className="min-w-60 flex-1">
                            <h3 className="font-semibold">
                                {t('Have your own key from OpenRouter, OpenAI, Anthropic, DeepSeek or xAI?')}
                            </h3>
                            <p className="text-muted-foreground">
                                {t(
                                    'Then you need no plan: the service is free, and you pay the owner of the model directly.',
                                )}
                            </p>
                        </div>
                        <Button variant="outline" nativeButton={false} render={<Link href="/settings/keys" />}>
                            {t('Add a key')}
                        </Button>
                    </section>
                )}
            </div>
            {next && (
                <Confirm
                    open
                    title={
                        next.id === current_id
                            ? t('Buy :plan again, :price a month?', {
                                  plan: next.name,
                                  price: price(next.price_cents, currency),
                              })
                            : t('Switch to :plan, :price a month?', {
                                  plan: next.name,
                                  price: price(next.price_cents, currency),
                              })
                    }
                    action={next.id === current_id ? t('Buy again') : t('Switch')}
                    onConfirm={() => (changes ? router.put('/plan', { plan_id: next.id }) : void pay(next.id))}
                    onClose={() => setNext(undefined)}
                >
                    {!changes
                        ? t(
                              'You pay the full price now, and a new month begins. The rest of the old plan is not returned.',
                          )
                        : next.price_cents > (current?.price_cents ?? 0)
                          ? t(
                                'It works at once. Today you pay only the difference for the rest of the month, and your volume grows by the same part.',
                            )
                          : t('It works at once. The volume you have already paid for stays until the next payment.')}
                </Confirm>
            )}
        </>
    );
}

function Item({ children }: { children: string }) {
    return (
        <li className="flex items-start gap-2">
            <CheckIcon aria-hidden className="mt-1 size-4 shrink-0 text-muted-foreground" />
            {children}
        </li>
    );
}
