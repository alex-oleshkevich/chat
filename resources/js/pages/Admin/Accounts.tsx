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
    new_workspace_limit_nano: number;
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
    month_limit_nano: number | null;
}

interface AccountsProps {
    platform: Platform;
    accounts: Account[];
    q: string;
}

export default function AccountsPage({ platform, accounts, q }: AccountsProps) {
    return (
        <>
            <Head title={t('Customers')} />
            <AdminHead title={t('Customers')} />
            <div className="flex flex-col gap-12">
                <Accounts accounts={accounts} q={q} />
                <Limits platform={platform} />
            </div>
        </>
    );
}

function Limits({ platform }: { platform: Platform }) {
    const [editing, setEditing] = useState<'new_workspace_limit_nano' | 'day_limit_nano'>();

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
                    <span>{t('Monthly limit of a new account')}</span>
                    <Button variant="outline" size="sm" onClick={() => setEditing('new_workspace_limit_nano')}>
                        {money(platform.new_workspace_limit_nano)}
                    </Button>
                </li>
                <li className="flex items-center justify-between gap-4 py-2">
                    <span>{t('The whole service, per day')}</span>
                    <Button variant="outline" size="sm" onClick={() => setEditing('day_limit_nano')}>
                        {money(platform.day_limit_nano)}
                    </Button>
                </li>
            </ul>
            {editing && (
                <LimitDialog
                    title={
                        editing === 'day_limit_nano'
                            ? t('The whole service, per day')
                            : t('Monthly limit of a new account')
                    }
                    limitNano={platform[editing]}
                    onSave={(nano) => change({ [editing]: nano ?? 0 })}
                    onClose={() => setEditing(undefined)}
                />
            )}
        </section>
    );
}

function Accounts({ accounts, q }: { accounts: Account[]; q: string }) {
    return (
        <section>
            <header className="mb-2 flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-semibold tracking-tight">{t('Everyone')}</h2>
                <Input
                    type="search"
                    defaultValue={q}
                    aria-label={t('Find by name or email')}
                    placeholder={t('Find by name or email')}
                    className="w-72"
                    onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                            router.get(
                                '/admin/accounts',
                                { q: event.currentTarget.value },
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
                        <TableHead className="text-end">{t('This month')}</TableHead>
                        <TableHead className="pe-0 text-end">{t('Limit')}</TableHead>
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
                                    {account.name}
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
                            <TableCell className="text-end tabular-nums">{money(account.month_cost_nano)}</TableCell>
                            <TableCell className="pe-0 text-end tabular-nums">
                                {account.month_limit_nano === null ? t('no limit') : money(account.month_limit_nano)}
                            </TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
        </section>
    );
}
