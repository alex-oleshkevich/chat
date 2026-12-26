import { Link, usePage } from '@inertiajs/react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { Bar, Title } from '@/components/app-layout';
import { cn } from 'cn';

export interface SectionLink {
    href: string;
    icon: LucideIcon;
    name: string;
}

interface SectionedProps {
    title: string;
    sections: SectionLink[];
    actions?: ReactNode;
    children: ReactNode;
}

/** Settings with a list of sections beside them. */
export function Sectioned({ title, sections, actions, children }: SectionedProps) {
    const path = usePage().url.split('?')[0];

    return (
        <>
            <Bar>
                <Title>{title}</Title>
                {actions}
            </Bar>
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto md:flex-row md:gap-7 md:overflow-hidden">
                <nav
                    aria-label={title}
                    className="flex shrink-0 gap-1 overflow-x-auto px-4 pb-4 md:w-54 md:flex-col md:ps-3.5 md:pe-0"
                >
                    {sections.map(({ href, icon: Icon, name }) => (
                        <Link
                            key={href}
                            href={href}
                            prefetch
                            aria-current={path === href ? 'page' : undefined}
                            className={cn(
                                'flex h-9 shrink-0 items-center gap-2.5 rounded-[10px] px-2.5 whitespace-nowrap hover:bg-accent pointer-coarse:h-11 [&>svg]:size-4 [&>svg]:text-muted-foreground',
                                path === href && 'bg-accent font-medium',
                            )}
                        >
                            <Icon />
                            {name}
                        </Link>
                    ))}
                </nav>
                <div className="min-w-0 flex-1 px-4 pb-16 md:-ms-1 md:overflow-y-auto md:ps-1 md:pe-6">{children}</div>
            </div>
        </>
    );
}

export function SectionHead({ title, children }: { title: string; children?: ReactNode }) {
    return (
        <header className="mb-3 flex min-h-9 flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <h2 className="text-base font-semibold tracking-tight">{title}</h2>
            {children}
        </header>
    );
}
