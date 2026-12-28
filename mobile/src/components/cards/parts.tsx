import * as Clipboard from 'expo-clipboard';
import { CheckIcon, MinusIcon, PlusIcon, StarIcon } from 'lucide-react-native';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import {
    Linking,
    Pressable,
    ScrollView,
    StyleSheet,
    TextInput,
    View,
    type StyleProp,
    type TextInputProps,
    type ViewStyle,
} from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { IconButton, Txt, type TxtProps } from '@/components/ui';
import { num } from '@/lib/numbers';
import { useKept } from '@/lib/storage';
import { FONTS, useColors, useSeries, type Colors } from '@/lib/theme';

/** What a person ticks on a card is kept under this name. */
export const CardId = createContext('');

export const useCardState = <T,>(initial: T) => useKept(`card:${useContext(CardId)}`, initial);

/** The time now, told again every so often. */
export function useNow(every: number, on = true) {
    const [now, setNow] = useState(Date.now);

    useEffect(() => {
        if (!on) {
            return;
        }
        const tell = () => setNow(Date.now());
        const first = setTimeout(tell);
        const timer = setInterval(tell, every);

        return () => {
            clearTimeout(first);
            clearInterval(timer);
        };
    }, [every, on]);

    return now;
}

export function useCopy() {
    const [copied, setCopied] = useState<string>();

    return [
        copied,
        async (text: string) => {
            await Clipboard.setStringAsync(text);
            setCopied(text);
            setTimeout(() => setCopied(undefined), 1500);
        },
    ] as const;
}

export const visit = (link: string) => {
    if (/^(https?|mailto):/i.test(link)) {
        void Linking.openURL(link).catch(() => undefined);
    }
};

export const mapOf = (address: string) =>
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;

const TABULAR = { fontVariant: ['tabular-nums' as const] };

/** Numbers that do not jump when they change. */
export const Num = ({ style, ...rest }: TxtProps) => <Txt {...rest} style={[TABULAR, style]} />;

export const Big = ({ style, size = 34, ...rest }: Omit<TxtProps, 'size'> & { size?: number }) => (
    <Txt
        weight="bold"
        {...rest}
        style={[TABULAR, { fontSize: size, lineHeight: Math.round(size * 1.18), letterSpacing: -size / 32 }, style]}
    />
);

export function Shell({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
    const colors = useColors();

    return (
        <View style={[styles.shell, { backgroundColor: colors.card, borderColor: colors.line }, style]}>
            {children}
        </View>
    );
}

export function Head({ title, note, children }: { title: string; note?: ReactNode; children?: ReactNode }) {
    return (
        <View style={styles.head}>
            <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 150 }}>
                <Txt weight="bold" accessibilityRole="header">
                    {title}
                </Txt>
                {note ? (
                    <Txt size="small" tone="muted">
                        {note}
                    </Txt>
                ) : null}
            </View>
            {children}
        </View>
    );
}

export function Part({ line, children, style }: { line?: boolean; children: ReactNode; style?: StyleProp<ViewStyle> }) {
    const { line: color } = useColors();

    return (
        <View
            style={[
                { paddingHorizontal: 18, paddingVertical: 12 },
                line && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: color },
                style,
            ]}
        >
            {children}
        </View>
    );
}

export function Note({ children }: { children: ReactNode }) {
    return (
        <Part line>
            <Txt size="small" tone="muted">
                {children}
            </Txt>
        </Part>
    );
}

export function List<T>({ items, children }: { items: T[]; children: (item: T, index: number) => ReactNode }) {
    const colors = useColors();

    return (
        <View style={{ paddingHorizontal: 18, paddingBottom: 6 }}>
            {items.map((item, index) => (
                <View
                    key={index}
                    style={index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.line }}
                >
                    {children(item, index)}
                </View>
            ))}
        </View>
    );
}

export function Link({ to, children, ...rest }: { to: string; children: string } & TxtProps) {
    return (
        <Txt size="small" tone="brand" {...rest} accessibilityRole="link" onPress={() => visit(to)}>
            {children}
        </Txt>
    );
}

interface SegmentsProps<Value extends string> {
    label: string;
    value: Value;
    options: readonly (readonly [Value, string])[];
    onChange: (value: Value) => void;
}

