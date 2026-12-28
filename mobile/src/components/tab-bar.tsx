import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useRouter } from 'expo-router';
import { LibraryIcon, MessageSquareIcon, PlusIcon, RepeatIcon } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { NewsDot } from '@/components/bell';
import { IconButton, Txt } from '@/components/ui';
import { t } from '@/lib/i18n';
import { useNews } from '@/lib/session';
import { float, useColors } from '@/lib/theme';

const TABS = [
    { icon: MessageSquareIcon, title: () => t('Chats'), news: '/c/' },
    { icon: RepeatIcon, title: () => t('Tasks'), news: '/loops/' },
    { icon: LibraryIcon, title: () => t('Library'), news: undefined },
] as const;

/** The room lists leave under themselves for the bar that floats over them. */
export const BAR_ROOM = 104;

export function TabBar({ state, navigateToTab }: BottomTabBarProps) {
    const colors = useColors();
    const router = useRouter();
    const { bottom } = useSafeAreaInsets();
    const { about } = useNews();

    return (
        <View pointerEvents="box-none" style={[styles.place, { bottom: Math.max(bottom, 12) }]}>
            <View accessibilityRole="tablist" style={[styles.bar, float, { backgroundColor: colors.card }]}>
                {TABS.map(({ icon: Icon, title, news }, index) => {
                    const on = state.index === index;

                    return (
                        <Pressable
                            key={news ?? 'library'}
                            accessibilityRole="tab"
                            accessibilityState={{ selected: on }}
                            accessibilityLabel={title()}
                            style={[styles.tab, on && { backgroundColor: colors.fill }]}
                            onPress={() => navigateToTab(state.routes[index].key)}
                        >
                            <View>
                                <Icon size={21} color={on ? colors.text : colors.muted} />
                                {!on && news && about(news) && (
                                    <View style={styles.dot}>
                                        <NewsDot />
                                    </View>
                                )}
                            </View>
                            <Txt
                                size="tiny"
                                weight="medium"
                                tone={on ? 'text' : 'muted'}
                                numberOfLines={1}
                                style={styles.name}
                            >
                                {title()}
                            </Txt>
                        </Pressable>
                    );
                })}
            </View>
            <IconButton
                icon={PlusIcon}
                tone="onPrimary"
                label={t('New chat')}
                style={[styles.plus, float, { backgroundColor: colors.primary }]}
                onPress={() => router.navigate('/new')}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    place: {
        position: 'absolute',
        left: 14,
        right: 14,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 10,
    },
    bar: { flex: 1, maxWidth: 440, flexDirection: 'row', padding: 5, borderRadius: 32 },
    tab: { flex: 1, height: 54, alignItems: 'center', justifyContent: 'center', borderRadius: 27 },
    name: { fontSize: 11, lineHeight: 15, marginTop: 1 },
    dot: { position: 'absolute', top: -1, right: -5 },
    plus: { width: 58, height: 58, borderRadius: 29 },
});
