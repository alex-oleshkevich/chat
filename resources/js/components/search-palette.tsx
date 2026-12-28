import { router, usePage } from '@inertiajs/react';
import { FileTextIcon, MessageSquareIcon, SettingsIcon, SquarePenIcon, GaugeIcon, SparklesIcon } from 'lucide-react';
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
import { shortDate, t, tn } from '@/lib/i18n';
import { drafts } from '@/lib/storage';

interface Hit {
    uid: string;
    title: string;
    message_id: number | null;
    /** Empty when only the title has the words. */
    snippet: string;
    updated_at: number;
    /** In how many more messages of the chat the words are. */
    more: number;
}

interface Place {
    chat_uid: string | null;
    message_id: number | null;
    file_uid: string | null;
    title: string;
    text: string;
    updated_at: number;
}

const TYPING_PAUSE = 120;
// The meaning is asked from a model, so it waits until the question looks finished.
const THINKING_PAUSE = 500;
const LEAST_MEANING = 4;
const RECENT = 8;

interface SearchPaletteProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
}

function plain(markdown: string) {
    return markdown.replace(/\]\([^)]*\)?|[*_`#[\]|]+/g, '');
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
    const [places, setPlaces] = useState<{ text: string; places: Place[] }>({ text: '', places: [] });
    const query = text.trim();
    const near =
        places.text === query
            ? places.places.filter((place) => place.file_uid || !found.hits.some((hit) => hit.uid === place.chat_uid))
            : [];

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

        const deeper = setTimeout(() => {
            if (query.length < LEAST_MEANING) {
                return;
            }
            send<Place[]>('GET', `/search/meaning?q=${encodeURIComponent(query)}`, undefined, control.signal).then(
                (places) => setPlaces({ text: query, places }),
                () => setPlaces({ text: query, places: [] }),
            );
        }, THINKING_PAUSE);

        return () => {
            clearTimeout(timer);
            clearTimeout(deeper);
            control.abort();
        };
    }, [query]);

    function go(url: string) {
        onClose();
        router.visit(url);
    }

    return (
        <Command shouldFilter={false}>
            <CommandInput value={text} onValueChange={setText} placeholder={t('Search in all chats')} />
            <CommandList className="max-h-[56dvh]">
                {query ? (
                    <>
                        {found.text === query && found.hits.length === 0 && near.length === 0 && (
                            <CommandEmpty>{t('Nothing found')}</CommandEmpty>
                        )}
                        <CommandGroup>
                            {found.hits.map((hit) => (
                                <CommandItem
                                    key={hit.uid}
                                    value={hit.uid}
                                    onSelect={() => go(`/c/${hit.uid}${hit.message_id ? `?at=${hit.message_id}` : ''}`)}
                                >
                                    <span className="flex min-w-0 flex-1 flex-col">
                                        <span className="truncate font-medium">
                                            <Marked text={hit.title} />
                                        </span>
                                        {hit.message_id && (
                                            <span className="line-clamp-2 text-muted-foreground">
                                                <Marked text={hit.snippet} />
                                            </span>
                                        )}
                                        {hit.more > 0 && (
                                            <span className="text-xs text-muted-foreground">
                                                {tn(
                                                    hit.more,
                                                    'and in :count more message',
                                                    'and in :count more messages',
                                                )}
                                            </span>
                                        )}
                                    </span>
                                    <CommandShortcut className="self-start tracking-normal tabular-nums">
                                        {shortDate(hit.updated_at)}
                                    </CommandShortcut>
                                </CommandItem>
                            ))}
                        </CommandGroup>
                        {near.length > 0 && (
                            <CommandGroup heading={t('Close in meaning')}>
                                {near.map((place) => (
                                    <CommandItem
                                        key={`${place.message_id}-${place.file_uid}-${place.text}`}
                                        value={`${place.message_id}-${place.file_uid}-${place.text}`}
                                        onSelect={() =>
                                            place.file_uid
                                                ? window.open(`/files/${place.file_uid}`, '_blank', 'noreferrer')
                                                : go(`/c/${place.chat_uid}?at=${place.message_id}`)
                                        }
                                    >
                                        {place.file_uid ? <FileTextIcon /> : <MessageSquareIcon />}
                                        <span className="flex min-w-0 flex-1 flex-col">
                                            <span className="truncate font-medium">{place.title}</span>
                                            <span className="line-clamp-2 text-muted-foreground">
                                                {plain(place.text)}
                                            </span>
                                        </span>
                                        <CommandShortcut className="self-start tracking-normal tabular-nums">
                                            {shortDate(place.updated_at)}
                                        </CommandShortcut>
                                    </CommandItem>
                                ))}
                            </CommandGroup>
                        )}
                        {found.text === query && (
                            <CommandGroup>
                                <CommandItem
                                    value="answer"
                                    onSelect={() => {
                                        drafts.write('new:0', query);
                                        // The open field would write its own text over the draft when it goes away.
                                        if (location.pathname === '/') {
                                            location.assign('/');
                                        } else {
                                            go('/');
                                        }
                                    }}
                                >
                                    <SparklesIcon />
                                    {t('Ask this in a new chat')}
                                </CommandItem>
                            </CommandGroup>
                        )}
                    </>
                ) : (
                    <>
                        <CommandGroup>
                            <CommandItem value="new" onSelect={() => go('/')}>
                                <SquarePenIcon />
                                {t('New chat')}
                            </CommandItem>
                            <CommandItem value="plan" onSelect={() => go('/settings/plan')}>
                                <GaugeIcon />
                                {t('Plan')}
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

/** A piece of an answer keeps its Markdown, which is only noise in a list. */
export function Marked({ text }: { text: string }) {
    return text
        .replaceAll(/\*\*|`|^#+ /gm, '')
        .split('\u0002')
        .map((piece, index) => {
            const [marked, rest] = index === 0 ? ['', piece] : piece.split('\u0003');

            return (
                <span key={index}>
                    {marked && <mark className="rounded-sm bg-mark px-0.5 text-inherit">{marked}</mark>}
                    {rest}
                </span>
            );
        });
}
