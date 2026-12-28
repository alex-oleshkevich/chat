import {
    ArrowDownRightIcon,
    ArrowUpRightIcon,
    ChartColumnIcon,
    ChartLineIcon,
    ChartPieIcon,
    CheckIcon,
    MinusIcon,
    Table2Icon,
} from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import type { Cards, Look } from '@/components/cards/types';
import { Button, IconButton, Pill, Txt } from '@/components/ui';
import { t } from '@/lib/i18n';
import { cash, num, shortNum } from '@/lib/numbers';
import { useColors, useSeries } from '@/lib/theme';

import { Big, Dot, Head, List, Num, Part, Ring, Segments, Shell, Slide, Stars, styles as parts, visit } from './parts';
import { Legend, Plot, Spark } from './plot';

const LOOKS = {
    line: ChartLineIcon,
    area: ChartLineIcon,
    bar: ChartColumnIcon,
    donut: ChartPieIcon,
    table: Table2Icon,
};

export function Chart({ title, look: given, labels, series, unit, note }: Cards['chart']) {
    const colors = useColors();
    const [look, setLook] = useState<Look | 'table'>(given);
    const [hidden, setHidden] = useState<number[]>([]);
    const shown = series.map((_, index) => index).filter((index) => !hidden.includes(index));
    const values = series.flatMap((line) => line.values);
    const compact = Math.max(...values.map(Math.abs)) >= 100_000;
    const short = (value: number) => (compact ? shortNum(value) : num(value, 2));
    const format = (value: number) => `${short(value)}${unit ? (unit === '%' ? '%' : ` ${unit}`) : ''}`;
    const whole = series.length === 1 && labels.length <= 6 && values.every((value) => value >= 0);
    const looks = [given === 'area' ? 'area' : 'line', 'bar', ...(whole ? ['donut' as const] : []), 'table'] as const;
    const names = {
        line: t('Line'),
        area: t('Line'),
        bar: t('Columns'),
        donut: t('Shares'),
        table: t('Table'),
    };

    function toggle(index: number) {
        const next = hidden.includes(index) ? hidden.filter((one) => one !== index) : [...hidden, index];
        setHidden(next.length === series.length ? [] : next);
    }

    return (
        <Shell>
            <Head title={title} note={note ?? (unit && unit.length > 2 ? unit : undefined)}>
                <View
                    accessibilityLabel={t('How to show it')}
                    style={{ flexDirection: 'row', padding: 2, borderRadius: 20, backgroundColor: colors.fill }}
                >
                    {looks.map((one) => (
                        <IconButton
                            key={one}
                            small
                            icon={LOOKS[one]}
                            label={names[one]}
                            tone={look === one ? 'text' : 'muted'}
                            accessibilityState={{ selected: look === one }}
                            style={look === one && { backgroundColor: colors.card }}
                            onPress={() => setLook(one)}
                        />
                    ))}
                </View>
            </Head>
            <View style={{ paddingHorizontal: 18, paddingTop: 8, paddingBottom: 18 }}>
                {look === 'table' ? (
                    <Table
                        head={['', ...series.map((line) => line.name)]}
                        rows={labels.map((label, row) => [label, ...series.map((line) => format(line.values[row]))])}
                    />
                ) : look === 'donut' ? (
                    <Donut labels={labels} values={series[0].values} format={format} />
                ) : (
                    <View style={{ gap: 10 }}>
                        <Plot
                            label={title}
                            labels={labels}
                            series={shown.map((index) => series[index])}
                            colors={shown}
                            look={look}
                            format={format}
                            formatTick={unit && unit.length > 2 ? short : format}
                        />
                        {series.length > 1 && (
                            <Legend names={series.map((line) => line.name)} hidden={hidden} onToggle={toggle} />
                        )}
                    </View>
                )}
            </View>
        </Shell>
    );
}

const LETTER = 7.6;

