import { useRouter } from 'expo-router';
import { ChevronLeftIcon } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconButton, Txt } from '@/components/ui';
import { t } from '@/lib/i18n';
import { useWide } from '@/lib/theme';

/** The name of a page in large letters. */
export function PageTitle({ children, end }: { children: string; end?: ReactNode }) {
    const { top } = useSafeAreaInsets();

    return (
        <View style={[styles.page, { minHeight: top + 70, paddingTop: top + 14 }]}>
            <Txt size="display" weight="bold" accessibilityRole="header" numberOfLines={1} style={{ flex: 1 }}>
                {children}
            </Txt>
            {end}
        </View>
    );
}

/** The way back, the name in the middle and what can be done here. */
export function Header({ title, detail, end }: { title: string; detail?: string; end?: ReactNode }) {
    const router = useRouter();
    const wide = useWide();
    const { top } = useSafeAreaInsets();

    return (
        <View style={[styles.header, { paddingTop: top + 6 }]}>
            {wide ? (
                <View style={{ width: 12 }} />
            ) : (
                <IconButton
                    raised
                    icon={ChevronLeftIcon}
                    label={t('Back')}
                    onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
                />
            )}
            <View style={{ flex: 1, alignItems: wide ? 'flex-start' : 'center' }}>
                <Txt weight="medium" accessibilityRole="header" numberOfLines={1}>
                    {title}
                </Txt>
                {detail ? (
                    <Txt size="tiny" tone="muted" numberOfLines={1}>
                        {detail}
                    </Txt>
                ) : null}
            </View>
            {end ?? <View style={{ width: 44 }} />}
        </View>
    );
}

const styles = StyleSheet.create({
    page: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingBottom: 12 },
    header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingBottom: 8 },
});
