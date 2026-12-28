import { XIcon } from 'lucide-react-native';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Button, IconButton, Txt } from '@/components/ui';
import { t } from '@/lib/i18n';
import type { Queued } from '@/lib/line';
import { useColors } from '@/lib/theme';

interface QueueProps {
    questions: Queued[];
    paused: boolean;
    reason: string | null;
    onEdit: (question: Queued) => void;
    onRemove: (id: string) => void;
    onResume: () => void;
}

export function Queue({ questions, paused, reason, onEdit, onRemove, onResume }: QueueProps) {
    const { fill } = useColors();
    if (questions.length === 0) {
        return null;
    }

    return (
        <View style={[styles.queue, { backgroundColor: fill }]}>
            <View style={styles.row}>
                <Txt size="small" weight="medium" accessibilityRole="header" style={{ flex: 1 }}>
                    {t('Next in line')}
                </Txt>
                {paused && (
                    <Button small kind="plain" onPress={onResume}>
                        {t('Continue')}
                    </Button>
                )}
            </View>
            {paused && reason && (
                <Txt size="small" tone="muted">
                    {reason}
                </Txt>
            )}
            <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 132, flexGrow: 0 }}>
                {questions.map((question) => (
                    <View key={question.id} style={styles.row}>
                        <Pressable
                            accessibilityRole="button"
                            accessibilityHint={t('Edit')}
                            style={{ flex: 1, minHeight: 44, justifyContent: 'center' }}
                            onPress={() => onEdit(question)}
                        >
                            <Txt size="small" numberOfLines={1}>
                                {question.text || question.files.map((file) => file.name).join(', ')}
                            </Txt>
                        </Pressable>
                        <IconButton
                            small
                            icon={XIcon}
                            label={t('Remove from the line')}
                            onPress={() => onRemove(question.id)}
                        />
                    </View>
                ))}
            </ScrollView>
        </View>
    );
}

const styles = StyleSheet.create({
    queue: { marginBottom: 8, paddingHorizontal: 14, paddingVertical: 4, borderRadius: 18 },
    row: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 },
});
