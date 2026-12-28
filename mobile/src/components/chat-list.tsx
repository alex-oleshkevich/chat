import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import {
    ArchiveIcon,
    BookmarkIcon,
    CheckIcon,
    EllipsisIcon,
    FolderIcon,
    FolderOpenIcon,
    FolderPlusIcon,
    MessageSquareIcon,
    PencilIcon,
    PinIcon,
    PinOffIcon,
    PlusIcon,
    SearchIcon,
    Trash2Icon,
    UsersIcon,
    XIcon,
} from 'lucide-react-native';
import { useDeferredValue, useState } from 'react';
import {
    ActivityIndicator,
    FlatList,
    Pressable,
    RefreshControl,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';

import { NewsDot } from '@/components/bell';
import { FolderSheet } from '@/components/folder-sheet';
import { attempt, toast } from '@/components/toast';
import { Button, Card, IconButton, Line, Nothing, Row, Sheet, Txt, Waiting } from '@/components/ui';
import { reason, send } from '@/lib/api';
import { drafts } from '@/lib/drafts';
import { t, tn } from '@/lib/i18n';
import { useChats, useNews, useNewsRefresh } from '@/lib/session';
import { useKept } from '@/lib/storage';
import { FONTS, useColors } from '@/lib/theme';
import type { ChatItem, Folder } from '@/types';

interface Found {
    uid: string;
    title: string;
    snippet?: string | null;
    message_id?: number | null;
    /** In how many more messages of the chat the words are. */
    more: number;
}

/** The server puts the found words between two control characters. */
function Marked({ text }: { text: string }) {
    const { text: color } = useColors();
    const plain = text.replace(/\]\([^)]*\)?|[*_`#[\]|]+/g, '').replace(/\s+/g, ' ');

    return plain.split('\u0002').map((piece, index) => {
        const [marked, rest] = index === 0 ? ['', piece] : piece.split('\u0003');

        return (
            <Text key={index}>
                {marked !== '' && <Text style={{ color, fontFamily: FONTS.medium }}>{marked}</Text>}
                {rest}
            </Text>
        );
    });
}

/** Pinned chats first, then by the days a person remembers. */
function byAge(lines: Line[]): Line[] {
    const today = new Date().setHours(0, 0, 0, 0);
    const before = (days: number) => new Date(today).setDate(new Date(today).getDate() - days);
    const ages: [string, (chat: ChatItem) => boolean][] = [
        [t('Pinned'), (chat) => chat.pinned],
        [t('Today'), (chat) => chat.updated_at >= today],
        [t('Yesterday'), (chat) => chat.updated_at >= before(1)],
        [t('Last 7 days'), (chat) => chat.updated_at >= before(7)],
        [t('Earlier'), () => true],
    ];
    const ageOf = (chat: ChatItem) => ages.find(([, fits]) => fits(chat))![0];

    return [
        ...ages.flatMap(([age]): Line[] => {
            const some = lines.filter((line) => line.type === 'chat' && ageOf(line.chat) === age);

            return some.length > 0 ? [{ type: 'title', text: age }, ...some] : [];
        }),
        ...lines.filter((line) => line.type === 'older'),
    ];
}

interface ChatListProps {
    /** The open chat, on a tablet. */
    current?: string;
    /** Room under the last chat for what floats over the list. */
    bottom?: number;
}

/** How many chats of one list come at once. The server has the same number. */
const PORTION = 100;

type Line =
    | { type: 'title'; text: string; add?: boolean }
    | { type: 'folder'; folder: Folder; open: boolean; isNew: boolean }
    | { type: 'chat'; chat: ChatItem; nested: boolean }
    | { type: 'older'; last: ChatItem };

const keyOf = (line: Line) => {
    switch (line.type) {
        case 'title':
            return line.text;
        case 'folder':
            return `folder-${line.folder.id}`;
        case 'chat':
            return line.chat.uid;
        case 'older':
            return `older-${line.last.folder_id}`;
    }
};

export function ChatList({ current, bottom = 24 }: ChatListProps) {
    const colors = useColors();
    const router = useRouter();
    const refresh = useNewsRefresh();
    const { data, error, refetch } = useChats();
    const { about } = useNews();
    const [text, setText] = useState('');
    const [pulled, setPulled] = useState(false);
    const [chosen, setChosen] = useState<ChatItem>();
    const [editing, setEditing] = useState<Folder | 'new'>();
    const [opened, setOpened] = useKept<number[]>('folders', []);
    const [older, setOlder] = useState<Record<string, { chats: ChatItem[]; over: boolean }>>({});
    const query = useDeferredValue(text.trim());
    const found = useQuery({
        queryKey: ['search', query],
        queryFn: () => send<Found[]>('GET', `/search?q=${encodeURIComponent(query)}`),
        enabled: query !== '',
    });

    function shelf(folderId: number | null): Line[] {
        const known = (data?.chats ?? []).filter((chat) => chat.folder_id === folderId);
        const shown = new Set(known.map((chat) => chat.uid));
        const { chats: more = [], over = false } = older[String(folderId)] ?? {};
        const chats = [...known, ...more.filter((chat) => !shown.has(chat.uid))];
        const last = more.at(-1) ?? known.at(-1);

        return [
            ...chats.map((chat) => ({ type: 'chat' as const, chat, nested: folderId !== null })),
            ...(last && known.length >= PORTION && !over ? [{ type: 'older' as const, last }] : []),
        ];
    }

    const folders = data?.folders ?? [];
    const lines: Line[] = !data
        ? []
        : [
              { type: 'title', text: t('Folders'), add: true },
              ...folders.flatMap((folder): Line[] => {
                  const inside = shelf(folder.id);
                  const has = (test: (chat: ChatItem) => boolean) =>
                      inside.some((line) => line.type === 'chat' && test(line.chat));
                  const open = opened.includes(folder.id) || has((chat) => chat.uid === current);
                  const isNew = !open && has((chat) => about(`/c/${chat.uid}`));

                  return [{ type: 'folder', folder, open, isNew }, ...(open ? inside : [])];
              }),
              ...byAge(shelf(null)),
          ];

    async function readOlder({ folder_id: folder, updated_at: before }: ChatItem) {
        const key = String(folder);
        await attempt(
            send<ChatItem[]>('GET', `/chats/older?before=${before}${folder ? `&folder=${folder}` : ''}`).then((next) =>
                setOlder((known) => ({
                    ...known,
                    [key]: { chats: [...(known[key]?.chats ?? []), ...next], over: next.length < PORTION },
                })),
            ),
        );
    }

    async function pull() {
        setPulled(true);
        await refresh();
        setPulled(false);
    }

    const open = (uid: string) => router.navigate({ pathname: '/c/[uid]', params: { uid } });

    function draw(line: Line) {
        switch (line.type) {
            case 'title':
                return (
                    <View style={styles.title}>
                        <Txt size="small" tone="muted" accessibilityRole="header" style={{ flex: 1 }}>
                            {line.text}
                        </Txt>
                        {line.add && (
                            <IconButton
                                small
                                icon={PlusIcon}
                                label={t('New folder')}
                                onPress={() => setEditing('new')}
                            />
                        )}
                    </View>
                );
            case 'folder':
                return (
                    <FolderRow
                        {...line}
                        onToggle={() =>
                            setOpened(
                                line.open ? opened.filter((id) => id !== line.folder.id) : [...opened, line.folder.id],
                            )
                        }
                        onEdit={() => setEditing(line.folder)}
                        onNew={() => router.navigate({ pathname: '/new', params: { folder: String(line.folder.id) } })}
                    />
                );
            case 'chat':
                return (
                    <ChatRow
                        chat={line.chat}
                        nested={line.nested}
                        isNew={about(`/c/${line.chat.uid}`)}
                        selected={line.chat.uid === current}
                        onPress={() => open(line.chat.uid)}
                        onMenu={() => setChosen(line.chat)}
                    />
                );
            case 'older':
                return (
                    <Pressable
                        accessibilityRole="button"
                        style={[styles.row, line.last.folder_id !== null && styles.nested]}
                        onPress={() => void readOlder(line.last)}
                    >
                        <Txt tone="muted">{t('Show older chats')}</Txt>
                    </Pressable>
                );
        }
    }

    return (
        <View style={{ flex: 1 }}>
            <View style={[styles.search, { backgroundColor: colors.card }]}>
                <SearchIcon size={18} color={colors.muted} />
                <TextInput
                    value={text}
                    placeholder={t('Search')}
                    placeholderTextColor={colors.muted}
                    accessibilityLabel={t('Search')}
                    returnKeyType="search"
                    style={{ flex: 1, paddingVertical: 10, color: colors.text, fontFamily: FONTS.normal, fontSize: 16 }}
                    onChangeText={setText}
                />
                {text !== '' && <IconButton small icon={XIcon} label={t('Clear')} onPress={() => setText('')} />}
            </View>
            {query !== '' ? (
                <FlatList
                    data={found.data ?? []}
                    keyExtractor={(hit) => hit.uid}
                    keyboardShouldPersistTaps="handled"
                    contentContainerStyle={{ paddingBottom: bottom }}
                    ListEmptyComponent={
                        found.isFetching ? (
                            <Waiting />
                        ) : (
                            <Nothing icon={SearchIcon} title={found.error ? reason(found.error) : t('Nothing found')} />
                        )
                    }
                    renderItem={({ item }) => (
                        <Row
                            icon={MessageSquareIcon}
                            title={<Marked text={item.title} />}
                            detail={
                                item.message_id !== null &&
                                item.snippet && (
                                    <>
                                        <Marked text={item.snippet} />
                                        {item.more > 0 &&
                                            `\n${tn(item.more, 'and in :count more message', 'and in :count more messages')}`}
                                    </>
                                )
                            }
                            onPress={() => open(item.uid)}
                        />
                    )}
                />
            ) : (
                <FlatList
                    data={lines}
                    keyExtractor={keyOf}
                    contentContainerStyle={{ paddingHorizontal: 8, paddingBottom: bottom }}
                    refreshControl={
                        <RefreshControl refreshing={pulled} tintColor={colors.muted} onRefresh={() => void pull()} />
                    }
                    ListEmptyComponent={
                        error ? (
                            <Nothing
                                icon={MessageSquareIcon}
                                title={reason(error)}
                                action={
                                    <Button small kind="plain" onPress={() => void refetch()}>
                                        {t('Try again')}
                                    </Button>
                                }
                            />
                        ) : (
                            <Waiting />
                        )
                    }
                    renderItem={({ item }) => draw(item)}
                />
            )}
            <ChatMenu chat={chosen} onClose={() => setChosen(undefined)} />
            {editing && <FolderSheet folder={editing} onClose={() => setEditing(undefined)} />}
        </View>
    );
}

interface FolderRowProps {
    folder: Folder;
    open: boolean;
    isNew: boolean;
    onToggle: () => void;
    onEdit: () => void;
    onNew: () => void;
}

function FolderRow({ folder, open, isNew, onToggle, onEdit, onNew }: FolderRowProps) {
    const colors = useColors();
    const Icon = open ? FolderOpenIcon : FolderIcon;

    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: open }}
                style={({ pressed }) => [styles.row, { flex: 1 }, pressed && { backgroundColor: colors.fill }]}
                onPress={onToggle}
            >
                <Icon size={18} color={colors.muted} />
                <Txt numberOfLines={1} style={{ flexShrink: 1 }}>
                    {folder.name}
                </Txt>
                {isNew && <NewsDot />}
            </Pressable>
            <IconButton small icon={EllipsisIcon} label={t('Folder settings')} onPress={onEdit} />
            <IconButton
                small
                icon={PlusIcon}
                label={t('New chat in :folder', { folder: folder.name })}
                onPress={onNew}
            />
        </View>
    );
}

interface ChatRowProps {
    chat: ChatItem;
    nested: boolean;
    isNew: boolean;
    selected: boolean;
    onPress: () => void;
    onMenu: () => void;
}

function ChatRow({ chat, nested, isNew, selected, onPress, onMenu }: ChatRowProps) {
    const colors = useColors();
    const Icon = chat.pinned ? PinIcon : MessageSquareIcon;

    return (
        <Pressable
            accessibilityRole="button"
            accessibilityHint={t('Hold for more')}
            accessibilityState={{ selected }}
            style={({ pressed }) => [
                styles.row,
                nested && styles.nested,
                (pressed || selected) && { backgroundColor: colors.fill },
            ]}
            onPress={onPress}
            onLongPress={onMenu}
        >
            {!nested && <Icon size={18} color={colors.muted} />}
            <Txt weight={selected || isNew ? 'medium' : 'normal'} numberOfLines={1} style={{ flex: 1 }}>
                {chat.title || t('New chat')}
            </Txt>
            {(chat.guests > 0 || !chat.mine) && (
                <View
                    accessible
                    accessibilityLabel={t('Shared chat')}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                >
                    <UsersIcon size={14} color={colors.muted} />
                    <Txt size="tiny" tone="muted">
                        {chat.guests + 1}
                    </Txt>
                </View>
            )}
            {chat.answering ? (
                <ActivityIndicator size="small" color={colors.brand} accessibilityLabel={t('The answer is coming')} />
            ) : (
                isNew && <NewsDot />
            )}
        </Pressable>
    );
}

type MenuChat = Pick<ChatItem, 'uid' | 'title' | 'folder_id' | 'pinned' | 'mine'> & { temporary?: boolean };

interface ChatMenuProps {
    chat: MenuChat | undefined;
    onClose: () => void;
    /** The chat was put away while it is open. */
    onAway?: () => void;
}

export function ChatMenu({ chat, onClose, onAway }: ChatMenuProps) {
    const colors = useColors();
    const router = useRouter();
    const queries = useQueryClient();
    const { data } = useChats();
    const [part, setPart] = useState<'rename' | 'folder' | 'new'>();
    const [title, setTitle] = useState('');
    const folders = data?.folders ?? [];

    const close = () => {
        setPart(undefined);
        onClose();
    };
    async function change(work: Promise<unknown>) {
        close();
        const done = await attempt(work);
        void queries.invalidateQueries({ queryKey: ['chats'] });
        void queries.invalidateQueries({ queryKey: ['chat'] });

        return done;
    }
    const patch = (body: object) => change(send('PATCH', `/chats/${chat?.uid}`, body));

    async function putAway(words: string, work: Promise<unknown>, back: () => Promise<unknown>) {
        if (await change(work)) {
            onAway?.();
            toast(words, { label: t('Undo'), onPress: () => void change(back()) });
        }
    }

    if (!chat) {
        return null;
    }
    const base = `/chats/${chat.uid}`;

    if (chat.temporary) {
        return (
            <Sheet open title={t('Temporary chat')} onClose={close}>
                <Card>
                    <Row
                        icon={BookmarkIcon}
                        title={t('Keep the chat')}
                        onPress={() =>
                            void patch({ temporary: false }).then((kept) => kept && toast(t('The chat is kept.')))
                        }
                    />
                    <Line inset={48} />
                    <Row
                        icon={Trash2Icon}
                        tone="bad"
                        title={t('Delete now')}
                        onPress={() =>
                            void change(send('DELETE', base)).then((gone) => {
                                if (gone) {
                                    drafts.delete(chat.uid);
                                    onAway?.();
                                    toast(t('The chat is deleted for good.'));
                                }
                            })
                        }
                    />
                </Card>
            </Sheet>
        );
    }
    if (part === 'rename') {
        return (
            <Sheet
                open
                title={t('Rename')}
                onClose={close}
                footer={
                    <Button disabled={title.trim() === ''} onPress={() => void patch({ title: title.trim() })}>
                        {t('Save')}
                    </Button>
                }
            >
                <TextInput
                    autoFocus
                    value={title}
                    maxLength={120}
                    accessibilityLabel={t('Name')}
                    selectionColor={colors.brand}
                    style={[styles.name, { color: colors.text, backgroundColor: colors.card }]}
                    onChangeText={setTitle}
                />
            </Sheet>
        );
    }
    if (part === 'folder') {
        return (
            <Sheet open title={t('Move to a folder')} onClose={close}>
                <Card>
                    {[{ id: 0, name: t('No folder') }, ...folders].map(({ id, name }) => (
                        <Row
                            key={id}
                            icon={FolderIcon}
                            title={name}
                            end={id === (chat.folder_id ?? 0) && <CheckIcon size={18} color={colors.brand} />}
                            onPress={() => void patch({ folder_id: id })}
                        />
                    ))}
                    <Row icon={FolderPlusIcon} title={t('New folder')} onPress={() => setPart('new')} />
                </Card>
            </Sheet>
        );
    }
    if (part === 'new') {
        return <FolderSheet folder="new" chatUid={chat.uid} onClose={close} />;
    }

    return (
        <Sheet open title={chat.title || t('New chat')} onClose={close}>
            <Card>
                <Row
                    icon={UsersIcon}
                    title={chat.mine ? t('Share') : t('People and leaving')}
                    onPress={() => {
                        close();
                        router.push({
                            pathname: '/web',
                            params: { path: `/c/${chat.uid}?share=true`, title: chat.title },
                        });
                    }}
                />
                {chat.mine && (
                    <>
                        <Line inset={48} />
                        <Row
                            icon={PencilIcon}
                            title={t('Rename')}
                            onPress={() => {
                                setTitle(chat.title);
                                setPart('rename');
                            }}
                        />
                        <Line inset={48} />
                        <Row
                            icon={chat.pinned ? PinOffIcon : PinIcon}
                            title={chat.pinned ? t('Unpin') : t('Pin')}
                            onPress={() => void patch({ pinned: !chat.pinned })}
                        />
                        <Line inset={48} />
                        <Row icon={FolderIcon} title={t('Move to a folder')} onPress={() => setPart('folder')} />
                        <Line inset={48} />
                        <Row
                            icon={ArchiveIcon}
                            title={t('Archive')}
                            onPress={() =>
                                void putAway(t('Chat archived.'), send('PATCH', base, { archived: true }), () =>
                                    send('PATCH', base, { archived: false }),
                                )
                            }
                        />
                    </>
                )}
            </Card>
            {chat.mine && (
                <Card>
                    <Row
                        icon={Trash2Icon}
                        tone="bad"
                        title={t('Delete')}
                        onPress={() =>
                            void putAway(t('Chat deleted.'), send('DELETE', base), () =>
                                send('POST', `${base}/restore`),
                            )
                        }
                    />
                </Card>
            )}
        </Sheet>
    );
}

const styles = StyleSheet.create({
    search: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 9,
        marginHorizontal: 16,
        paddingLeft: 14,
        paddingRight: 4,
        minHeight: 44,
        borderRadius: 14,
    },
    title: {
        minHeight: 40,
        marginTop: 6,
        flexDirection: 'row',
        alignItems: 'center',
        paddingLeft: 12,
        paddingRight: 0,
    },
    row: {
        minHeight: 46,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: 12,
        borderRadius: 12,
    },
    nested: { paddingLeft: 42 },
    name: { minHeight: 50, paddingHorizontal: 16, borderRadius: 16, fontFamily: FONTS.normal, fontSize: 16 },
});
