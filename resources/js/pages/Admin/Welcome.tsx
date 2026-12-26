import { Form, Head, usePage } from '@inertiajs/react';

import { Heading } from '@/components/auth-layout';
import { FormField } from '@/components/form-field';
import { Button } from '@/components/ui/button';
import { FieldGroup } from '@/components/ui/field';
import { t } from '@/lib/i18n';

export default function Welcome({ admin }: { admin: { name: string; email: string } }) {
    const { url } = usePage();

    return (
        <>
            <Head title={t('Choose a password')} />
            <Heading>{t('Welcome, :name', { name: admin.name })}</Heading>
            <p className="-mt-3 text-muted-foreground">
                {t('Choose a password for the admin area. You sign in as :email.', { email: admin.email })}
            </p>
            <Form method="post" action={url}>
                {({ errors, processing }) => (
                    <FieldGroup>
                        <input type="hidden" name="username" autoComplete="username" value={admin.email} />
                        <FormField
                            name="password"
                            label={t('Password')}
                            type="password"
                            autoComplete="new-password"
                            autoFocus
                            required
                            minLength={10}
                            hint={t('At least 10 characters')}
                            error={errors.password}
                        />
                        <Button type="submit" size="lg" disabled={processing}>
                            {t('Save and sign in')}
                        </Button>
                    </FieldGroup>
                )}
            </Form>
        </>
    );
}
