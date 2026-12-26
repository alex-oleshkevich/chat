import { Head } from '@inertiajs/react';

import { Heading } from '@/components/auth-layout';
import { Button } from '@/components/ui/button';
import { t } from '@/lib/i18n';

interface ErrorProps {
    error: { status: number; message: string };
}

function explain({ status, message }: ErrorProps['error']) {
    switch (status) {
        case 404:
            return [t('Nothing here'), t('The page was removed or the link is wrong.')];
        case 403:
            return [t('No access'), t('Ask the owner of the workspace.')];
        case 429:
            return [t('Too many requests'), t('Wait a minute and try again.')];
        default:
            return [t('Something went wrong'), status >= 500 ? t('Try again in a minute.') : message];
    }
}

export default function Error({ error }: ErrorProps) {
    const [title, text] = explain(error);

    return (
        <>
            <Head title={title} />
            <Heading>{title}</Heading>
            <p className="-mt-3 text-muted-foreground">{text}</p>
            <Button size="lg" nativeButton={false} render={<a href="/" />}>
                {t('To the chats')}
            </Button>
        </>
    );
}