/** A few choices side by side, one of them taken. */
export function Segments<Value extends string>({ label, value, options, onChange }: SegmentsProps<Value>) {
    const colors = useColors();

    return (
        <View style={{ flexDirection: 'row', maxWidth: '100%' }}>
            <ScrollView
                horizontal
                accessibilityLabel={label}
                showsHorizontalScrollIndicator={false}
                style={{ flexGrow: 0, borderRadius: 12, backgroundColor: colors.fill }}
                contentContainerStyle={{ padding: 3 }}
            >
                {options.map(([key, name]) => (
                    <Pressable
                        key={key}
                        accessibilityRole="button"
                        accessibilityState={{ selected: key === value }}
                        hitSlop={{ top: 5, bottom: 5 }}
                        style={[styles.segment, key === value && { backgroundColor: colors.card }]}
                        onPress={() => onChange(key)}
                    >
                        <Txt size="small" weight="medium" tone={key === value ? 'text' : 'muted'}>
                            {name}
                        </Txt>
                    </Pressable>
                ))}
            </ScrollView>
        </View>
    );
}

interface StepperProps {
    label: string;
    value: number;
    min?: number;
    max?: number;
    onChange: (value: number) => void;
    children?: string;
}

export function Stepper({ label, value, min = 1, max = 99, onChange, children }: StepperProps) {
    return (
        <View style={[styles.stepper, { backgroundColor: useColors().fill }]}>
            <IconButton
                small
                icon={MinusIcon}
                label={`${label} −1`}
                disabled={value <= min}
                onPress={() => onChange(value - 1)}
            />
            <Num size="small" weight="medium" style={{ minWidth: 28, textAlign: 'center' }}>
                {children ?? value}
            </Num>
            <IconButton
                small
                icon={PlusIcon}
                label={`${label} +1`}
                disabled={value >= max}
                onPress={() => onChange(value + 1)}
            />
        </View>
    );
}

interface SlideProps {
    label: string;
    shown: string;
    value: number;
    min: number;
    max: number;
    step: number;
    onChange: (value: number) => void;
}

export function Slide({ label, shown, value, min, max, step, onChange }: SlideProps) {
    const colors = useColors();
    const wide = useRef(1);
    const share = Math.max(0, Math.min(1, (value - min) / (max - min)));
    const set = (next: number) => {
        const rounded = min + Math.round((next - min) / step) * step;
        onChange(Number(Math.max(min, Math.min(max, rounded)).toFixed(4)));
    };
    const point = (x: number) => set(min + (x / wide.current) * (max - min));

    return (
        <View>
            <View style={styles.between}>
                <Txt size="small" tone="muted" style={{ flexShrink: 1 }}>
                    {label}
                </Txt>
                <Num size="small" weight="medium">
                    {shown}
                </Num>
            </View>
            <View
                accessible
                accessibilityRole="adjustable"
                accessibilityLabel={label}
                accessibilityValue={{ text: shown }}
                accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
                onAccessibilityAction={({ nativeEvent }) =>
                    set(value + (nativeEvent.actionName === 'increment' ? step : -step))
                }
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
            >
                <View pointerEvents="none" style={[styles.track, { backgroundColor: colors.edge }]}>
                    <View
                        style={{ width: `${share * 100}%`, height: 6, borderRadius: 3, backgroundColor: colors.brand }}
                    />
                </View>
                <View
                    pointerEvents="none"
                    style={[
                        styles.knob,
                        { left: `${share * 100}%`, backgroundColor: colors.card, borderColor: colors.brand },
                    ]}
                />
            </View>
        </View>
    );
}

export function Tick({ done, onChange, children }: { done: boolean; onChange: () => void; children: ReactNode }) {
    const colors = useColors();

    return (
        <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: done }}
            style={{ minHeight: 44, flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 11 }}
            onPress={onChange}
        >
            <View
                style={[
                    styles.box,
                    {
                        borderColor: done ? colors.brand : colors.edge,
                        backgroundColor: done ? colors.brand : undefined,
                    },
                ]}
            >
                {done && <CheckIcon size={14} strokeWidth={3} color={colors.onBrand} />}
            </View>
            <View style={{ flex: 1, opacity: done ? 0.55 : 1 }}>{children}</View>
        </Pressable>
    );
}

