import { Form, Head, router } from '@inertiajs/react';

import { AdminHead } from '@/components/admin-layout';
import { FormField } from '@/components/form-field';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { t } from '@/lib/i18n';

interface ServicesProps {
    clients: { host: string; client_id: string; has_secret: boolean }[];
    return_url: string;
}

export default function Services({ clients, return_url }: ServicesProps) {
    return (
        <>
            <Head title={t('Service logins')} />
            <AdminHead title={t('Service logins')} />
            <p className="max-w-2xl text-muted-foreground">
                {t(
                    'Most services let customers sign in at once. GitHub, Slack, Google and some others first want the app registered with them. Register it there, give them the return address below, and put here what they give you.',
                )}
            </p>
            <label className="mt-6 flex max-w-2xl flex-col gap-1.5">
                <span className="font-medium">{t('Return address')}</span>
                <Input readOnly value={return_url} onFocus={(event) => event.target.select()} />
            </label>
            <Form
                method="post"
                action="/admin/services"
                resetOnSuccess
                options={{ preserveScroll: true }}
                className="mt-6 max-w-2xl"
            >
                {({ errors, processing }) => (
                    <div className="grid gap-4 sm:grid-cols-2">
                        <FormField
                            name="host"
                            label={t('Sign-in address')}
                            placeholder="github.com"
                            required
                            error={errors.host}
                        />
                        <FormField name="client_id" label="Client ID" required error={errors.client_id} />
                        <FormField
                            name="secret"
                            label="Client secret"
                            type="password"
                            autoComplete="off"
                            error={errors.secret}
                        />
                        <Button type="submit" className="h-10 self-end justify-self-start" disabled={processing}>
                            {t('Save')}
                        </Button>
                    </div>
                )}
            </Form>
            <ul className="mt-8 max-w-2xl divide-y">
                {clients.map((client) => (
                    <li key={client.host} className="flex items-center gap-3 py-3">
                        <div className="min-w-0 flex-1">
                            <p className="font-medium">{client.host}</p>
                            <p className="truncate text-[13px] text-muted-foreground">
                                {client.client_id}
                                {!client.has_secret && `, ${t('without a secret')}`}
                            </p>
                        </div>
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => router.delete(`/admin/services/${client.host}`, { preserveScroll: true })}
                        >
                            {t('Remove')}
                        </Button>
                    </li>
                ))}
            </ul>
        </>
    );
}
