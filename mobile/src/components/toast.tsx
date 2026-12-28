import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Txt } from '@/components/ui';
import { reason } from '@/lib/api';
import { float, useColors } from '@/lib/theme';

interface Notice {
    text: string;
    action?: { label: string; onPress: () => void };
}

/** A window over the page covers the words of the page, so the newest place shows them. */
const places: ((notice: Notice) => void)[] = [];

export const toast = (text: string, action?: Notice['action']) => places.at(-1)?.({ text, action });

/** Does the work and tells the person when it did not go through. */
export async function attempt(work: Promise<unknown>) {
    try {
        await work;

        return true;
    } catch (error) {
        toast(reason(error));

        return false;
    }
}

export function Toasts() {
    const colors = useColors();
    const { top } = useSafeAreaInsets();
    const [notice, setNotice] = useState<Notice>();

    useEffect(() => {
        places.push(setNotice);

        return () => void places.splice(places.indexOf(setNotice), 1);
    }, []);
    useEffect(() => {
        const timer = notice && setTimeout(() => setNotice(undefined), notice.action ? 6000 : 4000);

        return () => clearTimeout(timer);
    }, [notice]);

    if (!notice) {
        return null;
    }

    return (
        <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { alignItems: 'center', paddingTop: top + 8 }]}>
            <View accessibilityLiveRegion="polite" style={[styles.toast, float, { backgroundColor: colors.primary }]}>
                <Txt size="small" tone="onPrimary" style={{ flexShrink: 1 }}>
                    {notice.text}
                </Txt>
                {notice.action && (
                    <Txt
                        size="small"
                        weight="bold"
                        tone="onPrimary"
                        accessibilityRole="button"
                        style={{ padding: 6 }}
                        onPress={() => {
                            notice.action?.onPress();
                            setNotice(undefined);
                        }}
                    >
                        {notice.action.label}
                    </Txt>
                )}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    toast: {
        maxWidth: 480,
        marginHorizontal: 16,
        paddingHorizontal: 18,
        paddingVertical: 12,
        borderRadius: 22,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
    },
});