interface RingProps {
    parts: { share: number; color: string }[];
    size?: number;
    thickness?: number;
    /** The part that stands out while others are pale. */
    active?: number;
    children?: ReactNode;
}

/** A circle filled clockwise from the top. */
export function Ring({ parts, size = 132, thickness = 12, active, children }: RingProps) {
    const colors = useColors();
    const radius = (size - thickness) / 2;
    const around = 2 * Math.PI * radius;
    const gap = parts.filter((part) => part.share > 0).length > 1 ? 2 : 0;
    const circle = { cx: size / 2, cy: size / 2, r: radius, fill: 'none', strokeWidth: thickness };
    const starts = parts.map((_, index) => parts.slice(0, index).reduce((sum, part) => sum + part.share, 0));

    return (
        <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
            <Svg
                width={size}
                height={size}
                style={[StyleSheet.absoluteFill, { transform: [{ rotate: '-90deg' }] }]}
                accessible={false}
            >
                <Circle {...circle} stroke={colors.fill} />
                {parts.map((part, index) => {
                    const length = Math.max(0, Math.min(1, part.share) * around - gap);

                    return (
                        length > 0 && (
                            <Circle
                                key={index}
                                {...circle}
                                stroke={part.color}
                                strokeDasharray={[length, around]}
                                strokeDashoffset={-starts[index] * around}
                                opacity={active === undefined || active === index ? 1 : 0.3}
                            />
                        )
                    );
                })}
            </Svg>
            {children}
        </View>
    );
}

export function Stars({ rating }: { rating: number }) {
    const color = useSeries()[3];

    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <StarIcon size={13} color={color} fill={color} />
            <Num size="small">{num(rating, 1)}</Num>
        </View>
    );
}

export function Progress({ share, label }: { share: number; label: string }) {
    const colors = useColors();

    return (
        <View
            accessibilityRole="progressbar"
            accessibilityLabel={label}
            accessibilityValue={{ min: 0, max: 100, now: Math.round(share * 100) }}
            style={{
                height: 6,
                marginHorizontal: 18,
                borderRadius: 3,
                overflow: 'hidden',
                backgroundColor: colors.fill,
            }}
        >
            <View style={{ height: 6, borderRadius: 3, width: `${share * 100}%`, backgroundColor: colors.brand }} />
        </View>
    );
}

export function Field({ style, ...rest }: TextInputProps) {
    const colors = useColors();

    return (
        <TextInput
            placeholderTextColor={colors.muted}
            selectionColor={colors.brand}
            {...rest}
            style={[styles.field, { color: colors.text, borderColor: colors.edge }, style]}
        />
    );
}

export function Dot({ color }: { color: keyof Colors | (string & {}) }) {
    const colors = useColors();

    return (
        <View
            style={{
                width: 10,
                height: 10,
                borderRadius: 5,
                backgroundColor: color in colors ? colors[color as keyof Colors] : color,
            }}
        />
    );
}

export const styles = StyleSheet.create({
    shell: {
        width: '100%',
        maxWidth: 576,
        borderRadius: 20,
        borderWidth: StyleSheet.hairlineWidth,
        overflow: 'hidden',
    },
    head: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        columnGap: 14,
        rowGap: 8,
        paddingHorizontal: 18,
        paddingTop: 16,
        paddingBottom: 12,
    },
    segment: { minHeight: 32, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 9 },
    stepper: { flexDirection: 'row', alignItems: 'center', borderRadius: 18 },
    between: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    track: { height: 6, borderRadius: 3 },
    knob: { position: 'absolute', width: 22, height: 22, marginLeft: -11, borderRadius: 11, borderWidth: 2 },
    box: {
        width: 20,
        height: 20,
        marginTop: 1.5,
        borderRadius: 6,
        borderWidth: 1.5,
        alignItems: 'center',
        justifyContent: 'center',
    },
    field: {
        minHeight: 46,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 12,
        borderWidth: 1,
        fontFamily: FONTS.normal,
        fontSize: 16,
    },
});
