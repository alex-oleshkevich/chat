import { Head, Link } from '@inertiajs/react';

import { Markdown } from '@/components/chat/markdown';
import { LegalLinks } from '@/components/legal-links';

export default function Legal({ title, text }: { title: string; text: string }) {
    return (
        <div className="min-h-(--full) bg-background">
            <Head title={title} />
            <header className="mx-auto flex max-w-3xl flex-wrap items-center gap-x-6 gap-y-2 px-5 py-5 text-muted-foreground">
                <Link
                    href="/"
                    className="me-auto pointer-coarse:leading-10 text-lg font-semibold tracking-tight text-foreground"
                >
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
