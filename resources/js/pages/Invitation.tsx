import { Head, Link, router, usePage } from '@inertiajs/react';

import { Heading } from '@/components/auth-layout';
import { Button } from '@/components/ui/button';
import { t } from '@/lib/i18n';

interface InvitationProps {
    state: 'closed' | 'other_email' | 'unverified' | 'open';
    workspace: string | null;
}

export default function Invitation({ state, workspace }: InvitationProps) {
    const { url, props } = usePage();

    if (state === 'open') {
        return (
            <>
                <Head title={t('Invitation')} />
                <Heading>{t('Join :workspace', { workspace: workspace ?? '' })}</Heading>
                <p>{t('Your own chats stay private: people in the workspace do not see them.')}</p>
                <Button size="lg" onClick={() => router.post(url)}>
                    {t('Join')}
                </Button>
            </>
        );
    }

    if (state === 'unverified') {
        return (
            <>
                <Head title={t('Invitation')} />
                <Heading>{t('Confirm your email first')}</Heading>
                <p>{t('Open the link from our letter, then come back to this invitation.')}</p>
                <Button size="lg" onClick={() => router.post('/verify-email')}>
                    {t('Send the letter again')}
                </Button>
            </>
        );
    }

    return (
        <>
            <Head title={t('Invitation')} />
            <Heading>
                {state === 'closed' ? t('This invitation is closed') : t('This invitation is for another email')}
            </Heading>
            <p>
                {state === 'closed'
                    ? t('It was used or has expired. Ask for a new one.')
                    : t('You are signed in as :email. Sign out and open the link again.', {
                          email: props.user?.email ?? '',
                      })}
            </p>
            {state === 'closed' ? (
                <Button size="lg" nativeButton={false} render={<Link href="/" />}>
                    {t('To the chats')}
                </Button>
            ) : (
                <Button size="lg" onClick={() => router.post('/logout')}>
                    {t('Sign out')}
                </Button>
            )}
        </>
    );
}
