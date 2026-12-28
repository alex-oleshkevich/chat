import { CheckIcon, ChevronRightIcon, SearchIcon, XIcon } from 'lucide-react-native';
import { useState } from 'react';
import { TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';

import { Button, Card, IconButton, Row, Sheet, Txt } from '@/components/ui';
import { t } from '@/lib/i18n';
import { useShortList } from '@/lib/session';
import { FONTS, useColors } from '@/lib/theme';
import { go } from '@/lib/visit';
import type { Model } from '@/types';

const SEARCH_FROM = 8;

interface ModelListProps {
    title: string;
    models: Model[];
    value?: number | null;
    /** Shows the way to the models of pictures, video and sound. */
    withMedia?: boolean;
    onChoose: (id: number) => void;
    onClose: () => void;
}

export function ModelList({ title, models, value, withMedia, onChoose, onClose }: ModelListProps) {
    const colors = useColors();
    const router = useRouter();
    const [all, setAll] = useState(false);
    const [text, setText] = useState('');
    const { short, isAdded, add, drop } = useShortList(models, value);
    const more = models.some((model) => !model.featured);
    const query = text.trim().toLowerCase();
    const shown = (all ? models : short).filter(({ name, maker }) => `${name} ${maker}`.toLowerCase().includes(query));

    function choose(model: Model) {
        if (all) {
            add(model);
        }
        onChoose(model.id);
        onClose();
    }

    return (
        <Sheet
            open
            title={all ? t('All models') : title}
            onClose={onClose}
            end={
                all && (
                    <Button small kind="plain" onPress={() => setAll(false)}>
                        {t('Back')}
                    </Button>
                )
            }
        >
            {(all || short.length >= SEARCH_FROM) && (
                <View
                    style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 9,
                        paddingHorizontal: 14,
                        borderRadius: 14,
                        backgroundColor: colors.card,
                    }}
                >
                    <SearchIcon size={18} color={colors.muted} />
                    <TextInput
                        value={text}
                        placeholder={t('Find a model')}
                        accessibilityLabel={t('Find a model')}
                        placeholderTextColor={colors.muted}
                        style={{ flex: 1, minHeight: 46, color: colors.text, fontFamily: FONTS.normal, fontSize: 16 }}
                        onChangeText={setText}
                    />
                </View>
            )}
            <Card>
                {shown.map((model) => (
                    <View key={model.id} style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <View style={{ flex: 1 }}>
                            <Row
                                title={model.name}
                                detail={[all && model.maker, ...goodFor(model)].filter(Boolean).join(' · ')}
                                accessibilityState={{ selected: model.id === value }}
                                end={
                                    <>
                                        <Txt size="small" tone="muted">
                                            {weightOf(model)}
                                        </Txt>
                                        {model.id === value && <CheckIcon size={18} color={colors.brand} />}
                                    </>
                                }
                                onPress={() => choose(model)}
                            />
                        </View>
                        {!all && isAdded(model) && (
                            <IconButton
                                small
                                icon={XIcon}
                                label={t('Remove :name from the list', { name: model.name })}
                                onPress={() => drop(model)}
                            />
                        )}
                    </View>
                ))}
                {shown.length === 0 && (
                    <Txt tone="muted" style={{ padding: 16 }}>
                        {t('Nothing found')}
                    </Txt>
                )}
                {!all && more && (
                    <Row
                        title={t('All models')}
                        end={<ChevronRightIcon size={18} color={colors.muted} />}
                        onPress={() => setAll(true)}
                    />
                )}
                {!all && withMedia && (
                    <Row
                        title={t('Models for pictures, video and sound')}
                        end={<ChevronRightIcon size={18} color={colors.muted} />}
                        onPress={() => {
                            onClose();
                            go(router, '/settings/models', t('Models'));
                        }}
                    />
                )}
            </Card>
        </Sheet>
    );
}

/** What to choose the model for. The price tells how strong it is, the rest is known from its maker. */
function goodFor({ weight, uses_tools, sees_images }: Model) {
    return [
        weight >= 2 ? t('for hard tasks') : weight <= 0.5 ? t('for simple questions') : t('for everyday tasks'),
        !uses_tools && t('only talks, without the internet and files'),
        !sees_images && t('does not see pictures'),
    ];
}

/** How fast the model uses up the plan beside the first one of the list. */
function weightOf({ weight }: Model) {
    if (weight <= 0.5) {
        return t('lasts longer');
    }

    return weight >= 2 ? t('takes ×:times', { times: Math.round(weight) }) : null;
}
