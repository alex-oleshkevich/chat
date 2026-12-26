import { Head, Link, router } from '@inertiajs/react';
import { useState } from 'react';

import { AdminHead } from '@/components/admin-layout';
import { LimitDialog } from '@/components/limit-dialog';
import { Pill } from '@/components/pill';
import { MonthSwitch, SpendingReport, type Report } from '@/components/spending-report';
import { Button } from '@/components/ui/button';
import { money, shortDate, t, tn } from '@/lib/i18n';
import type { Account } from '@/pages/Admin/Accounts';

export default function AccountPage({ account, report }: { account: Account; report: Report }) {
    const [limiting, setLimiting] = useState(false);
    const base = `/admin/accounts/${account.user_id}`;

    function change(patch: Partial<Pick<Account, 'blocked' | 'month_limit_nano'>>) {
        const { blocked, month_limit_nano } = { ...account, ...patch };
        router.put(base, { blocked, month_limit_nano }, { preserveScroll: true });
    }

    const facts = [
        [t('Email'), account.email],
        [t('With us since'), shortDate(account.joined_at)],
        [t('Last worked'), account.active_at === null ? t('never') : shortDate(account.active_at)],
        [t('Workspace'), tn(account.people, ':count person', ':count people')],
        [
            t('Limit for a month'),
            account.month_limit_nano === null
                ? t('no limit')
                : t(':spent of :limit', {
                      spent: money(account.month_cost_nano),
                      limit: money(account.month_limit_nano),
                  }),
        ],
    ];

    return (
        <>
            <Head title={account.name} />
            <AdminHead
                title={
                    <span className="flex items-center gap-2.5">
                        <Link
                            href="/admin/accounts"
                            className="font-normal text-muted-foreground hover:text-foreground"
                        >
                            {t('Customers')}
                        </Link>
                        <span aria-hidden className="font-normal text-input">
                            /
                        </span>
                        {account.name}
                        {account.blocked && <Pill tone="fail">{t('Blocked')}</Pill>}
                    </span>
                }
            >
                <Button variant="outline" size="sm" onClick={() => setLimiting(true)}>
                    {t('Change the limit')}
                </Button>
                <Button variant="outline" size="sm" onClick={() => change({ blocked: !account.blocked })}>
                    {account.blocked ? t('Unblock') : t('Block')}
                </Button>
            </AdminHead>
            <dl className="mt-2 mb-10 grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-5">
                {facts.map(([name, value]) => (
                    <div key={name} className="min-w-0">
                        <dt className="text-[13px] text-muted-foreground">{name}</dt>
                        <dd className="wrap-anywhere">{value}</dd>
                    </div>
                ))}
            </dl>
            <header className="mb-4 flex items-center justify-between gap-3">
                <h2 className="text-base font-semibold tracking-tight">{t('Spending')}</h2>
                <MonthSwitch report={report} />
            </header>
            <SpendingReport report={report} />
            {limiting && (
                <LimitDialog
                    title={t('Limit for :name', { name: account.name })}
                    limitNano={account.month_limit_nano}
                    onSave={(month_limit_nano) => change({ month_limit_nano })}
                    onClose={() => setLimiting(false)}
                />
            )}
        </>
    );
}
