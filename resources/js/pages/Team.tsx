import { Form, Head, router, usePage } from '@inertiajs/react';
import { EllipsisIcon } from 'lucide-react';
import { useState } from 'react';

import { Bar, Title } from '@/components/app-layout';
import { Confirm } from '@/components/confirm';
import { CopyLink } from '@/components/copy-link';
import { FormField } from '@/components/form-field';
import { IconButton } from '@/components/icon-button';
import { LimitDialog } from '@/components/limit-dialog';
import { Monogram } from '@/components/sidebar';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { money, shortDate, t } from '@/lib/i18n';
import type { Role } from '@/types';

interface Member {
    id: number;
    name: string;
    email: string;
    role: Role;
    month_cost_nano: number;
    month_limit_nano: number | null;
}

interface TeamProps {
    members: Member[];
    invitations: { id: number; email: string; role: Role; expires_at: number }[];
    seat: { role: Role };
}

function roleName(role: Role) {
    return { owner: t('Owner'), admin: t('Admin'), member: t('Member') }[role];
}

export default function Team({ members, invitations, seat }: TeamProps) {
    const { flash } = usePage();
    const [limiting, setLimiting] = useState<Member>();
    const [removing, setRemoving] = useState<Member>();

    function change(member: Member, patch: Partial<Pick<Member, 'role' | 'month_limit_nano'>>) {
        const { role, month_limit_nano } = { ...member, ...patch };
        router.put(`/members/${member.id}`, { role, month_limit_nano }, { preserveScroll: true });
    }

    return (
        <>
            <Head title={t('People and limits')} />
            <Bar>
                <Title>{t('People and limits')}</Title>
            </Bar>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-10 md:px-6">
                <div className="flex max-w-3xl flex-col gap-10">
                    <section className="flex flex-col gap-4">
                        <Form method="post" action="/invitations" resetOnSuccess options={{ preserveScroll: true }}>
                            {({ errors, processing }) => (
                                <div className="flex items-end gap-2">
                                    <input type="hidden" name="role" value="member" />
                                    <FormField
                                        name="email"
                                        label={t('Invite by email')}
                                        type="email"
                                        required
                                        error={errors.email}
                                    />
                                    <Button
                                        type="submit"
                                        className={errors.email ? 'mb-7 h-10' : 'h-10'}
                                        disabled={processing}
                                    >
                                        {t('Invite')}
                                    </Button>
                                </div>
                            )}
                        </Form>
                        {flash.invite_link && (
                            <CopyLink link={flash.invite_link}>
                                {t('We sent the invitation. You can also pass the link yourself, it works for 7 days.')}
                            </CopyLink>
                        )}
                    </section>
                    <ul className="divide-y">
                        {members.map((member) => {
                            const locked = member.role !== 'member' && seat.role !== 'owner';

                            return (
                                <li key={member.id} className="flex items-center gap-3 py-3">
                                    <Monogram name={member.name} round />
                                    <div className="min-w-0 flex-1">
                                        <p className="truncate font-medium">{member.name}</p>
                                        <p className="truncate text-[13px] text-muted-foreground">
                                            {roleName(member.role)} · {member.email}
                                        </p>
                                    </div>
                                    <p className="text-end tabular-nums">
                                        {member.month_limit_nano === null
                                            ? money(member.month_cost_nano)
                                            : t(':spent of :limit', {
                                                  spent: money(member.month_cost_nano),
                                                  limit: money(member.month_limit_nano),
                                              })}
                                    </p>
                                    <DropdownMenu>
                                        <DropdownMenuTrigger
                                            disabled={locked}
                                            render={
                                                <IconButton label={t('Actions: :name', { name: member.name })}>
                                                    <EllipsisIcon />
                                                </IconButton>
                                            }
                                        />
                                        <DropdownMenuContent align="end" className="w-52">
                                            <DropdownMenuItem onClick={() => setLimiting(member)}>
                                                {t('Limit for a month')}
                                            </DropdownMenuItem>
                                            {member.role !== 'owner' && (
                                                <>
                                                    {seat.role === 'owner' && (
                                                        <DropdownMenuItem
                                                            onClick={() =>
                                                                change(member, {
                                                                    role: member.role === 'admin' ? 'member' : 'admin',
                                                                })
                                                            }
                                                        >
                                                            {member.role === 'admin'
                                                                ? t('Make a member')
                                                                : t('Make an admin')}
                                                        </DropdownMenuItem>
                                                    )}
                                                    <DropdownMenuSeparator />
                                                    <DropdownMenuItem
                                                        variant="destructive"
                                                        onClick={() => setRemoving(member)}
                                                    >
                                                        {t('Remove')}
                                                    </DropdownMenuItem>
                                                </>
                                            )}
                                        </DropdownMenuContent>
                                    </DropdownMenu>
                                </li>
                            );
                        })}
                    </ul>
                    {invitations.length > 0 && (
                        <section>
                            <h2 className="mb-1 text-base font-semibold tracking-tight">{t('Invited')}</h2>
                            <ul className="divide-y">
                                {invitations.map((invitation) => (
                                    <li key={invitation.id} className="flex items-center gap-3 py-2">
                                        <span className="min-w-0 flex-1 truncate">{invitation.email}</span>
                                        <span className="text-[13px] text-muted-foreground">
                                            {t('until :date', { date: shortDate(invitation.expires_at) })}
                                        </span>
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            onClick={() =>
                                                router.delete(`/invitations/${invitation.id}`, { preserveScroll: true })
                                            }
                                        >
                                            {t('Cancel')}
                                        </Button>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )}
                </div>
            </div>
            {limiting && (
                <LimitDialog
                    title={t('Limit for :name', { name: limiting.name })}
                    limitNano={limiting.month_limit_nano}
                    onSave={(month_limit_nano) => change(limiting, { month_limit_nano })}
                    onClose={() => setLimiting(undefined)}
                />
            )}
            <Confirm
                open={removing !== undefined}
                title={t('Remove :name?', { name: removing?.name ?? '' })}
                action={t('Remove')}
                onClose={() => setRemoving(undefined)}
                onConfirm={() => removing && router.delete(`/members/${removing.id}`, { preserveScroll: true })}
            >
                {t('They lose access to this workspace. Their account and own workspace stay.')}
            </Confirm>
        </>
    );
}
