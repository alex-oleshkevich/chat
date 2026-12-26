import { Head, Link } from '@inertiajs/react';

import { Markdown } from '@/components/chat/markdown';
import { t } from '@/lib/i18n';

export default function Legal({ title, text }: { title: string; text: string }) {
    return (
        <div className="min-h-dvh bg-background">
            <Head title={title} />
            <header className="mx-auto flex max-w-3xl flex-wrap items-center gap-x-6 gap-y-2 px-5 py-5 text-muted-foreground">
                <Link href="/" className="me-auto text-lg font-semibold tracking-tight text-foreground">
                    Chat
                </Link>
                <LegalLinks />
            </header>
            <main lang="en" className="mx-auto max-w-3xl px-5 pt-8 pb-24">
                <h1 className="mb-6 text-3xl font-semibold tracking-[-0.03em] sm:text-4xl">{title}</h1>
                <Markdown text={text} growing={false} />
            </main>
        </div>
    );
}

export function LegalLinks() {
    return [
        ['privacy', t('Privacy')],
        ['terms', t('Terms')],
        ['refunds', t('Refunds')],
    ].map(([page, title]) => (
        <Link key={page} href={`/legal/${page}`} className="hover:text-foreground">
            {title}
        </Link>
    ));
}
