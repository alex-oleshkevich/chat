import { ArrowDownRightIcon, ArrowLeftRightIcon, ArrowUpRightIcon } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';

import type { Cards, Rate } from '@/components/cards/types';
import { IconButton, Txt } from '@/components/ui';
import { locale, t } from '@/lib/i18n';
import { cash, currencyName, num } from '@/lib/numbers';
import { useColors } from '@/lib/theme';

import { Big, Field, Note, Num, Segments, Shell, styles } from './parts';
import { Plot } from './plot';

type Period = '7' | '31' | '92' | '366';

const dayName = (date: string, withYear = true) =>
    new Date(`${date}T12:00`).toLocaleDateString(locale(), {
        day: 'numeric',
        month: 'short',
        year: withYear ? 'numeric' : undefined,
    });

/** Enough digits to see a change, whether a coin costs thousands or a part of a cent. */
const exact = (value: number) => {
    const size = Math.floor(Math.log10(Math.abs(value) || 1));

    return value.toLocaleString(locale(), {
        minimumFractionDigits: 2,
        maximumFractionDigits: Math.max(2, Math.min(10, 4 - size)),
    });
};

const signed = (change: number) => `${change < 0 ? '−' : '+'}${num(Math.abs(change), 2)}`;

function History({ history, format }: { history: Rate[]; format: (value: number) => string }) {
    const colors = useColors();
    const [period, setPeriod] = useState<Period>('92');
    const shown = history.slice(-Number(period));
    const change = (shown[shown.length - 1].rate / shown[0].rate - 1) * 100;
    const tone = change < 0 ? 'bad' : 'good';
    const Arrow = change < 0 ? ArrowDownRightIcon : ArrowUpRightIcon;

    return (
        <View style={{ paddingHorizontal: 18, paddingBottom: 16, gap: 16 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 }}>
                <Segments
                    label={t('Period')}
                    value={period}
                    options={[
                        ['7', t('Week')],
                        ['31', t('Month')],
                        ['92', t('3 months')],
                        ['366', t('Year')],
                    ]}
                    onChange={setPeriod}
                />
                <View style={[styles.row, { gap: 3 }]}>
                    <Arrow size={16} color={colors[tone]} />
                    <Num size="small" weight="medium" tone={tone}>
                        {`${signed(change)}%`}
                    </Num>
                </View>
            </View>
            <Plot
                label={t('How it changed')}
                look="line"
                labels={shown.map((day) => dayName(day.date, false))}
                series={[{ name: t('Rate'), values: shown.map((day) => day.rate) }]}
                format={format}
            />
        </View>
    );
}

export function Rates({ base, quote, amount, history }: Cards['rates']) {
    const colors = useColors();
    const [turned, setTurned] = useState(false);
    const [given, setGiven] = useState(String(amount));
    const [from, to] = turned ? [quote, base] : [base, quote];
    const days = turned ? history.map((day) => ({ ...day, rate: 1 / day.rate })) : history;
    const last = days[days.length - 1];
    const sum = Number(given.replace(',', '.')) || 0;

    return (
        <Shell>
            <View style={{ padding: 18, gap: 2 }}>
                <Txt size="small" tone="muted">
                    {t(':from to :to', { from: currencyName(from), to: currencyName(to) })}
                </Txt>
                <Big size={26} numberOfLines={1} adjustsFontSizeToFit>
                    {`1 ${from} = ${exact(last.rate)} ${to}`}
                </Big>
                <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6, marginTop: 14 }}>
                    <View style={{ flex: 1, gap: 5 }}>
                        <Txt size="small" tone="muted">
                            {from}
                        </Txt>
                        <Field
                            inputMode="decimal"
                            accessibilityLabel={from}
                            value={given}
                            onChangeText={(next) => setGiven(next.replace(/[^\d.,]/g, '').slice(0, 14))}
                        />
                    </View>
                    <IconButton icon={ArrowLeftRightIcon} label={t('Swap')} onPress={() => setTurned(!turned)} />
                    <View style={{ flex: 1, gap: 5 }}>
                        <Txt size="small" tone="muted">
                            {to}
                        </Txt>
                        <View
                            accessibilityLiveRegion="polite"
                            style={{
                                height: 46,
                                justifyContent: 'center',
                                paddingHorizontal: 12,
                                borderRadius: 12,
                                backgroundColor: colors.fill,
                            }}
                        >
                            <Num weight="medium" numberOfLines={1}>
                                {num(sum * last.rate, 2)}
                            </Num>
                        </View>
                    </View>
                </View>
            </View>
            <History history={days} format={exact} />
            <Note>{t('Rates of central banks on :date', { date: dayName(last.date) })}</Note>
        </Shell>
    );
}

export function Crypto({ coin, currency, history }: Cards['crypto']) {
    const last = history[history.length - 1];
    const dayAgo = history[history.length - 2] ?? last;
    const year = history.map((day) => day.rate);
    const money = (value: number) => cash(value, currency, value >= 1000 ? 0 : value >= 1 ? 2 : 5);

    return (
        <Shell>
            <View style={{ padding: 18, gap: 14 }}>
                <View>
                    <Txt size="small" tone="muted">
                        {t(':coin price', { coin })}
                    </Txt>
                    <Big size={30}>{money(last.rate)}</Big>
                    <Txt size="small" tone="muted">
                        {t(':change% since yesterday', { change: signed((last.rate / dayAgo.rate - 1) * 100) })}
                    </Txt>
                </View>
                <View style={{ gap: 3 }}>
                    {(
                        [
                            [t('Highest in a year'), Math.max(...year)],
                            [t('Lowest in a year'), Math.min(...year)],
                        ] as const
                    ).map(([name, value]) => (
                        <View key={name} style={styles.between}>
                            <Txt size="small" tone="muted">
                                {name}
                            </Txt>
                            <Num size="small">{money(value)}</Num>
                        </View>
                    ))}
                </View>
            </View>
            <History history={history} format={money} />
            <Note>{t('Kraken, :date', { date: dayName(last.date) })}</Note>
        </Shell>
    );
}
