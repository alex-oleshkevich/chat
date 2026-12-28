import { useGlobalSearchParams, usePathname, useRouter } from 'expo-router';
import { LibraryIcon, PlusIcon, RepeatIcon, StarIcon } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Bell, NewsDot } from '@/components/bell';
import { ChatList } from '@/components/chat-list';
import { IconButton, Txt } from '@/components/ui';
import { t } from '@/lib/i18n';
import { useNews, type Me } from '@/lib/session';
import { useColors } from '@/lib/theme';

const SECTIONS = [
    { path: '/loops', icon: RepeatIcon, name: () => t('Tasks') },
    { path: '/library', icon: LibraryIcon, name: () => t('Library') },
    { path: '/library', starred: true, icon: StarIcon, name: () => t('Favorites') },
] as const;

export function Sidebar({ me }: { me: Me }) {
    const colors = useColors();
    const router = useRouter();
    const path = usePathname();
    const { uid, starred } = useGlobalSearchParams<{ uid?: string; starred?: string }>();
    const { top, bottom } = useSafeAreaInsets();
    const { about } = useNews();

    return (
        <View style={[styles.side, { paddingTop: top + 12, borderRightColor: colors.line }]}>
            <View style={styles.head}>
                <Txt weight="medium" numberOfLines={1} style={{ flex: 1 }}>
                    {me.workspace.name}
                </Txt>
                <Bell />
                <IconButton
                    icon={PlusIcon}
                    tone="onPrimary"
                    label={t('New chat')}
                    style={{ backgroundColor: colors.primary }}
                    onPress={() => router.navigate('/new')}
                />
            </View>
            <View style={{ paddingHorizontal: 8, paddingBottom: 12 }}>
                {SECTIONS.map((section) => {
                    const { path: place, icon: Icon, name } = section;
                    const favorites = 'starred' in section;
                    const on = path === place && (place !== '/library' || (starred === 'true') === favorites);

                    return (
                        <Pressable
                            key={name()}
                            accessibilityRole="button"
                            accessibilityState={{ selected: on }}
                            style={({ pressed }) => [styles.place, (pressed || on) && { backgroundColor: colors.fill }]}
                            onPress={() =>
                                place === '/library'
                                    ? router.navigate({
                                          pathname: place,
                                          params: { starred: favorites ? 'true' : 'false' },
                                      })
                                    : router.navigate(place)
                            }
                        >
                            <Icon size={18} color={colors.muted} />
                            <Txt weight={on ? 'medium' : 'normal'} style={{ flex: 1 }}>
                                {name()}
                            </Txt>
                            {place === '/loops' && about('/loops/') && <NewsDot />}
                        </Pressable>
                    );
                })}
            </View>
            <ChatList current={path.startsWith('/c/') ? uid : undefined} />
            <Pressable
                accessibilityRole="button"
                style={[styles.me, { paddingBottom: bottom + 12, borderTopColor: colors.line }]}
                onPress={() => router.navigate('/account')}
            >
                <Face name={me.user.name} />
                <Txt weight="medium" numberOfLines={1} style={{ flex: 1 }}>
                    {me.user.name}
                </Txt>
                {!me.plan.own_keys && (
                    <Txt
                        size="small"
                        weight={me.plan.percent >= 80 ? 'medium' : 'normal'}
                        tone={me.plan.percent >= 80 ? 'attn' : 'muted'}
                        accessibilityLabel={t(':percent % of the plan is used', { percent: me.plan.percent })}
                    >
                        {`${me.plan.percent} %`}
                    </Txt>
                )}
            </Pressable>
        </View>
    );
}

export function Face({ name }: { name: string }) {
    return (
        <View style={[styles.face, { backgroundColor: useColors().brandSoft }]}>
            <Txt size="small" weight="bold" tone="brand">
                {name.charAt(0).toUpperCase()}
            </Txt>
        </View>
    );
}

const styles = StyleSheet.create({
    side: { width: 300, borderRightWidth: StyleSheet.hairlineWidth },
    head: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingBottom: 10 },
    place: {
        minHeight: 44,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: 12,
        borderRadius: 12,
    },
    me: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingHorizontal: 16,
        paddingTop: 12,
        borderTopWidth: StyleSheet.hairlineWidth,
    },
    face: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
});