function Table({ head, rows }: { head: string[]; rows: string[][] }) {
    const colors = useColors();
    const widths = head.map((name, column) =>
        Math.min(
            200,
            Math.max(48, ...[name, ...rows.map((row) => row[column])].map((text) => text.length * LETTER)) + 16,
        ),
    );

    return (
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View>
                {[head, ...rows].map((row, index) => (
                    <View
                        key={index}
                        style={{
                            flexDirection: 'row',
                            borderBottomWidth: index < rows.length ? StyleSheet.hairlineWidth : 0,
                            borderColor: colors.line,
                        }}
                    >
                        {row.map((cell, column) => (
                            <Num
                                key={column}
                                size="small"
                                weight={index === 0 ? 'medium' : 'normal'}
                                tone={column === 0 && index > 0 ? 'muted' : 'text'}
                                style={{ width: widths[column], paddingVertical: 9, paddingRight: 14 }}
                            >
                                {cell}
                            </Num>
                        ))}
                    </View>
                ))}
            </View>
        </ScrollView>
    );
}

interface DonutProps {
    labels: string[];
    values: number[];
    format: (value: number) => string;
}

function Donut({ labels, values, format }: DonutProps) {
    const colors = useColors();
    const series = useSeries();
    const [active, setActive] = useState<number>();
    const total = values.reduce((sum, value) => sum + value, 0);
    const share = (value: number) => (total ? value / total : 0);

    return (
        <View style={{ alignItems: 'center', gap: 12 }}>
            <Ring
                size={168}
                thickness={20}
                active={active}
                parts={values.map((value, index) => ({ share: share(value), color: series[index] }))}
            >
                <Big size={20}>{format(active === undefined ? total : values[active])}</Big>
                <Txt size="small" tone="muted" numberOfLines={1} style={{ maxWidth: 110 }}>
                    {active === undefined ? t('Total') : labels[active]}
                </Txt>
            </Ring>
            <View style={{ alignSelf: 'stretch' }}>
                {labels.map((label, index) => (
                    <Pressable
                        key={index}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active === index }}
                        style={[styles.share, active === index && { backgroundColor: colors.fill }]}
                        onPress={() => setActive(active === index ? undefined : index)}
                    >
                        <Dot color={series[index]} />
                        <Txt style={{ flex: 1 }}>{label}</Txt>
                        <Num>{format(values[index])}</Num>
                        <Num tone="muted" style={{ width: 44, textAlign: 'right' }}>
                            {`${num(share(values[index]) * 100, 0)}%`}
                        </Num>
                    </Pressable>
                ))}
            </View>
        </View>
    );
}

export function Numbers({ title, items }: Cards['numbers']) {
    const colors = useColors();
    const edge = { borderColor: colors.line, borderTopWidth: StyleSheet.hairlineWidth };

    return (
        <Shell>
            <Head title={title} />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                {items.map((item, index) => {
                    const down = (item.change ?? 0) < 0;
                    const tone = item.change === 0 ? 'muted' : down === item.less_is_better ? 'good' : 'bad';
                    const Arrow = down ? ArrowDownRightIcon : ArrowUpRightIcon;
                    const alone = index === items.length - 1 && index % 2 === 0;

                    return (
                        <View
                            key={index}
                            style={[
                                { width: alone ? '100%' : '50%', paddingHorizontal: 18, paddingVertical: 14, gap: 1 },
                                edge,
                                index % 2 === 1 && { borderLeftWidth: StyleSheet.hairlineWidth },
                            ]}
                        >
                            <Txt size="small" tone="muted">
                                {item.label}
                            </Txt>
                            <Big size={24}>{item.value}</Big>
                            {item.change !== null && (
                                <View style={[parts.row, { gap: 3 }]}>
                                    <Arrow size={14} color={colors[tone]} />
                                    <Num size="small" weight="medium" tone={tone}>
                                        {`${down ? '−' : '+'}${num(Math.abs(item.change), 1)}%`}
                                    </Num>
                                </View>
                            )}
                            {item.trend.length > 1 && (
                                <View style={{ marginTop: 10 }}>
                                    <Spark values={item.trend} />
                                </View>
                            )}
                        </View>
                    );
                })}
            </View>
        </Shell>
    );
}

