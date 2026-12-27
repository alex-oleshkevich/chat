import { Head, Link, router } from '@inertiajs/react';
import { useState } from 'react';

import { AdminHead } from '@/components/admin-layout';
import { LimitDialog } from '@/components/limit-dialog';
import { Pill } from '@/components/pill';
import { SectionHead } from '@/components/section-nav';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { money, shortDate, t } from '@/lib/i18n';

interface Platform {
    signup_open: boolean;
    day_limit_nano: number;
}

export interface Account {
    user_id: number;
    name: string;
    email: string;
    blocked: boolean;
    joined_at: number;
    active_at: number | null;
    people: number;
    month_cost_nano: number;
    requests: number;
    plan_name: string | null;
}

interface AccountsProps {
    platform: Platform;
    accounts: Account[];
    page: number;
    more: boolean;
    sort: string;
    q: string;
}

export default function AccountsPage({ platform, accounts, q, page, more, sort }: AccountsProps) {
    return (
        <>
            <Head title={t('Customers')} />
            <AdminHead title={t('Customers')} />
            <div className="flex flex-col gap-12">
                <Accounts accounts={accounts} q={q} page={page} more={more} sort={sort} />
                <Limits platform={platform} />
            </div>
        </>
    );
}

function Limits({ platform }: { platform: Platform }) {
    const [limiting, setLimiting] = useState(false);

    function change(patch: Partial<Platform>) {
        router.put('/admin/platform', { ...platform, ...patch }, { preserveScroll: true });
    }

    return (
        <section className="max-w-3xl">
            <SectionHead title={t('Sign-up and protection')} />
            <ul className="divide-y">
                <li className="flex items-center justify-between gap-4 py-3">
                    <label htmlFor="signup">{t('Anyone can create an account')}</label>
                    <Switch
                        id="signup"
                        checked={platform.signup_open}
                        onCheckedChange={(signup_open) => change({ signup_open })}
                    />
                </li>
                <li className="flex items-center justify-between gap-4 py-2">
                    <span>{t('The whole service, per day')}</span>
                    <Button variant="outline" size="sm" onClick={() => setLimiting(true)}>
                        {money(platform.day_limit_nano)}
                    </Button>
                </li>
            </ul>
            {limiting && (
                <LimitDialog
                    title={t('The whole service, per day')}
                    limitNano={platform.day_limit_nano}
                    onSave={(nano) => change({ day_limit_nano: nano ?? 0 })}
                    onClose={() => setLimiting(false)}
                />
            )}
        </section>
    );
}

function Accounts({ accounts, q, page, more, sort }: Omit<AccountsProps, 'platform'>) {
    return (
        <section>
            <header className="mb-2 flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-semibold tracking-tight">{t('Everyone')}</h2>
                <select
                    className="rounded-md border p-2 text-sm"
                    aria-label={t('Sort by')}
                    value={sort}
                    onChange={(event) => router.get('/admin/accounts', { q, sort: event.target.value })}
                >
                    <option value="">{t('Newest first')}</option>
                    <option value="name">{t('Name')}</option>
                    <option value="plan">{t('Plan')}</option>
                    <option value="calls">{t('Requests')} ↓</option>
                    <option value="cost">{t('This month')} ↓</option>
                </select>
                <Input
                    type="search"
                    defaultValue={q}
                    aria-label={t('Name, email or ID')}
                    placeholder={t('Name, email or ID')}
                    className="w-72"
                    onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                            router.get(
                                '/admin/accounts',
                                { sort, q: event.currentTarget.value },
                                { preserveScroll: true, preserveState: true },
                            );
                        }
                    }}
                />
            </header>
            <Table>
                <TableHeader>
                    <TableRow>
                        <TableHead className="ps-0">{t('Name')}</TableHead>
                        <TableHead>{t('With us since')}</TableHead>
                        <TableHead>{t('Last worked')}</TableHead>
                        <TableHead>{t('Plan')}</TableHead>
                        <TableHead>{t('Requests')}</TableHead>
                        <TableHead className="pe-0 text-end">{t('This month')}</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {accounts.map((account) => (
                        <TableRow key={account.user_id} className="relative">
                            <TableCell className="ps-0">
                                <Link
                                    href={`/admin/accounts/${account.user_id}`}
                                    className="font-medium after:absolute after:inset-0"
                                >
                                    {account.name} · #{account.user_id}
                                </Link>
                                {account.blocked && (
                                    <span className="ms-2">
                                        <Pill tone="fail">{t('Blocked')}</Pill>
                                    </span>
                                )}
                                <p className="text-[13px] text-muted-foreground">{account.email}</p>
                            </TableCell>
                            <TableCell>{shortDate(account.joined_at)}</TableCell>
                            <TableCell>
                                {account.active_at === null ? t('never') : shortDate(account.active_at)}
                            </TableCell>
                            <TableCell>{account.plan_name ?? t('Trial')}</TableCell>
                            <TableCell>{account.requests}</TableCell>
                            <TableCell className="pe-0 text-end tabular-nums">
                                {money(account.month_cost_nano)}
                            </TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
            {(page > 1 || more) && (
                <div className="flex items-center justify-end gap-3 py-3">
                    {[page - 1, page + 1].map((n) => (
                        <Button
                            variant="outline"
                            key={n}
                            disabled={n < 1 || (n > page && !more)}
                            onClick={() => router.get('/admin/accounts', { q, sort, page: n })}
                        >
                            {n < page ? t('Previous') : t('Next')}
                        </Button>
                    ))}
                </div>
            )}
        </section>
    );
}
