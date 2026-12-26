import { Form, Head, Link, usePage } from '@inertiajs/react';

import { Heading, Status } from '@/components/auth-layout';
import { FormField } from '@/components/form-field';
import { Button } from '@/components/ui/button';
import { FieldGroup } from '@/components/ui/field';
import { t } from '@/lib/i18n';

export default function ForgotPassword() {
    const { status } = usePage().props;

    return (
        <>
            <Head title={t('New password')} />
            <Heading>{t('New password')}</Heading>
            <p className="-mt-3 text-muted-foreground">{t('We will send a link to your email.')}</p>
            <Status>{status}</Status>
            <Form method="post" action="/forgot-password">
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
                        <Button type="submit" size="lg" disabled={processing}>
                            {t('Send the link')}
                        </Button>
                    </FieldGroup>
                )}
            </Form>
            <Link href="/login" className="self-start text-muted-foreground hover:text-foreground">
                {t('Back to sign in')}
            </Link>
        </>
    );
}
