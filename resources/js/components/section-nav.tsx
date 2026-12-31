import { Link, router, usePage } from '@inertiajs/react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { Bar, Title } from '@/components/app-layout';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { isInsideApp } from '@/lib/installed';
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

export function Sectioned({ title, sections, actions, children }: SectionedProps) {
    const path = usePage().url.split('?')[0];
    if (isInsideApp) {
        return (
            <>
                <Bar>{actions}</Bar>
                <div className={cn('min-h-0 flex-1 overflow-y-auto px-4 pb-16', actions && 'pt-5')}>{children}</div>
            </>
        );
    }

    return (
        <>
            <Bar>
                <Title>{title}</Title>
                {actions}
            </Bar>
            <div className="@container flex min-h-0 flex-1 flex-col">
                <div className="flex min-h-0 flex-1 flex-col overflow-y-auto sections:flex-row sections:gap-7 sections:overflow-hidden">
                    <Select
                        items={Object.fromEntries(sections.map(({ href, name }) => [href, name]))}
                        value={path}
                        onValueChange={(href) => href && href !== path && router.visit(href)}
                    >
                        <SelectTrigger
                            aria-label={title}
                            className="mx-4 mt-1 mb-5 h-11! w-auto shrink-0 font-medium sections:hidden"
                        >
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent alignItemWithTrigger={false}>
                            <SelectGroup>
                                {sections.map(({ href, icon: Icon, name }) => (
                                    <SelectItem key={href} value={href}>
                                        <Icon className="text-muted-foreground" />
                                        {name}
                                    </SelectItem>
                                ))}
                            </SelectGroup>
                        </SelectContent>
                    </Select>
                    <nav
                        aria-label={title}
                        className="-mt-1 -me-1 hidden w-59 shrink-0 flex-col gap-1 overflow-y-auto ps-3.5 pe-1 pt-1 pb-4 sections:flex"
                    >
                        {sections.map(({ href, icon: Icon, name }) => (
                            <Link
                                key={href}
                                href={href}
                                prefetch
                                aria-current={path === href ? 'page' : undefined}
                                className={cn(
                                    'flex h-9 shrink-0 items-center gap-2.5 rounded-[10px] px-2.5 whitespace-nowrap hover:bg-accent pointer-coarse:h-11 [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground',
                                    path === href && 'bg-accent font-medium',
                                )}
                            >
                                <Icon />
                                {name}
                            </Link>
                        ))}
                    </nav>
                    <div className="min-w-0 flex-1 px-4 pb-16 sections:-ms-1 sections:overflow-y-auto sections:ps-1 sections:pe-6">
                        {children}
                    </div>
                </div>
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
