import { Form, Head } from '@inertiajs/react';

import { Heading } from '@/components/auth-layout';
import { FormField } from '@/components/form-field';
import { Button } from '@/components/ui/button';
import { FieldGroup } from '@/components/ui/field';
import { t } from '@/lib/i18n';

export default function Login() {
    return (
        <>
            <Head title={t('Admin sign-in')} />
            <Heading>{t('Admin sign-in')}</Heading>
            <p className="-mt-3 text-muted-foreground">{t('For the people who run the service.')}</p>
            <Form method="post" action="/admin/login" resetOnError={['password']}>
                {({ errors, processing }) => (
                    <FieldGroup>
                        <FormField
                            name="email"
                            label={t('Email')}
                            type="email"
                            autoComplete="username"
                            autoFocus
                            required
                            error={errors.email}
                        />
                        <FormField
                            name="password"
                            label={t('Password')}
                            type="password"
                            autoComplete="current-password"
                            required
                            error={errors.password}
                        />
                        <Button type="submit" size="lg" disabled={processing}>
                            {t('Sign in')}
                        </Button>
                    </FieldGroup>
                )}
            </Form>
        </>
    );
}