export function Products({ title, currency, items }: Cards['products']) {
    const colors = useColors();
    const [view, setView] = useState<'list' | 'table'>('list');
    const [order, setOrder] = useState<'given' | 'price' | 'rating'>('given');
    const sorted = [...items].sort((a, b) =>
        order === 'price' ? a.price - b.price : order === 'rating' ? (b.rating ?? 0) - (a.rating ?? 0) : 0,
    );
    const specs = [...new Set(items.flatMap((item) => item.specs.map((spec) => spec.name)))];

    return (
        <Shell>
            <Head title={title} />
            {specs.length > 0 && items.length > 1 && (
                <View style={{ paddingHorizontal: 18, paddingBottom: 8 }}>
                    <Segments
                        label={t('How to show it')}
                        value={view}
                        options={[
                            ['list', t('Main points')],
                            ['table', t('Side by side')],
                        ]}
                        onChange={setView}
                    />
                </View>
            )}
            {view === 'table' ? (
                <View style={{ paddingHorizontal: 18, paddingBottom: 14 }}>
                    <Table
                        head={['', ...items.map((item) => item.name)]}
                        rows={[
                            [t('Price'), ...items.map((item) => cash(item.price, currency))],
                            ...specs.map((name) => [
                                name,
                                ...items.map((item) => item.specs.find((spec) => spec.name === name)?.value ?? '–'),
                            ]),
                        ]}
                    />
                </View>
            ) : (
                <>
                    {items.length > 2 && (
                        <View style={{ flexDirection: 'row', gap: 16, paddingHorizontal: 18 }}>
                            {(
                                [
                                    ['given', t('Advised')],
                                    ['price', t('Cheaper')],
                                    ['rating', t('Best rated')],
                                ] as const
                            ).map(([key, name]) => (
                                <Pressable
                                    key={key}
                                    accessibilityRole="button"
                                    accessibilityState={{ selected: order === key }}
                                    style={{ minHeight: 38, justifyContent: 'center' }}
                                    onPress={() => setOrder(key)}
                                >
                                    <Txt
                                        size="small"
                                        weight={order === key ? 'medium' : 'normal'}
                                        tone={order === key ? 'text' : 'muted'}
                                    >
                                        {name}
                                    </Txt>
                                </Pressable>
                            ))}
                        </View>
                    )}
                    <List items={sorted}>
                        {(item) => (
                            <View style={{ paddingVertical: 14, gap: 6 }}>
                                <View style={{ flexDirection: 'row', gap: 12 }}>
                                    <View style={{ flex: 1, gap: 4 }}>
                                        <Txt
                                            weight="medium"
                                            tone={item.link ? 'brand' : 'text'}
                                            accessibilityRole={item.link ? 'link' : undefined}
                                            onPress={item.link ? () => visit(item.link ?? '') : undefined}
                                        >
                                            {item.name}
                                        </Txt>
                                        {item.best && <Pill tone="brand">{t('Best choice')}</Pill>}
                                        {item.rating !== null && <Stars rating={item.rating} />}
                                    </View>
                                    <Num weight="bold">{cash(item.price, currency)}</Num>
                                </View>
                                {[
                                    ...item.pluses.map((text) => ({ text, plus: true })),
                                    ...item.minuses.map((text) => ({ text, plus: false })),
                                ].map(({ text, plus }) => {
                                    const Icon = plus ? CheckIcon : MinusIcon;

                                    return (
                                        <View key={text} style={{ flexDirection: 'row', gap: 8 }}>
                                            <Icon
                                                size={16}
                                                color={plus ? colors.good : colors.muted}
                                                accessibilityLabel={plus ? t('Plus') : t('Minus')}
                                                style={{ marginTop: 2 }}
                                            />
                                            <Txt size="small" tone={plus ? 'text' : 'muted'} style={{ flex: 1 }}>
                                                {text}
                                            </Txt>
                                        </View>
                                    );
                                })}
                            </View>
                        )}
                    </List>
                </>
            )}
        </Shell>
    );
}

