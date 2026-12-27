import { Head } from '@inertiajs/react';
import { DownloadIcon } from 'lucide-react';

import { AdminHead } from '@/components/admin-layout';
import {
    MonthSwitch,
    monthKey,
    ProjectCosts,
    SpendingReport,
    type Costs,
    type Report,
} from '@/components/spending-report';
import { Button } from '@/components/ui/button';
import { t } from '@/lib/i18n';

export default function Spending({ report, costs }: { report: Report; costs: Costs }) {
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
                    AI CSV
                </Button>
            </AdminHead>
            <ProjectCosts costs={costs} />
            <h2 className="font-medium">{t('AI · all keys')}</h2>
            <SpendingReport report={report} who={t('Workspace')} />
        </>
    );
}
