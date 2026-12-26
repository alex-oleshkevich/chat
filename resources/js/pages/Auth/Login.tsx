import { Form, Head, Link, usePage } from '@inertiajs/react';

import { Heading, Status } from '@/components/auth-layout';
import { FormField } from '@/components/form-field';
import { Button } from '@/components/ui/button';
import { FieldGroup } from '@/components/ui/field';
import { t } from '@/lib/i18n';

export default function Login({ signup_open }: { signup_open: boolean }) {
    const { status } = usePage().props;

    return (
        <>
            <Head title={t('Sign in')} />
            <Heading>{t('Sign in')}</Heading>
            <Status>{status}</Status>
            <Form method="post" action="/login" resetOnError={['password']}>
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
                        <Link
                            href="/forgot-password"
                            className="self-start text-muted-foreground hover:text-foreground"
                        >
                            {t('Forgot your password?')}
                        </Link>
                    </FieldGroup>
                )}
            </Form>
            {signup_open && (
                <p className="text-muted-foreground">
                    {t('No account yet?')}{' '}
                    <Link href="/register" className="font-medium text-brand">
                        {t('Create one')}
                    </Link>
                </p>
            )}
        </>
    );
}
