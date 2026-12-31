import { UserPlusIcon } from 'lucide-react';

import { Monogram } from '@/components/sidebar';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { t } from '@/lib/i18n';
import type { Company } from '@/lib/use-chat';
import { cn } from 'cn';

interface RoomProps {
    company: Company[];
    me: number;
    onShare: () => void;
}

const FACES = 4;

export function Faces({ company, me, onShare }: RoomProps) {
    const others = company.filter((person) => person.id !== me);
    const here = others.length === 0 ? t('nobody else is here now') : t(':names here', { names: names(others) });

    return (
        <Popover>
            <PopoverTrigger
                aria-label={t('Who is here')}
                className="flex h-9 shrink-0 items-center gap-2 rounded-lg px-1.5 hover:bg-accent pointer-coarse:h-11 pointer-coarse:min-w-10"
            >
                <span className="flex -space-x-1.5 rtl:space-x-reverse">
                    {company.slice(0, FACES).map((person, index) => (
                        <span
                            key={person.id}
                            className={cn('rounded-full ring-2 ring-background', index > 1 && 'compact:hidden')}
                        >
                            <Monogram name={person.name} round />
                        </span>
                    ))}
                </span>
                <span className="hidden max-w-48 truncate text-[13px] text-muted-foreground lg:inline">{here}</span>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-72 gap-1 p-3">
                <h2 className="font-medium">{t('Who is here')}</h2>
                <ul>
                    {company.map((person) => (
                        <li key={person.id} className="flex h-10 items-center gap-2.5">
                            <Monogram name={person.name} round />
                            <span className="min-w-0 flex-1 truncate">{person.name}</span>
                            <span className="text-[13px] text-muted-foreground">
                                {person.id === me ? t('this is you') : person.typing && t('is typing…')}
                            </span>
                        </li>
                    ))}
                </ul>
                <p className="py-1 text-[13px] text-muted-foreground">
                    {t(
                        'Your memory and your connections stay yours: others see only what you or the answers show here.',
                    )}
                </p>
                <Button variant="outline" size="sm" className="self-start" onClick={onShare}>
                    <UserPlusIcon />
                    {t('People and links')}
                </Button>
            </PopoverContent>
        </Popover>
    );
}

export function names(people: Company[]) {
    return people.map((person) => person.name.split(' ')[0]).join(', ');
}