export function Decision({ title, options, criteria }: Cards['decision']) {
    const colors = useColors();
    const [weights, setWeights] = useState(() => criteria.map((one) => Math.min(5, Math.max(0, one.weight))));
    const whole = weights.reduce((sum, weight) => sum + weight, 0) || 1;
    const scores = options.map(
        (_, option) => criteria.reduce((sum, one, index) => sum + one.scores[option] * weights[index], 0) / whole,
    );
    const best = Math.max(...scores);
    const words = [t('not important'), t('a little'), t('some'), t('important'), t('very'), t('most of all')];

    return (
        <Shell>
            <Head title={title} note={t('Move what matters to you and the winner may change')} />
            <View style={{ paddingHorizontal: 18, paddingBottom: 18, gap: 12 }}>
                {options.map((option, index) => {
                    const wins = scores[index] === best;

                    return (
                        <View key={index} style={{ gap: 6 }}>
                            <View style={parts.between}>
                                <Txt weight={wins ? 'bold' : 'normal'} style={{ flexShrink: 1 }}>
                                    {option}
                                </Txt>
                                <Num weight="medium">{num(scores[index], 1)}</Num>
                            </View>
                            <View style={{ height: 10, borderRadius: 4, backgroundColor: colors.fill }}>
                                <View
                                    style={{
                                        height: 10,
                                        borderRadius: 4,
                                        width: `${scores[index] * 10}%`,
                                        backgroundColor: wins ? colors.brand : colors.edge,
                                    }}
                                />
                            </View>
                        </View>
                    );
                })}
            </View>
            <Part line style={{ gap: 8 }}>
                {criteria.map((one, index) => (
                    <Slide
                        key={index}
                        label={one.name}
                        shown={words[Math.round(weights[index])]}
                        value={weights[index]}
                        min={0}
                        max={5}
                        step={1}
                        onChange={(weight) => setWeights(weights.map((known, at) => (at === index ? weight : known)))}
                    />
                ))}
            </Part>
        </Shell>
    );
}

const FIRST_EVENTS = 6;

export function Timeline({ title, events }: Cards['timeline']) {
    const colors = useColors();
    const [all, setAll] = useState(events.length <= FIRST_EVENTS + 1);
    const shown = all ? events : events.slice(0, FIRST_EVENTS);

    return (
        <Shell>
            <Head title={title} />
            <View style={{ paddingHorizontal: 18, paddingBottom: 14 }}>
                {shown.map((event, index) => {
                    const last = index === shown.length - 1;

                    return (
                        <View key={index} style={{ flexDirection: 'row', gap: 14 }}>
                            <View style={{ alignItems: 'center' }}>
                                <View style={[styles.moment, { borderColor: colors.brand }]} />
                                {!last && <View style={{ flex: 1, width: 1, backgroundColor: colors.edge }} />}
                            </View>
                            <View style={{ flex: 1, paddingBottom: last ? 4 : 18 }}>
                                <Num size="small" weight="medium" tone="brand">
                                    {event.when}
                                </Num>
                                <Txt weight="medium">{event.title}</Txt>
                                {event.text !== '' && <Txt tone="muted">{event.text}</Txt>}
                            </View>
                        </View>
                    );
                })}
            </View>
            {!all && (
                <Part line>
                    <Button small kind="plain" style={{ alignSelf: 'flex-start' }} onPress={() => setAll(true)}>
                        {t('Show the rest: :count', { count: events.length - FIRST_EVENTS })}
                    </Button>
                </Part>
            )}
        </Shell>
    );
}

