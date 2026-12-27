import { Link, router } from '@inertiajs/react';
import { ArrowLeftIcon } from 'lucide-react';
import { useState } from 'react';

import { Confirm } from '@/components/confirm';
import { Button } from '@/components/ui/button';
import { cameFrom } from '@/lib/came-from';
import { t } from '@/lib/i18n';

interface BackProps {
    /** Without it the way out leads to the page the person came from. */
    to?: { href: string; name: string };
    unsaved?: boolean;
}

function origin() {
    const href = cameFrom();
    if (href.startsWith('/c/')) {
        return { href, name: t('Back to the chat') };
    }

    return { href, name: href.startsWith('/library') ? t('Library') : t('Back') };
}

export function Back({ to, unsaved = false }: BackProps) {
    const [asking, setAsking] = useState(false);
    const { href, name } = to ?? origin();

    return (
        <>
            <Button
                variant="outline"
                size="sm"
                nativeButton={false}
                className="shrink-0"
                render={
                    <Link
                        href={href}
                        onClick={(event) => {
                            if (unsaved) {
                                event.preventDefault();
                                setAsking(true);
                            }
                        }}
                    />
                }
            >
                <ArrowLeftIcon />
                <span className="max-sm:sr-only">{name}</span>
            </Button>
            <Confirm
                open={asking}
                title={t('Leave without saving?')}
                action={t('Leave')}
                onClose={() => setAsking(false)}
                onConfirm={() => router.visit(href)}
            >
                {t('What you changed here will be lost.')}
            </Confirm>
        </>
    );
}
