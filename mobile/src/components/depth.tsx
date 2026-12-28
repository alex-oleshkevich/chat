import { CheckIcon, GaugeIcon, LightbulbIcon, TelescopeIcon, XIcon, type LucideIcon } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';

import { Card, Row, Txt } from '@/components/ui';
import { t } from '@/lib/i18n';
import type { Me } from '@/lib/session';
import { useColors } from '@/lib/theme';
import type { Depth, Model } from '@/types';

const ICONS: Record<Depth, LucideIcon> = { usual: GaugeIcon, think: LightbulbIcon, research: TelescopeIcon };

const nameOf = (depth: Depth) =>
    ({ usual: t('Usual answer'), think: t('Think longer'), research: t('Deep research') })[depth];

/** The depths this model can do. One is no choice. */
export const depthsOf = (me: Me, model: Model | undefined): Depth[] => [
    'usual',
    ...(model?.thinks ? (['think'] as const) : []),
    ...(model?.uses_tools && me.internet ? (['research'] as const) : []),
];

interface DepthRowsProps {
    depths: Depth[];
    value: Depth;
    onChange: (depth: Depth) => void;
}

export function DepthRows({ depths, value, onChange }: DepthRowsProps) {
    const { brand } = useColors();
    if (depths.length < 2) {
        return null;
    }

    return (
        <Card>
            {depths.map((depth) => (
                <Row
                    key={depth}
                    icon={ICONS[depth]}
                    title={nameOf(depth)}
                    accessibilityState={{ selected: depth === value }}
                    end={depth === value && <CheckIcon size={18} color={brand} />}
                    onPress={() => onChange(depth)}
                />
            ))}
        </Card>
    );
}

/** Stands above the field while the next question asks for more than a usual answer. */
export function DepthChip({ depth, onDrop }: { depth: Depth; onDrop: () => void }) {
    const { brand, brandSoft } = useColors();
    if (depth === 'usual') {
        return null;
    }
    const Icon = ICONS[depth];

    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('How to answer: :name', { name: nameOf(depth) })}
            accessibilityHint={t('Remove')}
            hitSlop={6}
            style={[styles.chip, { backgroundColor: brandSoft }]}
            onPress={onDrop}
        >
            <Icon size={15} color={brand} />
            <Txt size="small" weight="medium" tone="brand">
                {nameOf(depth)}
            </Txt>
            <XIcon size={15} color={brand} />
        </Pressable>
    );
}

/** Stands above a question that asked for more than a usual answer. */
export function DepthNote({ depth = 'usual' }: { depth?: Depth }) {
    const { muted } = useColors();
    if (depth === 'usual') {
        return null;
    }
    const Icon = ICONS[depth];

    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Icon size={14} color={muted} />
            <Txt size="small" tone="muted">
                {nameOf(depth)}
            </Txt>
        </View>
    );
}

const styles = StyleSheet.create({
    chip: {
        minHeight: 36,
        alignSelf: 'flex-start',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 7,
        paddingHorizontal: 13,
        borderRadius: 18,
    },
});
