import { Head } from '@inertiajs/react';
import { DownloadIcon } from 'lucide-react';

import { Sectioned } from '@/components/section-nav';
import { workspaceSections } from '@/components/sections';
import { MonthSwitch, monthKey, SpendingReport, type Report } from '@/components/spending-report';
import { Button } from '@/components/ui/button';
import { t } from '@/lib/i18n';

export default function Spending({ report, limit_nano }: { report: Report; limit_nano: number | null }) {
    return (
        <Sectioned
            title={t('Workspace settings')}
            sections={workspaceSections()}
            actions={
                <>
                    <MonthSwitch report={report} />
                    <Button
                        variant="outline"
                        size="sm"
                        nativeButton={false}
                        render={<a href={`/team/spending/download?month=${monthKey(report.month_start)}`} download />}
                    >
                        <DownloadIcon />
                        CSV
                    </Button>
                </>
            }
        >
            <Head title={t('Spending')} />
            <SpendingReport report={report} limitNano={limit_nano} who={t('Person')} />
            <p className="mt-8 text-[13px] text-muted-foreground">
                {t('You see sums and kinds of work, never the contents of personal chats.')}
            </p>
        </Sectioned>
    );
}
