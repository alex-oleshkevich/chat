import { Head } from '@inertiajs/react';
import { DownloadIcon } from 'lucide-react';

import { Sectioned } from '@/components/section-nav';
import { operatorSections } from '@/components/sections';
import { MonthSwitch, monthKey, SpendingReport, type Report } from '@/components/spending-report';
import { Button } from '@/components/ui/button';
import { t } from '@/lib/i18n';

export default function Spending({ report }: { report: Report }) {
    return (
        <Sectioned
            title={t('Service')}
            sections={operatorSections()}
            actions={
                <>
                    <MonthSwitch report={report} />
                    <Button
                        variant="outline"
                        size="sm"
                        nativeButton={false}
                        render={
                            <a href={`/operator/spending/download?month=${monthKey(report.month_start)}`} download />
                        }
                    >
                        <DownloadIcon />
                        CSV
                    </Button>
                </>
            }
        >
            <Head title={t('Spending')} />
            <SpendingReport report={report} who={t('Workspace')} />
        </Sectioned>
    );
}
