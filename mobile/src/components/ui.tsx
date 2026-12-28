import type { LucideIcon } from 'lucide-react-native';
import { useRef, type ReactNode } from 'react';
import {
    ActivityIndicator,
    Modal,
    Pressable,
    ScrollView,
    StyleSheet,
    Switch,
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

interface SegmentsProps<T extends string> {
    label: string;
    value: T;
    options: Record<T, string>;
    onChange: (value: T) => void;
}

/** Two to five kinds of one thing, one of them open. */
export function Segments<T extends string>({ label, value, options, onChange }: SegmentsProps<T>) {
    const colors = useColors();

    return (
        <View
            accessibilityRole="tablist"
            accessibilityLabel={label}
            style={[styles.segments, { backgroundColor: colors.card }]}
        >
            {(Object.entries(options) as [T, string][]).map(([key, name]) => (
                <Pressable
                    key={key}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: key === value }}
                    style={[styles.segment, styles.center, key === value && { backgroundColor: colors.fill }]}
                    onPress={() => onChange(key)}
                >
                    <Txt size="small" weight="medium" tone={key === value ? 'text' : 'muted'} numberOfLines={1}>
                        {name}
                    </Txt>
                </Pressable>
            ))}
        </View>
    );
}

interface ToggleProps {
    label: string;
    value: boolean;
    disabled?: boolean;
    onChange: (value: boolean) => void;
}

export function Toggle({ label, value, disabled, onChange }: ToggleProps) {
    const colors = useColors();

    return (
        <Switch
            value={value}
            disabled={disabled}
            accessibilityLabel={label}
            trackColor={{ true: colors.brand, false: colors.edge }}
            // Without it Android paints the knob with a color of its own.
            thumbColor="#ffffff"
            onValueChange={onChange}
        />
    );
}

interface SliderProps {
    label: string;
    /** The value in words. */
    shown: string;
    value: number;
    min: number;
    max: number;
    /** How far one press of a screen reader goes. */
    step: number;
    onChange: (value: number) => void;
    /** The finger is lifted. */
    onEnd?: (value: number) => void;
}

export function Slider({ label, shown, value, min, max, step, onChange, onEnd }: SliderProps) {
    const colors = useColors();
    const wide = useRef(1);
    const last = useRef(value);
    const share = `${Math.max(0, Math.min(1, (value - min) / (max - min || 1))) * 100}%` as const;
    const set = (next: number) => {
        last.current = Math.max(min, Math.min(max, next));
        onChange(last.current);
    };
    const point = (x: number) => set(min + (x / wide.current) * (max - min));

    return (
        <View
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={label}
            accessibilityValue={{ text: shown }}
            accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
            onAccessibilityAction={({ nativeEvent }) => {
                set(value + (nativeEvent.actionName === 'increment' ? step : -step));
                onEnd?.(last.current);
            }}
            style={{ height: 38, justifyContent: 'center' }}
            onLayout={({ nativeEvent }) => {
                wide.current = nativeEvent.layout.width;
            }}
            onStartShouldSetResponder={() => true}
            onMoveShouldSetResponder={() => true}
            onResponderTerminationRequest={() => false}
            // The yes keeps the chat from moving under the finger.
            onResponderGrant={({ nativeEvent }) => {
                point(nativeEvent.locationX);

                return true;
            }}
            onResponderMove={({ nativeEvent }) => point(nativeEvent.locationX)}
            onResponderRelease={() => onEnd?.(last.current)}
        >
            <View pointerEvents="none" style={[styles.track, { backgroundColor: colors.edge }]}>
                <View style={[styles.track, { width: share, backgroundColor: colors.brand }]} />
            </View>
            <View
                pointerEvents="none"
                style={[styles.knob, { left: share, backgroundColor: colors.card, borderColor: colors.brand }]}
            />
        </View>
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
    /** Stays over what scrolls. */
    head?: ReactNode;
    /** Stays under what scrolls. */
    footer?: ReactNode;
}

/** Comes from below on a phone and stands in the middle of a tablet. */
export function Sheet({ open, title, onClose, children, end, head, footer }: SheetProps) {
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
                    {head && <View style={{ paddingBottom: 12 }}>{head}</View>}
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
    segments: { flexDirection: 'row', padding: 3, borderRadius: 16 },
    segment: { flex: 1, minHeight: 44, paddingHorizontal: 8, borderRadius: 13 },
    track: { height: 6, borderRadius: 3 },
    knob: { position: 'absolute', width: 22, height: 22, marginLeft: -11, borderRadius: 11, borderWidth: 2 },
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
