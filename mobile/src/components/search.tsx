import { SearchIcon, XIcon } from 'lucide-react-native';
import { StyleSheet, Text, TextInput, View, type StyleProp, type ViewStyle } from 'react-native';

import { IconButton } from '@/components/ui';
import { t } from '@/lib/i18n';
import { FONTS, useColors } from '@/lib/theme';

interface SearchFieldProps {
    value: string;
    label: string;
    onChange: (text: string) => void;
    style?: StyleProp<ViewStyle>;
}

export function SearchField({ value, label, onChange, style }: SearchFieldProps) {
    const colors = useColors();

    return (
        <View style={[styles.field, { backgroundColor: colors.card }, style]}>
            <SearchIcon size={18} color={colors.muted} />
            <TextInput
                value={value}
                placeholder={label}
                placeholderTextColor={colors.muted}
                accessibilityLabel={label}
                selectionColor={colors.brand}
                returnKeyType="search"
                style={[styles.input, { color: colors.text }]}
                onChangeText={onChange}
            />
            {value !== '' && <IconButton small icon={XIcon} label={t('Clear')} onPress={() => onChange('')} />}
        </View>
    );
}

/** The server puts the found words between two control characters. */
export function Marked({ text }: { text: string }) {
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

const styles = StyleSheet.create({
    field: {
        minHeight: 46,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 9,
        paddingLeft: 14,
        paddingRight: 4,
        borderRadius: 14,
    },
    input: { flex: 1, paddingVertical: 10, fontFamily: FONTS.normal, fontSize: 16 },
});
