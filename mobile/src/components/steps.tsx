import {
    AudioLinesIcon,
    BookOpenIcon,
    BrainIcon,
    ChevronDownIcon,
    ChevronUpIcon,
    FileSearchIcon,
    FileTextIcon,
    FolderSearchIcon,
    GlobeIcon,
    HistoryIcon,
    ImageIcon,
    LayersIcon,
    MusicIcon,
    NotebookPenIcon,
    PencilIcon,
    PlugIcon,
    RepeatIcon,
    TerminalIcon,
    TriangleAlertIcon,
    VideoIcon,
    type LucideIcon,
} from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Txt } from '@/components/ui';
import { t, tn } from '@/lib/i18n';
import { stepWords } from '@/lib/steps';
import { FONTS, useColors } from '@/lib/theme';
import type { Step } from '@/types';

const ICONS: Record<string, LucideIcon> = {
    web_search: GlobeIcon,
    search_folder: FolderSearchIcon,
    search_past: HistoryIcon,
    read_page: BookOpenIcon,
    read_file: FileSearchIcon,
    read_earlier: FileSearchIcon,
    make_image: ImageIcon,
    make_sound: AudioLinesIcon,
    make_music: MusicIcon,
    make_video: VideoIcon,
    make_pdf: FileTextIcon,
    create_artifact: LayersIcon,
    read_artifact: FileSearchIcon,
    edit_artifact: PencilIcon,
    remember: BrainIcon,
    forget: BrainIcon,
    plan_loop: RepeatIcon,
    keep_finding: NotebookPenIcon,
    run_code: TerminalIcon,
};

/** Tools answer to the model, mostly in JSON. A person needs only the reason of a failure. */
function reasonOf(step: Step) {
    const output = step.status === 'failed' ? (step.detail?.output?.trim() ?? '') : '';

    return /^[[{]/.test(output) ? '' : output;
}

function StepRow({ step }: { step: Step }) {
    const colors = useColors();
    const [open, setOpen] = useState(false);
    const failed = step.status === 'failed';
    const why = reasonOf(step);
    const code = step.detail?.code;
    const Icon = failed ? TriangleAlertIcon : (ICONS[step.tool] ?? PlugIcon);

    return (
        <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
            disabled={why === '' && !code && step.title === ''}
            style={{ paddingVertical: 8, gap: 4 }}
            onPress={() => setOpen(!open)}
        >
            <View style={{ flexDirection: 'row', gap: 9 }}>
                {step.status === 'running' ? (
                    <ActivityIndicator size="small" color={colors.brand} />
                ) : (
                    <Icon size={16} color={failed ? colors.bad : colors.muted} style={{ marginTop: 1.5 }} />
                )}
                <Txt size="small" tone="muted" numberOfLines={open ? undefined : 2} style={{ flex: 1 }}>
                    {stepWords(step)}
                    {step.title ? <Txt size="small">{`  ${step.title}`}</Txt> : null}
                    {failed && <Txt size="small" tone="bad">{`  ${t('did not work')}`}</Txt>}
                    {step.status === 'refused' && `  ${t('you said no')}`}
                </Txt>
            </View>
            {open && code && <Program code={code} printed={failed ? '' : (step.detail?.output ?? '')} />}
            {open && why !== '' && (
                <Txt size="small" tone="muted" style={{ paddingLeft: 25 }}>
                    {why}
                </Txt>
            )}
        </Pressable>
    );
}

/** What the model counted with, so that the numbers can be checked. */
function Program({ code, printed }: { code: string; printed: string }) {
    const { fill } = useColors();
    const block = (label: string, text: string, tone: 'text' | 'muted') => (
        <ScrollView
            nestedScrollEnabled
            accessibilityLabel={label}
            style={[styles.program, { backgroundColor: fill }]}
            contentContainerStyle={{ padding: 12 }}
        >
            <Txt selectable size="small" tone={tone} style={{ fontFamily: FONTS.mono }}>
                {text}
            </Txt>
        </ScrollView>
    );

    return (
        <View style={{ gap: 8, paddingLeft: 25 }}>
            {block(t('Program'), code, 'text')}
            {printed !== '' && block(t('What it printed'), printed, 'muted')}
        </View>
    );
}

export function Steps({ steps: all, growing }: { steps: Step[]; growing: boolean }) {
    const colors = useColors();
    const [open, setOpen] = useState(false);
    // A card or a form speaks for itself.
    const steps = all.filter(
        (step) => step.status !== 'asking' && step.tool !== 'show_form' && step.tool !== 'show_card',
    );
    const last = steps.at(-1);
    if (!last) {
        return null;
    }
    if (steps.length === 1) {
        return <StepRow step={last} />;
    }
    const Chevron = open ? ChevronUpIcon : ChevronDownIcon;

    return (
        <View>
            <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: open }}
                style={styles.row}
                onPress={() => setOpen(!open)}
            >
                {growing && last.status === 'running' && <ActivityIndicator size="small" color={colors.brand} />}
                <Txt size="small" tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>
                    {growing
                        ? `${stepWords(last)} ${last.title}`
                        : tn(steps.length, 'Done in :count step', 'Done in :count steps')}
                </Txt>
                <Chevron size={16} color={colors.muted} />
            </Pressable>
            {open && (
                <View style={[styles.list, { borderLeftColor: colors.line }]}>
                    {steps.map((step) => (
                        <StepRow key={step.call_id} step={step} />
                    ))}
                </View>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    row: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 9 },
    program: { maxHeight: 260, flexGrow: 0, borderRadius: 12 },
    list: { marginLeft: 7, paddingLeft: 14, borderLeftWidth: 1 },
});
