import { Form, Head, Link } from '@inertiajs/react';

import { Heading } from '@/components/auth-layout';
import { FormField } from '@/components/form-field';
import { Button } from '@/components/ui/button';
import { FieldGroup } from '@/components/ui/field';
import { t } from '@/lib/i18n';

export default function Register({ signup_open }: { signup_open: boolean }) {
    return (
        <>
            <Head title={t('Create an account')} />
            <Heading>{t('Create an account')}</Heading>
            {signup_open ? (
                <>
                    <p className="-mt-3 text-muted-foreground">
                        {t('One place for different AI models. You see the price before you ask.')}
                    </p>
                    <Form method="post" action="/register" resetOnError={['password']}>
                        {({ errors, processing }) => (
                            <FieldGroup>
                                <FormField
                                    name="name"
                                    label={t('Your name')}
                                    autoComplete="name"
                                    autoFocus
                                    required
                                    maxLength={80}
                                    error={errors.name}
                                />
                                <FormField
                                    name="email"
                                    label={t('Email')}
                                    type="email"
                                    autoComplete="username"
                                    required
                                    error={errors.email}
                                />
                                <FormField
                                    name="password"
                                    label={t('Password')}
                                    type="password"
                                    autoComplete="new-password"
                                    required
                                    minLength={10}
                                    hint={t('At least 10 characters')}
                                    error={errors.password}
                                />
                                <Button type="submit" size="lg" disabled={processing}>
                                    {t('Create an account')}
                                </Button>
                            </FieldGroup>
                        )}
                    </Form>
                </>
            ) : (
                <p>{t('New accounts are closed for now. Please come back later.')}</p>
            )}
            <p className="text-muted-foreground">
                {t('Already have an account?')}{' '}
                <Link href="/login" className="font-medium text-brand">
                    {t('Sign in')}
                </Link>
            </p>
        </>
    );
}
