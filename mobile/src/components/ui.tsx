import type { LucideIcon } from 'lucide-react-native';
import type { ReactNode } from 'react';
import {
    ActivityIndicator,
    Modal,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    View,
    type PressableProps,
    type StyleProp,
    type TextProps,
    type ViewStyle,
} from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Toasts } from '@/components/toast';
import { t } from '@/lib/i18n';
import { float, FONTS, useColors, type Colors } from '@/lib/theme';

const SIZES = {
    display: [30, 36],
    title: [20, 26],
    body: [16, 23],
    small: [14, 19],
    tiny: [12.5, 17],
} as const;

export interface TxtProps extends TextProps {
    size?: keyof typeof SIZES;
    weight?: keyof typeof FONTS;
    tone?: keyof Colors;
}

export function Txt({ size = 'body', weight = 'normal', tone = 'text', style, ...rest }: TxtProps) {
    const colors = useColors();
    const [fontSize, lineHeight] = SIZES[size];

    return (
        <Text
            {...rest}
            style={[
                { color: colors[tone], fontFamily: FONTS[weight], fontSize, lineHeight },
                size === 'display' && { letterSpacing: -0.8 },
                size === 'title' && { letterSpacing: -0.4 },
                style,
            ]}
        />
    );
}

interface IconButtonProps extends Omit<PressableProps, 'style'> {
    icon: LucideIcon;
    label: string;
    tone?: keyof Colors;
    /** Stands on its own white circle, over the page. */
    raised?: boolean;
    small?: boolean;
    busy?: boolean;
    style?: StyleProp<ViewStyle>;
}

export function IconButton({
    icon: Icon,
    label,
    tone,
    raised,
    small,
    busy,
    style,
    disabled,
    ...rest
}: IconButtonProps) {
    const colors = useColors();
    const side = small ? 36 : 44;
    const color = colors[tone ?? (small ? 'muted' : 'text')];

    return (
        <Pressable
            {...rest}
            accessibilityRole="button"
            accessibilityLabel={label}
            disabled={disabled || busy}
            hitSlop={small ? 4 : 0}
            style={({ pressed }) => [
                styles.center,
                { width: side, height: side, borderRadius: side / 2, opacity: disabled ? 0.35 : 1 },
                raised && [{ backgroundColor: colors.card }, float],
                pressed && { backgroundColor: colors.fill },
                style,
            ]}
        >
            {busy ? <ActivityIndicator size="small" color={color} /> : <Icon size={small ? 18 : 21} color={color} />}
        </Pressable>
    );
}

interface ButtonProps extends Omit<PressableProps, 'style' | 'children'> {
    children: string;
    icon?: LucideIcon;
    kind?: 'primary' | 'plain' | 'danger';
    small?: boolean;
    busy?: boolean;
    style?: StyleProp<ViewStyle>;
}

export function Button({ children, icon: Icon, kind = 'primary', small, busy, style, disabled, ...rest }: ButtonProps) {
    const colors = useColors();
    const [back, front] = {
        primary: [colors.primary, colors.onPrimary],
        plain: [colors.fill, colors.text],
        danger: [colors.badSoft, colors.bad],
    }[kind];

    return (
        <Pressable
            {...rest}
            accessibilityRole="button"
            disabled={disabled || busy}
            style={({ pressed }) => [
                styles.button,
                small ? styles.buttonSmall : null,
                { backgroundColor: back, opacity: disabled || busy ? 0.5 : pressed ? 0.8 : 1 },
                style,
            ]}
        >
            {busy ? <ActivityIndicator size="small" color={front} /> : Icon && <Icon size={17} color={front} />}
            <Txt
                size={small ? 'small' : 'body'}
                weight="medium"
                numberOfLines={1}
                style={{ color: front, flexShrink: 1 }}
            >
                {children}
            </Txt>
        </Pressable>
    );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
    return <View style={[styles.card, { backgroundColor: useColors().card }, style]}>{children}</View>;
}

export function Line({ inset = 16 }: { inset?: number }) {
    return <View style={{ height: StyleSheet.hairlineWidth, marginLeft: inset, backgroundColor: useColors().line }} />;
}

interface RowProps extends Omit<PressableProps, 'style' | 'children'> {
    icon?: LucideIcon;
    title: ReactNode;
    detail?: ReactNode;
    tone?: keyof Colors;
    end?: ReactNode;
}

