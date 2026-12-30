import { SearchIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { t } from '@/lib/i18n';
import type { Offer } from '@/types';
import { cn } from 'cn';

function groups(): Record<string, string> {
    return {
        work: t('Work'),
        social: t('Social networks'),
        files: t('Files and design'),
        sales: t('Sales and customers'),
        sites: t('Sites and analytics'),
        more: t('More'),
    };
}

interface ServiceSearchProps {
    words: string;
    className?: string;
    onChange: (words: string) => void;
}

export function ServiceSearch({ words, className, onChange }: ServiceSearchProps) {
    return (
        <InputGroup className={cn('h-9 min-w-0 flex-1 pointer-coarse:h-11 sm:w-60 sm:flex-none', className)}>
            <InputGroupAddon>
                <SearchIcon />
            </InputGroupAddon>
            <InputGroupInput
                type="search"
                aria-label={t('Find a service')}
                placeholder={t('Find a service')}
                value={words}
                onChange={(event) => onChange(event.target.value)}
            />
        </InputGroup>
    );
}

function ServiceGroup({ name, children }: { name: string; children: ReactNode }) {
    return (
        <section className="mb-7">
            <h2 className="mb-1.5 text-[13px] text-muted-foreground">{name}</h2>
            <ul className="grid gap-x-8 sm:grid-cols-2">{children}</ul>
        </section>
    );
}

interface ServiceGroupsProps {
    offers: Offer[];
    words: string;
    quiet?: boolean;
    children: (offer: Offer) => ReactNode;
}

export function ServiceGroups({ offers, words, quiet = false, children }: ServiceGroupsProps) {
    const wanted = words.trim().toLowerCase();
    const found = offers.filter((offer) => `${offer.name} ${t(offer.about)}`.toLowerCase().includes(wanted));
    if (found.length === 0) {
        return quiet ? null : <p className="text-muted-foreground">{t('No such service')}</p>;
    }

    return Object.entries(groups()).map(([group, name]) => {
        const inside = found.filter((offer) => offer.group === group);

        return (
            inside.length > 0 && (
                <ServiceGroup key={group} name={name}>
                    {inside.map(children)}
                </ServiceGroup>
            )
        );
    });
}
