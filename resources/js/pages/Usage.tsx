import { Head, usePage } from '@inertiajs/react';

import { Bar, Title } from '@/components/app-layout';
import { MonthSwitch, SpendingReport, type Report } from '@/components/spending-report';
import { t } from '@/lib/i18n';

export default function Usage({ report }: { report: Report }) {
    const limit = usePage().props.sidebar?.month_limit_nano ?? null;

    return (
        <>
            <Head title={t('Spending')} />
            <Bar>
                <Title>{t('My spending')}</Title>
                <MonthSwitch report={report} />
            </Bar>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-2 pb-10 md:px-6">
                <SpendingReport report={report} limitNano={limit} />
            </div>
        </>
    );
}
