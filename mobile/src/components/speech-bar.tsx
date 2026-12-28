import { PauseIcon, PlayIcon, RotateCcwIcon, RotateCwIcon, XIcon } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { IconButton, Slider, Txt } from '@/components/ui';
import { t } from '@/lib/i18n';
import { clockText, num } from '@/lib/numbers';
import { player, STEP, useSpeech } from '@/lib/player';
import { float, useColors } from '@/lib/theme';

/** Stays over the field for a question while an answer is read aloud. */
export function SpeechBar() {
    const colors = useColors();
    const speech = useSpeech();
    const [held, setHeld] = useState<number>();

    useEffect(() => player.close, []);

    if (!speech) {
        return null;
    }
    const { playing, loading, at, whole, speed } = speech;
    const place = held ?? Math.min(at, whole);

    return (
        <View accessibilityLabel={t('Reading aloud')} style={[styles.bar, float, { backgroundColor: colors.card }]}>
            <IconButton
                icon={RotateCcwIcon}
                tone="muted"
                label={t('Back :count seconds', { count: STEP })}
                onPress={() => player.skip(-STEP)}
            />
            <IconButton
                icon={playing ? PauseIcon : PlayIcon}
                tone="onPrimary"
                busy={playing && loading}
                label={playing ? t('Pause') : t('Play')}
                style={{ backgroundColor: colors.primary }}
                onPress={player.toggle}
            />
            <IconButton
                icon={RotateCwIcon}
                tone="muted"
                label={t('Forward :count seconds', { count: STEP })}
                onPress={() => player.skip(STEP)}
            />
            <Txt size="tiny" tone="muted" style={styles.time}>
                {clockText(Math.floor(place))}
            </Txt>
            <View style={{ flex: 1 }}>
                <Slider
                    label={t('Place in the recording')}
                    shown={clockText(place)}
                    value={place}
                    min={0}
                    max={whole}
                    step={STEP}
                    onChange={setHeld}
                    onEnd={(to) => {
                        player.seek(to);
                        setHeld(undefined);
                    }}
                />
            </View>
            <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('Speed :speed', { speed: num(speed, 2) })}
                style={styles.speed}
                onPress={player.faster}
            >
                <Txt size="small" weight="medium" tone="muted">{`${num(speed, 2)}×`}</Txt>
            </Pressable>
            <IconButton icon={XIcon} tone="muted" label={t('Close')} onPress={player.close} />
        </View>
    );
}

const styles = StyleSheet.create({
    bar: { flexDirection: 'row', alignItems: 'center', gap: 2, marginBottom: 8, padding: 5, borderRadius: 27 },
    time: { minWidth: 38, marginRight: 14, textAlign: 'right', fontVariant: ['tabular-nums'] },
    speed: { minWidth: 48, minHeight: 44, marginLeft: 8, alignItems: 'center', justifyContent: 'center' },
});
