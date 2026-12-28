import { ArrowLeftRightIcon, CheckIcon, ChevronDownIcon } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { Cards } from '@/components/cards/types';
import { Card, IconButton, Row, Sheet, Txt } from '@/components/ui';
import { t, tn } from '@/lib/i18n';
import { cash, num, precise, shortNum } from '@/lib/numbers';
import { useColors, useSeries } from '@/lib/theme';
import { convert, UNITS, unitNames } from '@/lib/units';

import { Big, Field, Head, Num, Part, Segments, Shell, Slide, Stepper, styles as parts } from './parts';
import { Legend, Plot } from './plot';

/** What is still owed after every year. */
function owed(amount: number, monthly: number, rate: number, years: number) {
    const left = [amount];
    for (let year = 1; year <= Math.ceil(years); year++) {
        let rest = left[year - 1];
        for (let month = 0; month < 12; month++) {
            rest = Math.max(0, rest * (1 + rate) - monthly);
        }
        left.push(year >= years ? 0 : rest);
    }

    return left;
}

export function Loan({ title, currency, ...given }: Cards['loan']) {
    const series = useSeries();
    const [amount, setAmount] = useState(given.amount);
    const [rate, setRate] = useState(given.rate);
    const [years, setYears] = useState(given.years);
    const months = Math.round(years * 12);
    const monthRate = rate / 1200;
    const monthly = monthRate === 0 ? amount / months : (amount * monthRate) / (1 - (1 + monthRate) ** -months);
    const interest = monthly * months - amount;
    const step = 10 ** Math.max(0, Math.floor(Math.log10(given.amount)) - 1);
    const left = owed(amount, monthly, monthRate, years);

    return (
        <Shell>
            <Head title={title} />
            <View style={{ paddingHorizontal: 18, gap: 8 }}>
                <View accessibilityLiveRegion="polite">
                    <Txt size="small" tone="muted">
                        {t('Every month')}
                    </Txt>
                    <Big>{cash(monthly, currency, monthly >= 1000 ? 0 : 2)}</Big>
                </View>
                <View style={{ flexDirection: 'row', height: 12, gap: 2, borderRadius: 4, overflow: 'hidden' }}>
                    <View style={{ flex: amount, backgroundColor: series[0] }} />
                    <View style={{ flex: Math.max(0, interest), backgroundColor: series[1] }} />
                </View>
                <Legend
                    names={[
                        t('The loan: :sum', { sum: cash(amount, currency, 0) }),
                        t('Interest: :sum', { sum: cash(interest, currency, 0) }),
                    ]}
                />
            </View>
            <View style={{ paddingHorizontal: 18, paddingVertical: 16, gap: 10 }}>
                <Slide
                    label={t('Amount')}
                    shown={cash(amount, currency, 0)}
                    value={amount}
                    min={step}
                    max={Math.ceil((given.amount * 2.5) / step) * step}
                    step={step}
                    onChange={setAmount}
                />
                <Slide
                    label={t('Rate a year')}
                    shown={`${num(rate, 2)}%`}
                    value={rate}
                    min={0}
                    max={Math.max(20, Math.ceil(given.rate * 1.5))}
                    step={0.1}
                    onChange={setRate}
                />
                <Slide
                    label={t('Term')}
                    shown={
                        years < 2
                            ? tn(months, ':count month', ':count months')
                            : tn(years, ':count year', ':count years')
                    }
                    value={years}
                    min={given.years < 5 ? 0.5 : 1}
                    max={Math.max(10, Math.min(50, Math.ceil(given.years * 1.6)))}
                    step={given.years < 5 ? 0.5 : 1}
                    onChange={setYears}
                />
            </View>
            <Part line style={{ gap: 14 }}>
                <Txt size="small" tone="muted">
                    {t('Still to pay by the end of a year')}
                </Txt>
                <Plot
                    label={t('Still to pay by the end of a year')}
                    look="area"
                    labels={left.map((_, year) => tn(year, ':count year', ':count years'))}
                    series={[{ name: t('Still to pay'), values: left }]}
                    format={shortNum}
                />
            </Part>
        </Shell>
    );
}

