import { useState } from 'react';
import { Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native';
import Svg, { Polygon, Polyline } from 'react-native-svg';

import { Txt } from '@/components/ui';
import { t } from '@/lib/i18n';
import { float, useColors, useSeries } from '@/lib/theme';

import { Dot, Num, styles as parts } from './parts';
import type { Series } from '@/components/cards/types';

const HEIGHT = 176;

export function ticksOf(low: number, high: number) {
    const rough = (high - low || Math.abs(high) || 1) / 3;
    const power = 10 ** Math.floor(Math.log10(rough));
    const step = [1, 2, 2.5, 5, 10].map((one) => one * power).find((one) => one >= rough) ?? rough;
    const first = Math.floor(low / step);
    const last = Math.ceil(high / step);

    return Array.from({ length: Math.max(2, last - first + 1) }, (_, index) => (first + index) * step);
}

interface PlotProps {
    label: string;
    labels: string[];
    series: Series[];
    look: 'line' | 'area' | 'bar';
    /** Places of the series in the palette, so a hidden one does not repaint the rest. */
    colors?: number[];
    format: (value: number) => string;
    /** For the scale at the side, when it needs fewer words. */
    formatTick?: (value: number) => string;
}

export function Plot({ label, labels, series, look, colors: places, format, formatTick = format }: PlotProps) {
    const colors = useColors();
    const palette = useSeries();
    const [at, setAt] = useState<number>();
    const [width, setWidth] = useState(0);
    const color = (place: number) => palette[places?.[place] ?? place];
    const bars = look === 'bar';
    const all = [...series.flatMap((line) => line.values), ...(look === 'line' ? [] : [0])];
    const ticks = ticksOf(Math.min(...all), Math.max(...all));
    const [bottom, top] = [ticks[0], ticks[ticks.length - 1]];
    const up = (value: number) => ((value - bottom) / (top - bottom)) * HEIGHT;
    const last = labels.length - 1;
    const across = (index: number) => width * (bars ? (index + 0.5) / labels.length : last > 0 ? index / last : 0.5);
    const few = labels.length <= 5;
    const stride = labels.length > 8 ? Math.ceil(labels.length / 5) : 2;
    const marks = few
        ? labels.map((_, index) => index)
        : bars
          ? labels.map((_, index) => index).filter((index) => index % stride === 0)
          : [0, 1, 2].map((place) => Math.round((place * last) / 2));

    function point({ nativeEvent }: GestureResponderEvent) {
        const share = nativeEvent.locationX / (width || 1);
        const index = bars ? Math.floor(share * labels.length) : Math.round(share * last);
        setAt(Math.max(0, Math.min(last, index)));
    }

    const told =
        at === undefined
            ? undefined
            : `${labels[at]}: ${series.map((line) => `${line.name} ${format(line.values[at])}`).join(', ')}`;

    return (
        <View style={{ direction: 'ltr' }}>
            <View style={{ flexDirection: 'row', gap: 10 }}>
                <View
                    accessible
                    accessibilityRole="adjustable"
                    accessibilityLabel={label}
                    accessibilityValue={{ text: told }}
                    accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
                    onAccessibilityAction={({ nativeEvent }) => {
                        const by = nativeEvent.actionName === 'increment' ? 1 : -1;
                        setAt(Math.max(0, Math.min(last, (at ?? last - by) + by)));
                    }}
                    style={{ flex: 1, height: HEIGHT }}
                    onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
                    onStartShouldSetResponder={() => true}
                    onResponderTerminationRequest={() => false}
                    onResponderGrant={point}
                    onResponderMove={point}
                    onResponderRelease={() => setAt(undefined)}
                    onResponderTerminate={() => setAt(undefined)}
                >
                    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                        {ticks.map((tick) => (
                            <View
                                key={tick}
                                style={[
                                    styles.tick,
                                    { bottom: up(tick), backgroundColor: tick === 0 ? colors.edge : colors.line },
                                ]}
                            />
                        ))}
                        {bars ? (
                            <View style={[StyleSheet.absoluteFill, { flexDirection: 'row' }]}>
                                {labels.map((_, index) => (
                                    <View
                                        key={index}
                                        style={[styles.group, { opacity: at === undefined || at === index ? 1 : 0.45 }]}
                                    >
                                        {series.map((line, place) => {
                                            const value = line.values[index];

                                            return (
                                                <View
                                                    key={place}
                                                    style={[
                                                        styles.bar,
                                                        value < 0 ? styles.under : styles.over,
                                                        {
                                                            backgroundColor: color(place),
                                                            height: Math.abs(up(value) - up(0)),
                                                            top: HEIGHT - Math.max(up(value), up(0)),
                                                        },
                                                    ]}
                                                />
                                            );
                                        })}
                                    </View>
                                ))}
                            </View>
                        ) : (
                            width > 0 && (
                                <Svg width={width} height={HEIGHT} style={{ overflow: 'visible' }}>
                                    {series.map((line, place) => {
                                        const path = line.values
                                            .map((value, index) => `${across(index)},${HEIGHT - up(value)}`)
                                            .join(' ');
                                        const floor = HEIGHT - up(0);

                                        return [
                                            look === 'area' && (
                                                <Polygon
                                                    key={`${place}-area`}
                                                    points={`0,${floor} ${path} ${width},${floor}`}
                                                    fill={color(place)}
                                                    opacity={0.12}
                                                />
                                            ),
                                            <Polyline
                                                key={place}
                                                points={path}
                                                fill="none"
                                                stroke={color(place)}
                                                strokeWidth={2}
                                                strokeLinejoin="round"
                                                strokeLinecap="round"
                                            />,
                                        ];
                                    })}
                                </Svg>
                            )
                        )}
                        {at !== undefined && (
                            <>
                                {!bars && (
                                    <View style={[styles.line, { left: across(at), backgroundColor: colors.muted }]} />
                                )}
                                {!bars &&
                                    series.map((line, place) => (
                                        <View
                                            key={place}
                                            style={[
                                                styles.dot,
                                                {
                                                    left: across(at) - 6,
                                                    bottom: up(line.values[at]) - 6,
                                                    backgroundColor: color(place),
                                                    borderColor: colors.card,
                                                },
                                            ]}
                                        />
                                    ))}
                                <View
                                    style={[
                                        styles.tip,
                                        float,
                                        { backgroundColor: colors.background },
                                        across(at) > width / 2
                                            ? { right: width - across(at) + 10 }
                                            : { left: across(at) + 10 },
                                    ]}
                                >
                                    <Txt size="tiny" tone="muted">
                                        {labels[at]}
                                    </Txt>
                                    {series.map((line, place) => (
                                        <View key={place} style={[parts.row, { gap: 7 }]}>
                                            <Dot color={color(place)} />
                                            {series.length > 1 && <Txt size="small">{line.name}</Txt>}
                                            <Num size="small" weight="medium">
                                                {format(line.values[at])}
                                            </Num>
                                        </View>
                                    ))}
                                </View>
                            </>
                        )}
                    </View>
                </View>
                <View>
                    {/* The longest number gives the column its width. */}
                    {ticks.map((tick) => (
                        <Num key={tick} size="tiny" style={{ height: 0, opacity: 0 }}>
                            {formatTick(tick)}
                        </Num>
                    ))}
                    {ticks.map((tick) => (
                        <Num
                            key={`at-${tick}`}
                            size="tiny"
                            tone="muted"
                            numberOfLines={1}
                            style={{ position: 'absolute', left: 0, bottom: up(tick) - 8 }}
                        >
                            {formatTick(tick)}
                        </Num>
                    ))}
                </View>
            </View>
            <View style={{ height: 17, width, marginTop: 8 }}>
                {marks.map((index, place) => {
                    const room = width / marks.length;
                    const left = bars
                        ? across(index) - room / 2
                        : Math.max(0, Math.min(width - room, across(index) - room / 2));

                    return (
                        <Txt
                            key={index}
                            size="tiny"
                            tone="muted"
                            numberOfLines={1}
                            style={{
                                position: 'absolute',
                                left,
                                width: room,
                                textAlign: bars
                                    ? 'center'
                                    : place === 0
                                      ? 'left'
                                      : place === marks.length - 1
                                        ? 'right'
                                        : 'center',
                            }}
                        >
                            {labels[index]}
                        </Txt>
                    );
                })}
            </View>
        </View>
    );
}

export function Spark({ values }: { values: number[] }) {
    const color = useSeries()[0];
    const [width, setWidth] = useState(0);
    const [low, high] = [Math.min(...values), Math.max(...values)];
    const points = values
        .map(
            (value, index) =>
                `${(index / (values.length - 1)) * width},${28 - ((value - low) / (high - low || 1)) * 24}`,
        )
        .join(' ');

    return (
        <View style={{ height: 32 }} onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}>
            {width > 0 && (
                <Svg width={width} height={32}>
                    <Polygon points={`0,32 ${points} ${width},32`} fill={color} opacity={0.1} />
                    <Polyline points={points} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />
                </Svg>
            )}
        </View>
    );
}

