import { Head, router, usePage } from '@inertiajs/react';
import { EllipsisIcon } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { CopyLink } from '@/components/copy-link';
import { IconButton } from '@/components/icon-button';
import { SectionHead, Sectioned } from '@/components/section-nav';
import { operatorSections } from '@/components/sections';
import { LimitDialog } from '@/components/limit-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { money, t, tn } from '@/lib/i18n';

interface Platform {
    signup_open: boolean;
    new_workspace_limit_nano: number;
    day_limit_nano: number;
}

interface Account {
    user_id: number;
    name: string;
    email: string;
    blocked: boolean;
    is_operator: boolean;
    workspace_name: string;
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
        <Sectioned title={t('Service')} sections={operatorSections()}>
            <Head title={t('Accounts')} />
            <div className="flex max-w-4xl flex-col gap-10">
                <Limits platform={platform} />
                <Accounts accounts={accounts} q={q} />
            </div>
        </Sectioned>
    );
}

function Limits({ platform }: { platform: Platform }) {
    const [editing, setEditing] = useState<'new_workspace_limit_nano' | 'day_limit_nano'>();

    function change(patch: Partial<Platform>) {
        router.put('/operator/platform', { ...platform, ...patch }, { preserveScroll: true });
    }

    return (
        <section>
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
    const { flash } = usePage();
    const [limiting, setLimiting] = useState<Account>();

    function change(account: Account, patch: Partial<Pick<Account, 'blocked' | 'month_limit_nano'>>) {
        const { blocked, month_limit_nano } = { ...account, ...patch };
        router.put(
            `/operator/accounts/${account.user_id}`,
            { blocked, month_limit_nano },
            {
                preserveScroll: true,
                preserveState: true,
                onError: (errors) => toast.error(Object.values(errors)[0]),
            },
        );
    }

    return (
        <section>
            <SectionHead title={t('Accounts')} />
            {flash.reset_link && (
                <div className="mb-4">
                    <CopyLink link={flash.reset_link}>
                        {t('Password link. Pass it only to the owner of the account.')}
                    </CopyLink>
                </div>
            )}
            <Input
                type="search"
                defaultValue={q}
                aria-label={t('Find by email')}
                placeholder={t('Find by email')}
                onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                        router.get(
                            '/operator/accounts',
                            { q: event.currentTarget.value },
                            { preserveScroll: true, preserveState: true },
                        );
                    }
                }}
            />
            <ul className="mt-2 divide-y">
                {accounts.map((account) => (
                    <li key={account.user_id} className="flex items-center gap-3 py-3">
                        <div className="min-w-0 flex-1">
                            <p className="flex items-center gap-2 font-medium">
                                <span className="truncate">{account.name}</span>
                                {account.blocked && <Badge variant="destructive">{t('Blocked')}</Badge>}
                            </p>
                            <p className="truncate text-[13px] text-muted-foreground">
                                {account.email} · {tn(account.people, ':count person', ':count people')}
                            </p>
                        </div>
                        <p className="text-end tabular-nums">
                            {account.month_limit_nano === null
                                ? money(account.month_cost_nano)
                                : t(':spent of :limit', {
                                      spent: money(account.month_cost_nano),
                                      limit: money(account.month_limit_nano),
                                  })}
                        </p>
                        <DropdownMenu>
                            <DropdownMenuTrigger
                                render={
                                    <IconButton label={t('Actions: :name', { name: account.name })}>
                                        <EllipsisIcon />
                                    </IconButton>
                                }
                            />
                            <DropdownMenuContent align="end" className="w-56">
                                <DropdownMenuItem onClick={() => setLimiting(account)}>
                                    {t('Limit for a month')}
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                    onClick={() =>
                                        router.post(
                                            `/operator/accounts/${account.user_id}/reset-link`,
                                            {},
                                            { preserveScroll: true },
                                        )
                                    }
                                >
                                    {t('Password link')}
                                </DropdownMenuItem>
                                {!account.is_operator && (
                                    <>
                                        <DropdownMenuSeparator />
                                        <DropdownMenuItem
                                            variant={account.blocked ? 'default' : 'destructive'}
                                            onClick={() => change(account, { blocked: !account.blocked })}
                                        >
                                            {account.blocked ? t('Unblock') : t('Block')}
                                        </DropdownMenuItem>
                                    </>
                                )}
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </li>
                ))}
            </ul>
            {limiting && (
                <LimitDialog
                    title={t('Limit for :name', { name: limiting.workspace_name })}
                    limitNano={limiting.month_limit_nano}
                    onSave={(month_limit_nano) => change(limiting, { month_limit_nano })}
                    onClose={() => setLimiting(undefined)}
                />
            )}
        </section>
    );
}
