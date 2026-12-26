import { Head } from '@inertiajs/react';
import { DownloadIcon } from 'lucide-react';

import { AdminHead } from '@/components/admin-layout';
import { MonthSwitch, monthKey, SpendingReport, type Report } from '@/components/spending-report';
import { Button } from '@/components/ui/button';
import { t } from '@/lib/i18n';

export default function Spending({ report }: { report: Report }) {
    return (
        <>
            <Head title={t('Spending')} />
            <AdminHead title={t('Spending')}>
                <MonthSwitch monthStart={report.month_start} />
                <Button
                    variant="outline"
                    size="sm"
                    nativeButton={false}
                    render={<a href={`/admin/spending/download?month=${monthKey(report.month_start)}`} download />}
                >
                    <DownloadIcon />
                    CSV
                </Button>
            </AdminHead>
            <SpendingReport report={report} who={t('Workspace')} />
        </>
    );
}
