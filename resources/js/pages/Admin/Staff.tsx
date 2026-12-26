import { Form, Head, router, usePage } from '@inertiajs/react';
import { useState } from 'react';

import { AdminHead } from '@/components/admin-layout';
import { Confirm } from '@/components/confirm';
import { CopyLink } from '@/components/copy-link';
import { FormField } from '@/components/form-field';
import { Pill } from '@/components/pill';
import { Monogram } from '@/components/sidebar';
import { Button } from '@/components/ui/button';
import { shortDate, t } from '@/lib/i18n';

interface Person {
    id: number;
    name: string;
    email: string;
    waiting: boolean;
    disabled: boolean;
    seen_at: number | null;
}

export default function Staff({ staff }: { staff: Person[] }) {
    const { flash, props } = usePage();
    const [closing, setClosing] = useState<Person>();

    return (
        <>
            <Head title={t('Staff')} />
            <AdminHead title={t('Staff')} />
            <p className="max-w-2xl text-muted-foreground">
                {t('These people run the service. Their accounts have nothing to do with the accounts of customers.')}
            </p>
            <Form
                method="post"
                action="/admin/staff"
                resetOnSuccess
                options={{ preserveScroll: true }}
                className="mt-6 max-w-2xl"
            >
                {({ errors, processing }) => (
                    <div className="grid items-start gap-3 sm:grid-cols-[1fr_1fr_auto]">
                        <FormField name="name" label={t('Name')} required error={errors.name} />
                        <FormField name="email" label={t('Email')} type="email" required error={errors.email} />
                        <Button type="submit" className="h-10 sm:mt-7" disabled={processing}>
                            {t('Add')}
                        </Button>
                    </div>
                )}
            </Form>
            {flash.invite_link && (
                <div className="mt-4 max-w-2xl">
                    <CopyLink link={flash.invite_link}>
                        {t('Pass this link to the person. They choose a password with it, once, within 3 days.')}
                    </CopyLink>
                </div>
            )}
            <ul className="mt-6 max-w-3xl divide-y">
                {staff.map((person) => (
                    <li key={person.id} className="flex flex-wrap items-center gap-3 py-3">
                        <Monogram name={person.name} round />
                        <div className="min-w-0 flex-1">
                            <p className="truncate font-medium">{person.name}</p>
                            <p className="truncate text-[13px] text-muted-foreground">
                                {person.email}
                                {person.seen_at !== null &&
                                    `, ${t('last here :date', { date: shortDate(person.seen_at) })}`}
                            </p>
                        </div>
                        {person.disabled ? (
                            <Pill>{t('No access')}</Pill>
                        ) : (
                            person.waiting && <Pill tone="attn">{t('Has no password yet')}</Pill>
                        )}
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => router.put(`/admin/staff/${person.id}`, {}, { preserveScroll: true })}
                        >
                            {person.disabled ? t('Give access again') : t('New password link')}
                        </Button>
                        {!person.disabled && person.id !== props.admin?.id && (
                            <Button variant="ghost" size="sm" onClick={() => setClosing(person)}>
                                {t('Close access')}
                            </Button>
                        )}
                    </li>
                ))}
            </ul>
            <Confirm
                open={closing !== undefined}
                title={t('Close access for :name?', { name: closing?.name ?? '' })}
                action={t('Close access')}
                onClose={() => setClosing(undefined)}
                onConfirm={() => closing && router.delete(`/admin/staff/${closing.id}`, { preserveScroll: true })}
            >
                {t('They are signed out everywhere at once.')}
            </Confirm>
        </>
    );
}
