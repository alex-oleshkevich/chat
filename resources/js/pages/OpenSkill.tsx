import { Head, router, usePage } from '@inertiajs/react';
import { FlagIcon, SquareSlashIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import { Status } from '@/components/auth-layout';
import { Button } from '@/components/ui/button';
import { t } from '@/lib/i18n';

/** A part that the screen would not show has a count of its signs, and may be impossible to read. */
interface Piece {
    text: string;
    hidden: number;
}

interface OpenSkillProps {
    skill: {
        token: string;
        number: number;
        title: Piece[];
        about: Piece[];
        instructions: Piece[];
        asks: Piece[][];
    } | null;
    title: string | null;
    contact: string;
}

export default function OpenSkill({ skill, title, contact }: OpenSkillProps) {
    const { user, status } = usePage().props;
    const [busy, setBusy] = useState(false);

    if (!skill) {
        return (
            <Page title={t('No access')}>
                <section className="flex flex-col items-start gap-4 md:col-span-2 md:mx-auto">
                    <h1 className="text-[30px] leading-tight font-semibold tracking-tight">{t('No access')}</h1>
                    <p className="text-muted-foreground">
                        {t('You are signed in as :email. Sign out and open the link again.', {
                            email: user?.email ?? '',
                        })}
                    </p>
                    <Button size="lg" onClick={() => router.post('/logout')}>
                        {t('Sign out')}
                    </Button>
                </section>
            </Page>
        );
    }

    const enter = `/k/${skill.token}/enter`;
    const take = () =>
        router.post(
            `/k/${skill.token}`,
            { number: skill.number },
            { onStart: () => setBusy(true), onFinish: () => setBusy(false) },
        );

    return (
        <Page
            title={title ?? ''}
            top={
                !user && (
                    <Button variant="ghost" nativeButton={false} render={<a href={enter} />}>
                        {t('Sign in')}
                    </Button>
                )
            }
            foot={
                contact && (
                    <a
                        href={`mailto:${contact}?subject=${encodeURIComponent(`/k/${skill.token}`)}`}
                        className="flex items-center gap-1.5 hover:text-foreground pointer-coarse:min-h-10"
                    >
                        <FlagIcon className="size-3.5" />
                        {t('Report')}
                    </a>
                )
            }
        >
            <section className="flex min-w-0 flex-col items-start gap-4 md:sticky md:top-6 md:h-[min(100%,100dvh-3rem)] md:justify-center md:self-start">
                <span className="grid size-12 place-items-center rounded-2xl bg-card shadow-lift">
                    <SquareSlashIcon className="size-6" />
                </span>
                <h1
                    dir="auto"
                    className="text-[30px] leading-[1.08] font-semibold tracking-[-0.03em] text-balance wrap-anywhere md:text-[42px]"
                >
                    <Pieces of={skill.title} />
                </h1>
                {skill.about.length > 0 && (
                    <p dir="auto" className="text-base text-pretty wrap-anywhere text-muted-foreground md:text-lg">
                        <Pieces of={skill.about} />
                    </p>
                )}
                <Status>{status}</Status>
                {user ? (
                    <Button size="lg" className="mt-2 max-md:w-full" disabled={busy} onClick={take}>
                        {t('Take it')}
                    </Button>
                ) : (
                    <Button size="lg" className="mt-2 max-md:w-full" nativeButton={false} render={<a href={enter} />}>
                        {t('Take it')}
                    </Button>
                )}
            </section>
            <section className="flex min-w-0 flex-col gap-6 rounded-3xl bg-card p-5 shadow-float md:p-7">
                <div className="flex flex-col gap-4">
                    <h2 className="text-[13px] text-muted-foreground">{t('Instruction')}</h2>
                    <p dir="auto" className="text-[15px] leading-relaxed wrap-anywhere whitespace-pre-wrap">
                        <Pieces of={skill.instructions} />
                    </p>
                </div>
                {skill.asks.length > 0 && (
                    <div className="flex flex-col gap-3">
                        <h2 className="text-[13px] text-muted-foreground">{t('What it asks every time')}</h2>
                        <ul className="flex flex-col gap-1.5 text-[15px] wrap-anywhere">
                            {skill.asks.map((ask, index) => (
                                <li key={index} dir="auto">
                                    <Pieces of={ask} />
                                </li>
                            ))}
                        </ul>
                    </div>
                )}
            </section>
        </Page>
    );
}

function Pieces({ of }: { of: Piece[] }) {
    return of.map((piece, index) =>
        piece.hidden > 0 ? (
            <mark key={index} className="mx-0.5 rounded-md bg-attn-soft box-decoration-clone px-1.5 py-0.5 text-attn">
                {piece.text ? (
                    <>
                        <span className="font-medium">{t('Hidden text:')}</span> {piece.text}
                    </>
                ) : (
                    t('Hidden signs: :count', { count: piece.hidden })
                )}
            </mark>
        ) : (
            <span key={index}>{piece.text}</span>
        ),
    );
}

interface PageProps {
    title: string;
    top?: ReactNode;
    foot?: ReactNode;
    children: ReactNode;
}

function Page({ title, top, foot, children }: PageProps) {
    return (
        <div className="flex min-h-(--full) flex-col bg-canvas">
            <Head title={title} />
            <header className="mx-auto flex h-16 w-full max-w-6xl shrink-0 items-center gap-2 px-5">
                <a
                    href="/"
                    className="me-auto flex items-center gap-2.5 pointer-coarse:min-h-10 text-base font-semibold tracking-tight"
                >
                    <img src="/favicon.svg" alt="" width={28} height={28} className="rounded-lg dark:invert" />
                    Chat
                </a>
                {top}
            </header>
            <main className="mx-auto grid w-full max-w-6xl flex-1 content-start items-center gap-8 px-5 pt-2 pb-2 md:grid-cols-[minmax(0,1fr)_minmax(0,560px)] md:content-center md:gap-16 md:py-6">
                {children}
            </main>
            <footer className="mx-auto flex w-full max-w-6xl justify-end px-5 py-6 text-[13px] text-muted-foreground">
                {foot}
            </footer>
        </div>
    );
}
