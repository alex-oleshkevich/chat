import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { getDocumentAsync } from 'expo-document-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
    FileTextIcon,
    LayersIcon,
    LibraryIcon,
    SearchIcon,
    StarIcon,
    UploadIcon,
    VideoIcon,
    Volume2Icon,
    type LucideIcon,
} from 'lucide-react-native';
import { useDeferredValue, useState } from 'react';
import {
    FlatList,
    Pressable,
    RefreshControl,
    ScrollView,
    StyleSheet,
    TextInput,
    useWindowDimensions,
    View,
} from 'react-native';

import { PageTitle } from '@/components/header';
import { Picture } from '@/components/picture';
import { BAR_ROOM } from '@/components/tab-bar';
import { attempt } from '@/components/toast';
import { IconButton, Nothing, Txt, Waiting } from '@/components/ui';
import { shareFile, Viewer } from '@/components/viewer';
import { reason, send, upload } from '@/lib/api';
import { shortDate, t } from '@/lib/i18n';
import type { ShelfItem } from '@/lib/session';
import { FONTS, useColors } from '@/lib/theme';
import { go } from '@/lib/visit';

const ICONS: Record<string, LucideIcon> = { video: VideoIcon, audio: Volume2Icon };
const TILE = 170;
const GAP = 10;

export default function Library() {
    const colors = useColors();
    const router = useRouter();
    const queries = useQueryClient();
    const starred = useLocalSearchParams<{ starred?: string }>().starred === 'true';
    const [busy, setBusy] = useState(false);
    const [room, setRoom] = useState(useWindowDimensions().width);
    const [kind, setKind] = useState('');
    const [text, setText] = useState('');
    const [shown, setShown] = useState<ShelfItem>();
    const query = useDeferredValue(text.trim());
    const { data, error, hasNextPage, fetchNextPage, isFetchingNextPage, isRefetching, refetch } = useInfiniteQuery({
        queryKey: ['library', kind, query, starred],
        queryFn: ({ pageParam }) =>
            send<{ items: ShelfItem[]; has_more: boolean }>(
                'GET',
                `/library?q=${encodeURIComponent(query)}&kind=${kind}&starred=${starred}&page=${pageParam}`,
            ),
        initialPageParam: 0,
        getNextPageParam: (page, pages) => (page.has_more ? pages.length : undefined),
    });
    const columns = Math.max(2, Math.floor((room - 32 + GAP) / (TILE + GAP)));
    const width = (room - 32 - GAP * (columns - 1)) / columns;
    const kinds = {
        '': t('All'),
        image: t('Pictures'),
        video: t('Video'),
        audio: t('Sound'),
        document: t('Documents'),
        artifact: t('Artifacts'),
    };

    async function add() {
        const picked = await getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
        setBusy(true);
        for (const { uri, name, mimeType, size } of picked.assets ?? []) {
            await attempt(upload({ uri, name, mime: mimeType ?? 'application/octet-stream', size }));
        }
        await queries.invalidateQueries({ queryKey: ['library'] });
        setBusy(false);
    }

    async function star(item: ShelfItem) {
        const place = item.is_artifact ? 'artifacts' : 'files';
        await attempt(send('PATCH', `/${place}/${item.uid}`, { starred: !item.starred }));
        await queries.invalidateQueries({ queryKey: ['library'] });
    }

    function open(item: ShelfItem) {
        if (item.is_artifact) {
            go(router, `/a/${item.uid}`, item.name);
        } else if (item.kind === 'image') {
            setShown(item);
        } else if (item.kind === 'video' || item.kind === 'audio') {
            go(router, `/${item.kind === 'video' ? 'video' : 'sound'}/${item.uid}`, item.name);
        } else {
            void attempt(shareFile(item));
        }
    }

    return (
        <View style={{ flex: 1 }} onLayout={({ nativeEvent }) => setRoom(nativeEvent.layout.width)}>
            <PageTitle
                end={
                    <>
                        <IconButton
                            icon={StarIcon}
                            tone={starred ? 'brand' : 'text'}
                            label={t('Favorites')}
                            accessibilityState={{ selected: starred }}
                            style={starred && { backgroundColor: colors.brandSoft }}
                            onPress={() => router.setParams({ starred: starred ? 'false' : 'true' })}
                        />
                        <IconButton
                            icon={UploadIcon}
                            label={t('Upload')}
                            busy={busy}
                            onPress={() => void attempt(add())}
                        />
                    </>
                }
            >
                {starred ? t('Favorites') : t('Library')}
            </PageTitle>
            <View style={[styles.search, { backgroundColor: colors.card }]}>
                <SearchIcon size={18} color={colors.muted} />
                <TextInput
                    value={text}
                    placeholder={t('Search by name, description and text')}
                    accessibilityLabel={t('Search by name, description and text')}
                    placeholderTextColor={colors.muted}
                    style={{ flex: 1, paddingVertical: 10, color: colors.text, fontFamily: FONTS.normal, fontSize: 16 }}
                    onChangeText={setText}
                />
            </View>
            <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ flexGrow: 0 }}
                contentContainerStyle={{ gap: 8, paddingHorizontal: 16, paddingVertical: 12 }}
            >
                {Object.entries(kinds).map(([name, title]) => (
                    <Pressable
                        key={name}
                        accessibilityRole="button"
                        accessibilityState={{ selected: name === kind }}
                        style={[styles.kind, { backgroundColor: name === kind ? colors.primary : colors.fill }]}
                        onPress={() => setKind(name)}
                    >
                        <Txt size="small" weight="medium" tone={name === kind ? 'onPrimary' : 'text'}>
                            {title}
                        </Txt>
                    </Pressable>
                ))}
            </ScrollView>
            <FlatList
                key={columns}
                numColumns={columns}
                data={data?.pages.flatMap((page) => page.items) ?? []}
                keyExtractor={(item) => item.uid}
                columnWrapperStyle={{ gap: GAP }}
                contentContainerStyle={{ gap: GAP + 4, paddingHorizontal: 16, paddingBottom: BAR_ROOM }}
                refreshControl={
                    <RefreshControl
                        refreshing={isRefetching && !isFetchingNextPage}
                        tintColor={colors.muted}
                        onRefresh={() => void refetch()}
                    />
                }
                onEndReachedThreshold={0.5}
                onEndReached={() => {
                    if (hasNextPage && !isFetchingNextPage) {
                        void fetchNextPage();
                    }
                }}
                ListEmptyComponent={
                    data || error ? (
                        <Nothing
                            icon={starred ? StarIcon : LibraryIcon}
                            title={
                                error
                                    ? reason(error)
                                    : query || kind
                                      ? t('Nothing found')
                                      : starred
                                        ? t('No favorites yet')
                                        : t('Everything you make is kept here')
                            }
                        >
                            {error
                                ? undefined
                                : starred
                                  ? t('Put a star on anything in the library or on a page, and it will be here.')
                                  : t('Pictures, documents, tables and pages from chats, and the files you add.')}
                        </Nothing>
                    ) : (
                        <Waiting />
                    )
                }
                renderItem={({ item }) => (
                    <Tile item={item} width={width} onPress={() => open(item)} onStar={() => void star(item)} />
                )}
            />
            <Viewer file={shown} onClose={() => setShown(undefined)} />
        </View>
    );
}