export function Split({ title, currency, ...given }: Cards['split']) {
    const colors = useColors();
    const [total, setTotal] = useState(String(given.total));
    const [people, setPeople] = useState(Math.round(given.people));
    const [tip, setTip] = useState(String(given.tip));
    const sum = (Number(total.replace(',', '.')) || 0) * (1 + Number(tip) / 100);
    const tips = [...new Set([0, 10, 15, given.tip])].sort((a, b) => a - b);

    return (
        <Shell>
            <Head title={title} />
            <View style={{ paddingHorizontal: 18, paddingBottom: 18, gap: 14 }}>
                <View style={{ gap: 5 }}>
                    <Txt size="small" tone="muted">
                        {t('The bill, :currency', { currency })}
                    </Txt>
                    <Field
                        inputMode="decimal"
                        accessibilityLabel={t('The bill, :currency', { currency })}
                        value={total}
                        onChangeText={(next) => setTotal(next.replace(/[^\d.,]/g, '').slice(0, 12))}
                    />
                </View>
                <View style={{ gap: 5 }}>
                    <Txt size="small" tone="muted">
                        {t('Tip')}
                    </Txt>
                    <Segments
                        label={t('Tip')}
                        value={tip}
                        options={tips.map((one) => [String(one), `${num(one, 1)}%`] as const)}
                        onChange={setTip}
                    />
                </View>
                <View style={[parts.between, { alignItems: 'center' }]}>
                    <Txt size="small" tone="muted">
                        {t('People')}
                    </Txt>
                    <Stepper label={t('People')} value={people} onChange={setPeople} />
                </View>
                <View
                    accessibilityLiveRegion="polite"
                    style={{ padding: 16, borderRadius: 16, backgroundColor: colors.fill }}
                >
                    <Txt size="small" tone="muted">
                        {t('From each')}
                    </Txt>
                    <Big>{cash(sum / people, currency)}</Big>
                    <Num size="small" tone="muted">
                        {t(':sum together', { sum: cash(sum, currency) })}
                    </Num>
                </View>
            </View>
        </Shell>
    );
}

export function Units({ quantity, ...given }: Cards['units']) {
    const colors = useColors();
    const [amount, setAmount] = useState(String(given.amount));
    const [from, setFrom] = useState(given.from);
    const [to, setTo] = useState(given.to);
    const [choosing, setChoosing] = useState<'from' | 'to'>();
    const names = unitNames();
    const units = Object.keys(UNITS[quantity]);
    const value = Number(amount.replace(',', '.')) || 0;
    const result = (unit: string) => precise(convert(quantity, value, from, unit), 6);
    const chosen = choosing === 'from' ? from : to;

    const pick = (side: 'from' | 'to', label: string, unit: string) => (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${label}: ${names[unit]}`}
            style={[styles.pick, { backgroundColor: colors.fill }]}
            onPress={() => setChoosing(side)}
        >
            <Txt size="small" numberOfLines={1} style={{ flex: 1 }}>
                {names[unit]}
            </Txt>
            <ChevronDownIcon size={16} color={colors.muted} />
        </Pressable>
    );

    return (
        <Shell>
            <View style={{ flexDirection: 'row', gap: 4, padding: 18 }}>
                <View style={{ flex: 1, gap: 8 }}>
                    <Field
                        inputMode="decimal"
                        accessibilityLabel={t('Amount')}
                        value={amount}
                        onChangeText={(next) => setAmount(next.replace(/[^\d.,-]/g, '').slice(0, 14))}
                    />
                    {pick('from', t('From'), from)}
                </View>
                <IconButton
                    icon={ArrowLeftRightIcon}
                    label={t('Swap')}
                    onPress={() => {
                        setFrom(to);
                        setTo(from);
                    }}
                />
                <View style={{ flex: 1, gap: 8 }}>
                    <View
                        accessibilityLiveRegion="polite"
                        style={[styles.result, { backgroundColor: colors.brandSoft }]}
                    >
                        <Num weight="bold" numberOfLines={1} adjustsFontSizeToFit>
                            {result(to)}
                        </Num>
                    </View>
                    {pick('to', t('To'), to)}
                </View>
            </View>
            {units.length > 2 && (
                <Part line>
                    {units
                        .filter((unit) => unit !== from && unit !== to)
                        .map((unit) => (
                            <View key={unit} style={[parts.between, { paddingVertical: 4 }]}>
                                <Txt size="small" tone="muted">
                                    {names[unit]}
                                </Txt>
                                <Num size="small">{result(unit)}</Num>
                            </View>
                        ))}
                </Part>
            )}
            <Sheet
                open={choosing !== undefined}
                title={choosing === 'from' ? t('From') : t('To')}
                onClose={() => setChoosing(undefined)}
            >
                <Card>
                    {units.map((unit) => (
                        <Row
                            key={unit}
                            title={names[unit]}
                            accessibilityState={{ selected: unit === chosen }}
                            end={unit === chosen && <CheckIcon size={18} color={colors.brand} />}
                            onPress={() => {
                                (choosing === 'from' ? setFrom : setTo)(unit);
                                setChoosing(undefined);
                            }}
                        />
                    ))}
                </Card>
            </Sheet>
        </Shell>
    );
}

const styles = StyleSheet.create({
    pick: {
        minHeight: 44,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 12,
        borderRadius: 12,
    },
    result: { height: 46, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 12 },
});