const crest = (name: string) =>
    (/\s/.test(name)
        ? name
              .split(/\s+/)
              .map((word) => word[0])
              .join('')
        : name
    )
        .slice(0, 3)
        .toUpperCase();

function Team({ name, color, won }: { name: string; color: string; won: boolean }) {
    return (
        <View style={{ flex: 1, alignItems: 'center', gap: 7 }}>
            <View style={[styles.crest, { borderColor: color }]}>
                <Txt size="small" weight="bold">
                    {crest(name)}
                </Txt>
            </View>
            <Txt weight={won ? 'bold' : 'normal'} style={{ textAlign: 'center' }}>
                {name}
            </Txt>
        </View>
    );
}

export function Game({ competition, status, home, away, home_score, away_score, events, stats }: Cards['game']) {
    const [homeColor, awayColor] = useSeries();
    const [view, setView] = useState<'events' | 'stats'>(events.length > 0 ? 'events' : 'stats');

    return (
        <Shell>
            <View style={{ padding: 18, gap: 12 }}>
                <Txt size="small" tone="muted" style={{ textAlign: 'center' }}>
                    {competition}
                </Txt>
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
                    <Team name={home} color={homeColor} won={home_score > away_score} />
                    <View style={{ alignItems: 'center' }}>
                        <Big>{`${num(home_score, 0)} : ${num(away_score, 0)}`}</Big>
                        <Txt size="small" tone="muted">
                            {status}
                        </Txt>
                    </View>
                    <Team name={away} color={awayColor} won={away_score > home_score} />
                </View>
                {events.length > 0 && stats.length > 0 && (
                    <View style={{ alignItems: 'center' }}>
                        <Segments
                            label={t('Details')}
                            value={view}
                            options={[
                                ['events', t('Events')],
                                ['stats', t('Numbers')],
                            ]}
                            onChange={setView}
                        />
                    </View>
                )}
            </View>
            {view === 'events' && events.length > 0 && (
                <Part line>
                    {events.map((event, index) => (
                        <View key={index} style={{ flexDirection: 'row', gap: 8, paddingVertical: 5 }}>
                            <Txt size="small" style={{ flex: 1, textAlign: 'right' }}>
                                {event.side === 'home' ? event.text : ''}
                            </Txt>
                            <Num size="small" tone="muted" style={{ width: 44, textAlign: 'center' }}>
                                {event.minute}
                            </Num>
                            <Txt size="small" style={{ flex: 1 }}>
                                {event.side === 'away' ? event.text : ''}
                            </Txt>
                        </View>
                    ))}
                </Part>
            )}
            {view === 'stats' && stats.length > 0 && (
                <Part line style={{ gap: 12 }}>
                    {stats.map((stat, index) => (
                        <View key={index} style={{ gap: 5 }}>
                            <View style={parts.between}>
                                <Num weight="medium">{num(stat.home, 1)}</Num>
                                <Txt size="small" tone="muted">
                                    {stat.name}
                                </Txt>
                                <Num weight="medium">{num(stat.away, 1)}</Num>
                            </View>
                            <View
                                style={{ flexDirection: 'row', height: 6, gap: 2, borderRadius: 3, overflow: 'hidden' }}
                            >
                                <View style={{ flex: stat.home || 0.01, backgroundColor: homeColor }} />
                                <View style={{ flex: stat.away || 0.01, backgroundColor: awayColor }} />
                            </View>
                        </View>
                    ))}
                </Part>
            )}
        </Shell>
    );
}

const styles = StyleSheet.create({
    share: {
        minHeight: 44,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingHorizontal: 8,
        borderRadius: 10,
    },
    moment: { width: 12, height: 12, marginTop: 4, marginBottom: 5, borderRadius: 6, borderWidth: 2 },
    crest: {
        width: 48,
        height: 48,
        borderRadius: 24,
        borderWidth: 2,
        alignItems: 'center',
        justifyContent: 'center',
    },
});