interface TileProps {
    item: ShelfItem;
    width: number;
    onPress: () => void;
    onStar: () => void;
}

function Tile({ item, width, onPress, onStar }: TileProps) {
    const colors = useColors();
    const Icon = item.is_artifact ? LayersIcon : (ICONS[item.kind] ?? FileTextIcon);

    return (
        <View style={{ width }}>
            <Pressable accessibilityRole="button" style={{ gap: 5 }} onPress={onPress}>
                {item.kind === 'image' && !item.is_artifact ? (
                    <Picture
                        small
                        uid={item.uid}
                        contentFit="cover"
                        style={{ width, height: width, borderRadius: 18 }}
                    />
                ) : (
                    <View style={[styles.sheet, { height: width, backgroundColor: colors.card }]}>
                        <Icon size={22} color={colors.brand} />
                        <Txt size="tiny" tone="muted" numberOfLines={5}>
                            {item.start?.replace(/<[^>]*>/g, ' ').trim()}
                        </Txt>
                    </View>
                )}
                <View style={{ paddingRight: 28 }}>
                    <Txt size="small" weight="medium" numberOfLines={1}>
                        {item.name}
                    </Txt>
                    <Txt size="tiny" tone="muted">
                        {shortDate(item.updated_at)}
                    </Txt>
                </View>
            </Pressable>
            <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: item.starred }}
                accessibilityLabel={item.starred ? t('Remove from favorites') : t('Add to favorites')}
                hitSlop={10}
                style={{ position: 'absolute', right: 0, bottom: 12, padding: 4 }}
                onPress={onStar}
            >
                <StarIcon
                    size={17}
                    color={item.starred ? colors.brand : colors.muted}
                    fill={item.starred ? colors.brand : 'none'}
                />
            </Pressable>
        </View>
    );
}

const styles = StyleSheet.create({
    search: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 9,
        marginHorizontal: 16,
        paddingHorizontal: 14,
        minHeight: 44,
        borderRadius: 22,
    },
    kind: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 15, borderRadius: 18 },
    sheet: { borderRadius: 18, padding: 14, gap: 10, overflow: 'hidden' },
});
