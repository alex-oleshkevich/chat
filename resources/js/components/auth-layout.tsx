import type { ReactNode } from 'react';

import { LanguageSelect } from '@/components/language-select';

export function AuthLayout({ children }: { children: ReactNode }) {
    return (
        <div className="flex min-h-(--full) flex-col bg-background">
            <main className="mx-auto flex w-full max-w-[408px] flex-1 flex-col justify-center gap-6 px-6 py-12">
                <img src="/favicon.svg" alt="Chat" width={44} height={44} className="rounded-xl dark:invert" />
                {children}
            </main>
            <footer className="flex justify-center px-6 pb-8">
                <LanguageSelect />
            </footer>
        </div>
    );
}

export function Heading({ children }: { children: ReactNode }) {
    return <h1 className="text-[28px] leading-tight font-semibold tracking-tight">{children}</h1>;
}

export function Status({ children }: { children: ReactNode }) {
    return children ? (
        <p role="status" className="rounded-xl bg-brand-soft px-4 py-3">
            {children}
        </p>
    ) : null;
}
