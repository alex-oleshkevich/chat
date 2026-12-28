import { CheckIcon, CopyIcon, MailIcon } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { Cards } from '@/components/cards/types';
import { Button, Txt } from '@/components/ui';
import { t } from '@/lib/i18n';
import { FONTS } from '@/lib/theme';

import { Field, Head, Part, Segments, Shell, useCardState, useCopy, visit } from './parts';

function brightness(hex: string) {
    const [red, green, blue] = [1, 3, 5].map((at) => {
        const part = parseInt(hex.slice(at, at + 2), 16) / 255;

        return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
    });

    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** Black or white, whichever is easier to read on this color. */
const inkOn = (hex: string) => (brightness(hex) > 0.179 ? '#000000' : '#ffffff');

export function Palette({ title, colors }: Cards['palette']) {
    const [copied, copy] = useCopy();
    const css = colors.map((color, index) => `--color-${index + 1}: ${color.hex}; /* ${color.name} */`).join('\n');

    return (
        <Shell>
            <Head title={title} note={t('Press a color to copy it')}>
                <Button small kind="plain" icon={copied === css ? CheckIcon : CopyIcon} onPress={() => void copy(css)}>
                    {copied === css ? t('Copied') : t('Copy for CSS')}
                </Button>
            </Head>
            {colors.map((color) => (
                <Pressable
                    key={color.hex + color.name}
                    accessibilityRole="button"
                    style={({ pressed }) => [styles.color, { backgroundColor: color.hex, opacity: pressed ? 0.85 : 1 }]}
                    onPress={() => void copy(color.hex)}
                >
                    <Txt weight="medium" numberOfLines={1} style={{ flex: 1, color: inkOn(color.hex) }}>
                        {color.name}
                    </Txt>
                    <Txt size="small" style={{ color: inkOn(color.hex), fontFamily: FONTS.mono }}>
                        {copied === color.hex ? t('Copied') : color.hex}
                    </Txt>
                </Pressable>
            ))}
        </Shell>
    );
}

export function Letter({ title, to, versions }: Cards['letter']) {
    const [chosen, setChosen] = useState(0);
    const [edited, setEdited] = useCardState<Record<number, { subject: string; text: string }>>({});
    const [copied, copy] = useCopy();
    const letter = edited[chosen] ?? { subject: versions[chosen].subject ?? '', text: versions[chosen].text };
    const write = (change: Partial<typeof letter>) => setEdited({ ...edited, [chosen]: { ...letter, ...change } });
    const address = to?.includes('@') ? to : '';
    const mail = `mailto:${encodeURIComponent(address)}?subject=${encodeURIComponent(letter.subject)}&body=${encodeURIComponent(letter.text)}`;

    return (
        <Shell>
            <Head title={title} note={to && t('To: :name', { name: to })} />
            <View style={{ gap: 10, paddingHorizontal: 18, paddingBottom: 16 }}>
                {versions.length > 1 && (
                    <Segments
                        label={t('Tone')}
                        value={String(chosen)}
                        options={versions.map((version, index) => [String(index), version.name] as const)}
                        onChange={(index) => setChosen(Number(index))}
                    />
                )}
                {versions[chosen].subject !== null && (
                    <Field
                        accessibilityLabel={t('Subject')}
                        placeholder={t('Subject')}
                        value={letter.subject}
                        onChangeText={(subject) => write({ subject })}
                    />
                )}
                <Field
                    multiline
                    accessibilityLabel={t('Text')}
                    style={{ minHeight: 128, maxHeight: 380, lineHeight: 23, textAlignVertical: 'top' }}
                    value={letter.text}
                    onChangeText={(text) => write({ text })}
                />
            </View>
            <Part line style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                <Button
                    small
                    icon={copied === letter.text ? CheckIcon : CopyIcon}
                    onPress={() => void copy(letter.text)}
                >
                    {copied === letter.text ? t('Copied') : t('Copy')}
                </Button>
                <Button small kind="plain" icon={MailIcon} onPress={() => visit(mail)}>
                    {t('Open in the mail')}
                </Button>
            </Part>
        </Shell>
    );
}

const styles = StyleSheet.create({
    color: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 18 },
});
