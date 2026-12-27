import { Link, usePage } from '@inertiajs/react';

import { Button } from '@/components/ui/button';
import { shortDate, t } from '@/lib/i18n';
import { useOver } from '@/lib/plan';

export function PlanOver() {
    const over = useOver();
    const { plan, own_keys_open } = usePage().props;
    if (over === undefined) {
        return null;
    }

    return (
        <section
            role="alert"
            aria-label={t('Plan')}
            className="mb-2 flex flex-col gap-3.5 rounded-2xl bg-card px-5 py-4 shadow-composer"
        >
            <div>
                <h2 className="text-base font-semibold tracking-tight">{over}</h2>
                <p className="text-muted-foreground">
                    {plan?.until
                        ? t('Your question is kept below. The plan renews on :date, or go on right now.', {
                              date: shortDate(plan.until),
                          })
                        : t('Your question is kept below. Choose how to go on, then send it.')}
                </p>
            </div>
            <div className="flex flex-wrap gap-2">
                <Button nativeButton={false} render={<Link href="/plans" />}>
                    {t('Choose a plan')}
                </Button>
                {own_keys_open && (
                    <Button variant="outline" nativeButton={false} render={<Link href="/settings/keys" />}>
                        {t('Use my own key')}
                    </Button>
                )}
            </div>
        </section>
    );
}
