import { router, usePage } from '@inertiajs/react';
import { MessageSquareIcon, SettingsIcon, SquarePenIcon, WalletIcon } from 'lucide-react';
import { useEffect, useState } from 'react';

import {
    Command,
    CommandDialog,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
    CommandShortcut,
} from '@/components/ui/command';
import { send } from '@/lib/http';
import { shortDate, t } from '@/lib/i18n';

interface Hit {
    uid: string;
    title: string;
    message_id: number | null;
    snippet: string;
    updated_at: number;
}

const TYPING_PAUSE = 120;
const RECENT = 8;

interface SearchPaletteProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
}

export function SearchPalette({ open, onOpenChange }: SearchPaletteProps) {
    return (
        <CommandDialog
            open={open}
            onOpenChange={onOpenChange}
            title={t('Search')}
            description={t('Search in all chats')}
            className="top-[14dvh] sm:max-w-xl"
        >
            <Search onClose={() => onOpenChange(false)} />
        </CommandDialog>
    );
}

function Search({ onClose }: { onClose: () => void }) {
    const chats = usePage().props.sidebar?.chats ?? [];
    const [text, setText] = useState('');
    const [found, setFound] = useState<{ text: string; hits: Hit[] }>({ text: '', hits: [] });
    const query = text.trim();

    useEffect(() => {
        if (!query) {
            return;
        }
        const control = new AbortController();
        const timer = setTimeout(() => {
            send<Hit[]>('GET', `/search?q=${encodeURIComponent(query)}`, undefined, control.signal).then(
                (hits) => setFound({ text: query, hits }),
                () => undefined,
            );
        }, TYPING_PAUSE);

        return () => {
            clearTimeout(timer);
            control.abort();
        };
    }, [query]);

    function go(url: string) {
        onClose();
        router.visit(url);
    }

    return (
        <Command shouldFilter={false}>
            <CommandInput autoFocus value={text} onValueChange={setText} placeholder={t('Search in all chats')} />
            <CommandList className="max-h-[56dvh]">
                {query ? (
                    <>
                        {found.text === query && found.hits.length === 0 && (
                            <CommandEmpty>{t('Nothing found')}</CommandEmpty>
                        )}
                        <CommandGroup>
                            {found.hits.map((hit) => (
                                <CommandItem
                                    key={`${hit.uid}-${hit.message_id}`}
                                    value={`${hit.uid}-${hit.message_id}`}
                                    onSelect={() => go(`/c/${hit.uid}${hit.message_id ? `?at=${hit.message_id}` : ''}`)}
                                >
                                    <span className="flex min-w-0 flex-1 flex-col">
                                        <span className="truncate font-medium">
                                            {hit.message_id ? hit.title : <Marked text={hit.snippet} />}
                                        </span>
                                        {hit.message_id && (
                                            <span className="line-clamp-2 text-muted-foreground">
                                                <Marked text={hit.snippet} />
                                            </span>
                                        )}
                                    </span>
                                    <CommandShortcut className="self-start tracking-normal tabular-nums">
                                        {shortDate(hit.updated_at)}
                                    </CommandShortcut>
                                </CommandItem>
                            ))}
                        </CommandGroup>
                    </>
                ) : (
                    <>
                        <CommandGroup>
                            <CommandItem value="new" onSelect={() => go('/')}>
                                <SquarePenIcon />
                                {t('New chat')}
                            </CommandItem>
                            <CommandItem value="usage" onSelect={() => go('/usage')}>
                                <WalletIcon />
                                {t('Spending')}
                            </CommandItem>
                            <CommandItem value="settings" onSelect={() => go('/settings')}>
                                <SettingsIcon />
                                {t('Settings')}
                            </CommandItem>
                        </CommandGroup>
                        {chats.length > 0 && (
                            <CommandGroup heading={t('Recent')}>
                                {chats.slice(0, RECENT).map((chat) => (
                                    <CommandItem key={chat.uid} value={chat.uid} onSelect={() => go(`/c/${chat.uid}`)}>
                                        <MessageSquareIcon />
                                        <span className="truncate">{chat.title}</span>
                                    </CommandItem>
                                ))}
                            </CommandGroup>
                        )}
                    </>
                )}
            </CommandList>
        </Command>
    );
}

function Marked({ text }: { text: string }) {
    return text.split('\u0002').map((piece, index) => {
        const [marked, rest] = index === 0 ? ['', piece] : piece.split('\u0003');

        return (
            <span key={index}>
                {marked && <mark className="rounded-sm bg-mark px-0.5 text-inherit">{marked}</mark>}
                {rest}
            </span>
        );
    });
}
