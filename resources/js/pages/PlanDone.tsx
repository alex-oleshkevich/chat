import { Head, Link, usePoll } from '@inertiajs/react';
import { CircleCheckIcon } from 'lucide-react';
import { useEffect } from 'react';

import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { t } from '@/lib/i18n';

export default function PlanDone({ plan }: { plan: string | null }) {
    const { stop } = usePoll(2000, { only: ['plan'] });
    useEffect(() => {
        if (plan) {
            stop();
        }
    }, [plan, stop]);

    return (
        <div className="grid flex-1 place-items-center p-6">
            <Head title={t('Plan')} />
            <div className="flex max-w-sm flex-col items-center gap-3 text-center" aria-live="polite">
                {plan ? <CircleCheckIcon className="size-9 text-brand" /> : <Spinner className="size-7" />}
                <h1 className="text-2xl font-semibold tracking-tight">
                    {plan ? t(':plan is yours', { plan }) : t('Waiting for the payment')}
                </h1>
                <p className="text-pretty text-muted-foreground">
                    {plan
                        ? t('It already works. The receipt is in your mail.')
                        : t('The plan turns on as soon as the money arrives. You can close this page.')}
                </p>
                <Button
                    className="mt-2"
                    variant={plan ? 'default' : 'outline'}
                    nativeButton={false}
                    render={<Link href={plan ? '/' : '/plans'} />}
                >
                    {plan ? t('Go to chats') : t('Plans')}
                </Button>
            </div>
        </div>
    );
}