interface LegendProps {
    names: string[];
    hidden?: number[];
    onToggle?: (index: number) => void;
}

export function Legend({ names, hidden = [], onToggle }: LegendProps) {
    const palette = useSeries();

    return (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 2 }}>
            {names.map((name, index) => {
                const off = hidden.includes(index);

                return (
                    <Pressable
                        key={index}
                        disabled={!onToggle}
                        accessibilityRole={onToggle ? 'button' : 'none'}
                        accessibilityState={onToggle && { selected: !off }}
                        accessibilityHint={onToggle && t('How to show it')}
                        style={[parts.row, { gap: 6, minHeight: onToggle ? 38 : 24, opacity: off ? 0.5 : 1 }]}
                        onPress={() => onToggle?.(index)}
                    >
                        <Dot color={palette[index]} />
                        <Txt size="small" style={off && { textDecorationLine: 'line-through' }}>
                            {name}
                        </Txt>
                    </Pressable>
                );
            })}
        </View>
    );
}

const styles = StyleSheet.create({
    tick: { position: 'absolute', left: 0, right: 0, height: StyleSheet.hairlineWidth },
    group: { flex: 1, flexDirection: 'row', justifyContent: 'center', gap: 2, paddingHorizontal: '1.5%' },
    bar: { flex: 1, maxWidth: 24 },
    over: { borderTopLeftRadius: 4, borderTopRightRadius: 4 },
    under: { borderBottomLeftRadius: 4, borderBottomRightRadius: 4 },
    line: { position: 'absolute', top: 0, bottom: 0, width: 1, opacity: 0.6 },
    dot: { position: 'absolute', width: 12, height: 12, borderRadius: 6, borderWidth: 2 },
    tip: { position: 'absolute', top: -8, maxWidth: 220, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12 },
});
