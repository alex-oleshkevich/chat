import { Head, Link, router } from '@inertiajs/react';
import { PlusIcon, SquareSlashIcon } from 'lucide-react';
import { toast } from 'sonner';

import { Pill } from '@/components/pill';
import { Sectioned } from '@/components/section-nav';
import { useMySections } from '@/components/sections';
import { Button } from '@/components/ui/button';
import { reason, send } from '@/lib/http';
import { t } from '@/lib/i18n';
import type { Skill, SkillDraft } from '@/types';

export default function Skills({ items, ready }: { items: Skill[]; ready: SkillDraft[] }) {
    const known = new Set(items.map((item) => item.title));
    const offered = ready.filter((draft) => !known.has(draft.title));

    async function take(draft: SkillDraft) {
        try {
            await send('POST', '/skills', draft);
            router.reload();
        } catch (error) {
            toast.error(reason(error));
        }
    }

    return (
        <>
            <Head title={t('Skills')} />
            <Sectioned
                title={t('Settings')}
                sections={useMySections()}
                actions={
                    <Button size="sm" nativeButton={false} render={<Link href="/skills/new" />}>
                        <PlusIcon />
                        {t('New skill')}
                    </Button>
                }
            >
                <p className="mb-3 text-muted-foreground">{t('Work you explained once, called with / in any chat.')}</p>
                <ul className="divide-y">
                    {items.map((skill) => (
                        <li key={skill.uid} className="relative flex items-center gap-3 py-2.5 hover:bg-muted/50">
                            <SkillIcon />
                            <div className="min-w-0 flex-1">
                                <p className="flex items-center gap-2">
                                    <Link
                                        href={`/skills/${skill.uid}`}
                                        prefetch
                                        className="truncate font-medium after:absolute after:inset-0"
                                    >
                                        {skill.title}
                                    </Link>
                                    {skill.mine && skill.shared && <Pill>{t('Shared with the workspace')}</Pill>}
                                </p>
                                <p className="truncate text-[13px] text-muted-foreground">{skill.about}</p>
                            </div>
                            <span className="hidden max-w-56 truncate text-[13px] text-muted-foreground md:block">
                                {skill.fields.map((field) => field.label).join(', ')}
                            </span>
                            {!skill.mine && <span className="text-[13px] text-muted-foreground">{skill.author}</span>}
                            <Button
                                variant="outline"
                                size="sm"
                                className="relative"
                                nativeButton={false}
                                render={<Link href={`/?skill=${skill.uid}`} />}
                            >
                                {t('Use')}
                            </Button>
                        </li>
                    ))}
                </ul>
                {items.length === 0 && (
                    <p className="max-w-xl pt-2 pb-4 text-muted-foreground">
                        {t(
                            'A skill keeps your way of working: steps, tone, length. Write one, save a good chat as a skill, or take a ready one below.',
                        )}
                    </p>
                )}
                {offered.length > 0 && (
                    <section className="mt-7">
                        <h2 className="mb-3 text-base font-semibold tracking-tight">{t('Ready to take')}</h2>
                        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                            {offered.map((draft) => (
                                <li
                                    key={draft.title}
                                    className="flex items-center gap-3 rounded-2xl border bg-card p-4"
                                >
                                    <SkillIcon />
                                    <div className="min-w-0 flex-1">
                                        <p className="font-medium">{draft.title}</p>
                                        <p className="text-[13px] text-muted-foreground">{draft.about}</p>
                                    </div>
                                    <Button variant="outline" size="sm" onClick={() => take(draft)}>
                                        {t('Take')}
                                    </Button>
                                </li>
                            ))}
                        </ul>
                    </section>
                )}
            </Sectioned>
        </>
    );
}

export function SkillIcon() {
    return (
        <span className="grid size-8 shrink-0 place-items-center rounded-[10px] bg-accent">
            <SquareSlashIcon className="size-4" />
        </span>
    );
}
