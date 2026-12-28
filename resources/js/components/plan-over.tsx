import { Link, router, usePage } from '@inertiajs/react';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { reason, send } from '@/lib/http';
import { shortDate, t } from '@/lib/i18n';
import { useFree, useOver } from '@/lib/plan';

interface PlanOverProps {
    room?: boolean;
    onAgree?: () => void;
}

export function PlanOver({ room, onAgree }: PlanOverProps) {
    const over = useOver();
    const free = useFree(room);
    const { plan, own_keys_open } = usePage().props;

    if (free?.ready) {
        return (
            <Card title={t(':model will answer for free', { model: free.model.name })} actions={<ChoosePlan />}>
                {plan?.name ? t('Your :plan plan is used up', { plan: plan.name }) : t('Your trial is used up')}
            </Card>
        );
    }
    if (free && free.left > 0) {
        return (
            <Card
                title={t('Go on for free with :model?', { model: free.model.name })}
                actions={
                    <>
                        <Agree onAgree={onAgree} />
                        <ChoosePlan />
                    </>
                }
            >
                {t('It may keep this chat, its files and what the memory holds about you, and learn from them.')}
            </Card>
        );
    }
    if (free) {
        return <Card title={t('The free answers of today are over')} actions={<ChoosePlan />} />;
    }

    return (
        over !== undefined && (
            <Card
                title={over}
                actions={
                    <>
                        <Button nativeButton={false} render={<Link href="/plans" />}>
                            {t('Choose a plan')}
                        </Button>
                        {own_keys_open && (
                            <Button variant="outline" nativeButton={false} render={<Link href="/settings/keys" />}>
                                {t('Use my own key')}
                            </Button>
                        )}
                    </>
                }
            >
                {plan?.until
                    ? t('Your question is kept below. The plan renews on :date, or go on right now.', {
                          date: shortDate(plan.until),
                      })
                    : t('Your question is kept below. Choose how to go on, then send it.')}
            </Card>
        )
    );
}

function Agree({ onAgree }: Pick<PlanOverProps, 'onAgree'>) {
    const [agreeing, setAgreeing] = useState(false);

    async function agree() {
        setAgreeing(true);
        try {
            await send('PUT', '/settings/consent', { free: true });
            onAgree?.();
            router.reload({ only: ['plan'] });
        } catch (error) {
            toast.error(reason(error));
            setAgreeing(false);
        }
    }

    return (
        <Button disabled={agreeing} onClick={agree}>
            {t('Agree and go on')}
        </Button>
    );
}

function ChoosePlan() {
    return (
        <Button variant="outline" nativeButton={false} render={<Link href="/plans" />}>
            {t('Choose a plan')}
        </Button>
    );
}

interface CardProps {
    title: string;
    actions: ReactNode;
    children?: ReactNode;
}

function Card({ title, actions, children }: CardProps) {
    return (
        <section
            role="alert"
            aria-label={t('Plan')}
            className="mb-2 flex flex-col gap-3.5 rounded-2xl bg-card px-5 py-4 shadow-composer"
        >
            <div>
                <h2 className="text-base font-semibold tracking-tight">{title}</h2>
                {children && <p className="text-pretty text-muted-foreground">{children}</p>}
            </div>
            <div className="flex flex-wrap gap-2">{actions}</div>
        </section>
    );
}
