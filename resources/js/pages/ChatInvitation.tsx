import { Head, Link, router, usePage } from '@inertiajs/react';

import { Heading } from '@/components/auth-layout';
import { Button } from '@/components/ui/button';
import { t } from '@/lib/i18n';

interface ChatInvitationProps {
    title: string | null;
    inviter: string | null;
    role: 'writer' | 'reader' | null;
}

export default function ChatInvitation({ title, inviter, role }: ChatInvitationProps) {
    const { url } = usePage();

    if (title === null) {
        return (
            <>
                <Head title={t('Invitation')} />
                <Heading>{t('This invitation is closed')}</Heading>
                <p>{t('It was used or has expired. Ask for a new one.')}</p>
                <Button size="lg" nativeButton={false} render={<Link href="/" />}>
                    {t('To the chats')}
                </Button>
            </>
        );
    }

    return (
        <>
            <Head title={t('Invitation')} />
            <Heading>{t('Join the chat “:title”', { title })}</Heading>
            <p>
                {role === 'reader'
                    ? t(':name invites you to read it.', { name: inviter ?? '' })
                    : t(':name invites you to write in it. When you ask a model, the answer counts in your plan.', {
                          name: inviter ?? '',
                      })}{' '}
                {t('Your own chats, files and memory stay private.')}
            </p>
            <Button size="lg" onClick={() => router.post(url)}>
                {t('Join')}
            </Button>
        </>
    );
}