export function Row({ icon: Icon, title, detail, tone = 'text', end, ...rest }: RowProps) {
    const colors = useColors();

    return (
        <Pressable
            accessibilityRole="button"
            {...rest}
            style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.fill }]}
        >
            {Icon && <Icon size={19} color={colors[tone]} />}
            <View style={{ flex: 1 }}>
                <Txt tone={tone} numberOfLines={2}>
                    {title}
                </Txt>
                {detail ? (
                    <Txt size="small" tone="muted" numberOfLines={2}>
                        {detail}
                    </Txt>
                ) : null}
            </View>
            {end}
        </Pressable>
    );
}

const PILLS = {
    quiet: ['fill', 'muted'],
    brand: ['brandSoft', 'brand'],
    attn: ['attnSoft', 'attn'],
    bad: ['badSoft', 'bad'],
} as const;

export function Pill({ tone = 'quiet', children }: { tone?: keyof typeof PILLS; children: string }) {
    const [back, front] = PILLS[tone];

    return (
        <View style={[styles.pill, { backgroundColor: useColors()[back] }]}>
            <Txt size="tiny" weight="medium" tone={front} numberOfLines={1}>
                {children}
            </Txt>
        </View>
    );
}

interface NothingProps {
    icon: LucideIcon;
    title: string;
    children?: string;
    action?: ReactNode;
}

export function Nothing({ icon: Icon, title, children, action }: NothingProps) {
    return (
        <View style={styles.nothing}>
            <Icon size={30} color={useColors().muted} />
            <Txt size="title" weight="bold" style={styles.centered}>
                {title}
            </Txt>
            {children && (
                <Txt tone="muted" style={styles.centered}>
                    {children}
                </Txt>
            )}
            {action}
        </View>
    );
}

export function Waiting() {
    return (
        <View style={[styles.center, { flex: 1, minHeight: 160 }]}>
            <ActivityIndicator color={useColors().muted} />
        </View>
    );
}

interface SheetProps {
    open: boolean;
    title: string;
    onClose: () => void;
    children: ReactNode;
    /** Stands beside the title. */
    end?: ReactNode;
    /** Stays under the text that scrolls. */
    footer?: ReactNode;
}

/** Comes from below on a phone and stands in the middle of a tablet. */
export function Sheet({ open, title, onClose, children, end, footer }: SheetProps) {
    const colors = useColors();
    const { bottom } = useSafeAreaInsets();

    return (
        <Modal
            visible={open}
            transparent
            statusBarTranslucent
            navigationBarTranslucent
            animationType="fade"
            onRequestClose={onClose}
        >
            <KeyboardAvoidingView
                behavior="padding"
                style={{ flex: 1, justifyContent: 'flex-end', alignItems: 'center' }}
            >
                <Pressable
                    accessibilityLabel={t('Close')}
                    style={[StyleSheet.absoluteFill, { backgroundColor: colors.shade }]}
                    onPress={onClose}
                />
                <View
                    accessibilityViewIsModal
                    style={[styles.sheet, { backgroundColor: colors.canvas, paddingBottom: bottom + 12 }]}
                >
                    <View style={[styles.grip, { backgroundColor: colors.brandMid }]} />
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 }}>
                        <Txt
                            size="title"
                            weight="bold"
                            accessibilityRole="header"
                            numberOfLines={2}
                            style={{ flex: 1 }}
                        >
                            {title}
                        </Txt>
                        {end}
                    </View>
                    <ScrollView
                        keyboardShouldPersistTaps="handled"
                        style={{ flexGrow: 0 }}
                        contentContainerStyle={{ gap: 12 }}
                    >
                        {children}
                    </ScrollView>
                    {footer && <View style={{ paddingTop: 12, gap: 8 }}>{footer}</View>}
                </View>
                <Toasts />
            </KeyboardAvoidingView>
        </Modal>
    );
}

const styles = StyleSheet.create({
    center: { alignItems: 'center', justifyContent: 'center' },
    centered: { textAlign: 'center' },
    button: {
        minHeight: 48,
        paddingHorizontal: 20,
        borderRadius: 24,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
    },
    buttonSmall: { minHeight: 38, paddingHorizontal: 14 },
    card: { borderRadius: 20, overflow: 'hidden' },
    row: {
        minHeight: 52,
        paddingHorizontal: 16,
        paddingVertical: 10,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 13,
    },
    pill: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 10, alignSelf: 'flex-start' },
    nothing: {
        alignItems: 'center',
        gap: 10,
        paddingHorizontal: 32,
        paddingVertical: 64,
        maxWidth: 440,
        alignSelf: 'center',
    },
    sheet: {
        width: '100%',
        maxWidth: 560,
        maxHeight: '88%',
        borderTopLeftRadius: 28,
        borderTopRightRadius: 28,
        paddingHorizontal: 16,
    },
    grip: { width: 38, height: 5, borderRadius: 3, alignSelf: 'center', marginTop: 8, marginBottom: 14, opacity: 0.6 },
});
