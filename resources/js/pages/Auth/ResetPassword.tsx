import { Form, Head, Link } from '@inertiajs/react';

import { Heading } from '@/components/auth-layout';
import { FormField } from '@/components/form-field';
import { Button } from '@/components/ui/button';
import { FieldGroup } from '@/components/ui/field';
import { t } from '@/lib/i18n';

interface ResetPasswordProps {
    token: string;
    email: string;
    valid: boolean;
}

export default function ResetPassword({ token, email, valid }: ResetPasswordProps) {
    return (
        <>
            <Head title={t('New password')} />
            <Heading>{t('New password')}</Heading>
            {valid ? (
                <Form method="post" action="/reset-password" transform={(data) => ({ ...data, token, email })}>
                    {({ errors, processing }) => (
                        <FieldGroup>
                            <input type="hidden" name="username" autoComplete="username" value={email} />
                            <FormField
                                name="password"
                                label={t('Password')}
                                type="password"
                                autoComplete="new-password"
                                autoFocus
                                required
                                minLength={10}
                                hint={t('At least 10 characters')}
                                error={errors.password ?? errors.email}
                            />
                            <Button type="submit" size="lg" disabled={processing}>
                                {t('Save and sign in')}
                            </Button>
                        </FieldGroup>
                    )}
                </Form>
            ) : (
                <>
                    <p>{t('This link has expired. Ask for a new one.')}</p>
                    <Button size="lg" nativeButton={false} render={<Link href="/forgot-password" />}>
                        {t('Send a new link')}
                    </Button>
                </>
            )}
        </>
    );
}
