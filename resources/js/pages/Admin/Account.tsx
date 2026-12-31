import { Head, Link, router } from '@inertiajs/react';

import { Input } from '@/components/ui/input';
import { AdminHead } from '@/components/admin-layout';
import { AddVolume, PersonPlan, PlanHistory, type PersonPlanProps } from '@/components/person-plan';
import { Pill } from '@/components/pill';
import { MonthSwitch, ProjectCosts, SpendingReport, type Costs, type Report } from '@/components/spending-report';
import { Button } from '@/components/ui/button';
import { shortDate, t, tn } from '@/lib/i18n';
import type { Account } from '@/pages/Admin/Accounts';

interface AccountPageProps extends Omit<PersonPlanProps, 'base'> {
    account: Account;
    computer_seconds: number;
    costs: Costs;
    report: Report;
}

export default function AccountPage({
    account,
    computer_seconds,
    costs,
    report,
    plans,
    standing,
    history,
}: AccountPageProps) {
    const base = `/admin/accounts/${account.user_id}`;

    const facts = [
        [t('Email'), account.email],
        [t('With us since'), shortDate(account.joined_at)],
        [t('Last worked'), account.active_at === null ? t('never') : shortDate(account.active_at)],
        [t('Workspace'), tn(account.people, ':count person', ':count people')],
    ];

    return (
        <>
            <Head title={account.name} />
            <AdminHead
                title={
                    <span className="flex items-center gap-2.5">
                        <Link
                            href="/admin/accounts"
                            className="font-normal text-muted-foreground hover:text-foreground pointer-coarse:leading-10"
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
                <Button
                    variant="outline"
                    size="sm"
                    onClick={() => router.put(base, { blocked: !account.blocked }, { preserveScroll: true })}
                >
                    {account.blocked ? t('Unblock') : t('Block')}
                </Button>
            </AdminHead>
            <form
                className="mb-5 flex gap-2"
                onSubmit={(event) => {
                    event.preventDefault();
                    router.put(base, {
                        name: event.currentTarget.querySelector('input')!.value,
                        blocked: account.blocked,
                    });
                }}
            >
                <Input required maxLength={100} name="name" aria-label={t('Name')} defaultValue={account.name} />
                <Button type="submit">{t('Save')}</Button>
            </form>
            <dl className="mt-2 mb-10 grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
                {facts.map(([name, value]) => (
                    <div key={name} className="min-w-0">
                        <dt className="text-[13px] text-muted-foreground">{name}</dt>
                        <dd className="wrap-anywhere">{value}</dd>
                    </div>
                ))}
            </dl>
            <div className="mb-12 grid gap-x-16 gap-y-10 lg:grid-cols-2">
                <PersonPlan base={base} plans={plans} standing={standing} />
                <AddVolume base={base} until={standing.until} />
            </div>
            <header className="mb-4 flex items-center justify-between gap-3">
                <h2 className="text-base font-semibold tracking-tight">{t('Spending')}</h2>
                <MonthSwitch monthStart={report.month_start} />
            </header>
            <ProjectCosts costs={costs} />
            <p className="mb-4 text-sm text-muted-foreground">
                {t('Computer hours')} · {(computer_seconds / 3600).toFixed(2)}
            </p>
            <h3 className="font-medium">{t('AI · all keys')}</h3>
            <SpendingReport report={report} />
            <div className="mt-12">
                <PlanHistory history={history} />
            </div>
        </>
    );
}
