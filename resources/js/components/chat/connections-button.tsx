import { Link } from '@inertiajs/react';
import { PlugIcon } from 'lucide-react';
import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import {
    DropdownMenuCheckboxItem,
    DropdownMenuGroup,
    DropdownMenuLabel,
    DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import { serviceIcon } from '@/lib/connections';
import { send } from '@/lib/http';
import { t, tn } from '@/lib/i18n';
import type { Connection } from '@/types';
import { cn } from 'cn';

let known: Promise<Connection[]> | undefined;

interface ConnectionsButtonProps {
    chosen: string[] | null;
    onChange: (chosen: string[]) => void;
}

function useConnections({ chosen, onChange }: ConnectionsButtonProps) {
    const [items, setItems] = useState<Connection[]>([]);

    useEffect(() => {
        let ignore = false;
        known ??= send<Connection[]>('GET', '/connections/list');
        known.then(
            (list) => !ignore && setItems(list.filter((item) => item.status === 'ok')),
            () => (known = undefined),
        );

        return () => {
            ignore = true;
        };
    }, []);

    useEffect(() => () => void (known = undefined), []);

    const on = items.filter((item) => (chosen ? chosen.includes(item.uid) : item.in_chats));

    function toggle(uid: string, next: boolean) {
        const uids = on.map((item) => item.uid);
        onChange(next ? [...uids, uid] : uids.filter((other) => other !== uid));
    }

    return { items, on, toggle };
}

/** Where there is little room the connections are a part of the menu behind the plus. */
export function ConnectionItems(props: ConnectionsButtonProps) {
    const { items, on, toggle } = useConnections(props);
    if (items.length === 0) {
        return null;
    }

    return (
        <DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>{t('Connections in this chat')}</DropdownMenuLabel>
            {items.map((item) => (
                <DropdownMenuCheckboxItem
                    key={item.uid}
                    checked={on.some((other) => other.uid === item.uid)}
                    onCheckedChange={(next) => toggle(item.uid, next)}
                >
                    <span className="truncate">{item.name}</span>
                </DropdownMenuCheckboxItem>
            ))}
        </DropdownMenuGroup>
    );
}

export function ConnectionsButton(props: ConnectionsButtonProps) {
    const { items, on, toggle } = useConnections(props);
    if (items.length === 0) {
        return null;
    }
    const label =
        on.length === 0
            ? t('Connections')
            : on.length === 1
              ? on[0].name
              : tn(on.length - 1, ':name and :count more', ':name and :count more', { name: on[0].name });

    return (
        <Popover>
            <PopoverTrigger
                render={
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`${label}, ${t('Connections in this chat')}`}
                        className={cn(
                            'max-w-44 rounded-full pointer-coarse:h-11 @max-lg:hidden',
                            on.length === 0 && 'text-muted-foreground',
                        )}
                    >
                        <PlugIcon />
                        <span className="truncate">{label}</span>
                    </Button>
                }
            />
            <PopoverContent align="start" className="w-72 gap-0 p-2">
                <h2 className="px-2 py-1.5 text-[13px] text-muted-foreground">{t('In this chat')}</h2>
                <ul className="max-h-72 overflow-y-auto">
                    {items.map((item) => {
                        const Icon = serviceIcon(item.icon);

                        return (
                            <li key={item.uid}>
                                <label className="flex h-10 items-center gap-2.5 rounded-lg px-2 hover:bg-muted">
                                    <Icon className="size-4 text-muted-foreground" />
                                    <span className="min-w-0 flex-1 truncate">{item.name}</span>
                                    <Switch
                                        checked={on.some((other) => other.uid === item.uid)}
                                        onCheckedChange={(next) => toggle(item.uid, next)}
                                    />
                                </label>
                            </li>
                        );
                    })}
                </ul>
                <Button
                    variant="ghost"
                    size="sm"
                    className="mt-1 justify-start"
                    nativeButton={false}
                    render={<Link href="/connections" />}
                >
                    {t('All connections')}
                </Button>
            </PopoverContent>
        </Popover>
    );
}
