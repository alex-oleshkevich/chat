import * as Clipboard from 'expo-clipboard';
import { CheckIcon, CopyIcon } from 'lucide-react-native';
import { memo, useMemo, useState, type ReactNode } from 'react';
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';

import { IconButton, Txt, type TxtProps } from '@/components/ui';
import { t } from '@/lib/i18n';
import { blocksOf, wordsOf, type Block, type Node } from '@/lib/markdown';
import { FONTS, useColors, type Colors } from '@/lib/theme';

type Cite = (number: number, sentence: string) => void;

interface MarkdownProps {
    text: string;
    growing?: boolean;
    onCite?: Cite;
}

export function Markdown({ text, growing, onCite }: MarkdownProps) {
    const cites = onCite !== undefined;
    const blocks = useMemo(() => blocksOf(text, { growing, cites }), [text, growing, cites]);

    return (
        <View style={{ gap: 12 }}>
            {blocks.map((block, index) => (
                <BlockView key={index} block={block} onCite={onCite} />
            ))}
        </View>
    );
}

const BlockView = memo(
    function BlockView({ block, onCite }: { block: Block; onCite?: Cite }) {
        return <Part node={block.node} onCite={onCite} />;
    },
    (before, after) => before.block.source === after.block.source && before.onCite === after.onCite,
);

function Part({ node, onCite }: { node: Node; onCite?: Cite }) {
    const colors = useColors();
    const parts = () => node.children.map((child, index) => <Part key={index} node={child} onCite={onCite} />);

    switch (node.type) {
        case 'heading':
            return (
                <Words
                    node={node}
                    onCite={onCite}
                    size={node.level <= 2 ? 'title' : 'body'}
                    weight="bold"
                    accessibilityRole="header"
                    style={{ marginTop: 6 }}
                />
            );
        case 'bullet_list':
        case 'ordered_list':
            return (
                <View style={{ gap: 6 }}>
                    {node.children.map((item, index) => (
                        <View key={index} style={{ flexDirection: 'row', gap: 8 }}>
                            <Txt tone="muted" style={{ minWidth: 16, fontVariant: ['tabular-nums'] }}>
                                {node.type === 'bullet_list' ? '•' : `${Number(node.value || 1) + index}.`}
                            </Txt>
                            <View style={{ flex: 1, gap: 6 }}>
                                <Part node={item} onCite={onCite} />
                            </View>
                        </View>
                    ))}
                </View>
            );
        case 'list_item':
            return parts();
        case 'blockquote':
            return <View style={[styles.quote, { borderLeftColor: colors.brandMid }]}>{parts()}</View>;
        case 'code':
            return <Code text={node.text} language={node.value} />;
        case 'table':
            return <Table node={node} onCite={onCite} />;
        case 'hr':
            return <View style={{ height: 1, marginVertical: 6, backgroundColor: colors.line }} />;
        default:
            return <Words node={node} onCite={onCite} />;
    }
}

function Words({ node, onCite, ...rest }: { node: Node; onCite?: Cite } & TxtProps) {
    const colors = useColors();

    return (
        <Txt selectable {...rest}>
            {inline(node.children, colors, onCite, wordsOf(node))}
        </Txt>
    );
}

function inline(nodes: Node[], colors: Colors, onCite: Cite | undefined, sentence: string): ReactNode[] {
    return nodes.map((node, index) => {
        const inner = () => inline(node.children, colors, onCite, sentence);
        switch (node.type) {
            case 'softbreak':
            case 'hardbreak':
                return '\n';
            case 'strong':
                return (
                    <Text key={index} style={{ fontFamily: FONTS.bold }}>
                        {inner()}
                    </Text>
                );
            case 'em':
                return (
                    <Text key={index} style={{ fontStyle: 'italic' }}>
                        {inner()}
                    </Text>
                );
            case 's':
                return (
                    <Text key={index} style={{ textDecorationLine: 'line-through' }}>
                        {inner()}
                    </Text>
                );
            case 'code_inline':
                return (
                    <Text key={index} style={{ fontFamily: FONTS.mono, backgroundColor: colors.fill }}>
                        {node.text}
                    </Text>
                );
            case 'link':
                return (
                    <Text
                        key={index}
                        accessibilityRole="link"
                        style={{ color: colors.brand }}
                        onPress={() => follow(node.value)}
                    >
                        {inner()}
                    </Text>
                );
            case 'cite':
                return (
                    <Txt
                        key={index}
                        size="tiny"
                        weight="medium"
                        tone="brand"
                        accessibilityRole="button"
                        accessibilityLabel={t('Source :number', { number: node.text })}
                        style={{ backgroundColor: colors.brandSoft }}
                        onPress={() => onCite?.(Number(node.text), sentence)}
                    >
                        {`\u2009${node.text}\u2009`}
                    </Txt>
                );
            default:
                return node.text;
        }
    });
}

// The words of a model must not open other apps by addresses of their own.
function follow(address: string) {
    if (/^(https?:|mailto:|tel:)/i.test(address)) {
        void Linking.openURL(address).catch(() => undefined);
    }
}

function Code({ text, language }: { text: string; language: string }) {
    const colors = useColors();
    const [copied, setCopied] = useState(false);

    async function copy() {
        await Clipboard.setStringAsync(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
    }

    return (
        <View style={{ borderRadius: 14, backgroundColor: colors.fill }}>
            <View style={styles.codeHead}>
                <Txt size="tiny" tone="muted">
                    {language}
                </Txt>
                <IconButton
                    small
                    icon={copied ? CheckIcon : CopyIcon}
                    label={copied ? t('Copied') : t('Copy')}
                    onPress={() => void copy()}
                />
            </View>
            <ScrollView horizontal contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: 14 }}>
                <Txt selectable style={{ fontFamily: FONTS.mono, fontSize: 13, lineHeight: 19 }}>
                    {text}
                </Txt>
            </ScrollView>
        </View>
    );
}

const LETTER = 8.4;

function Table({ node, onCite }: { node: Node; onCite?: Cite }) {
    const colors = useColors();
    const [room, setRoom] = useState(0);
    const rows = node.children.flatMap((part) => part.children);
    const widths = (rows[0]?.children ?? []).map((_, column) => {
        const longest = Math.max(...rows.map((row) => wordsOf(row.children[column] ?? row).length));

        return Math.min(240, Math.max(56, longest * LETTER + 24));
    });
    const spare = Math.max(0, room - widths.reduce((sum, width) => sum + width, 0)) / widths.length;

    return (
        <View onLayout={({ nativeEvent }) => setRoom(nativeEvent.layout.width)}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View>
                    {rows.map((row, index) => (
                        <View key={index} style={[styles.tableRow, { borderBottomColor: colors.line }]}>
                            {row.children.map((cell, column) => (
                                <View
                                    key={column}
                                    style={{ width: widths[column] + spare, padding: 8, paddingLeft: 0 }}
                                >
                                    <Words
                                        node={cell}
                                        onCite={onCite}
                                        size="small"
                                        tone={index === 0 ? 'muted' : 'text'}
                                        weight={column === 0 && index > 0 ? 'medium' : 'normal'}
                                    />
                                </View>
                            ))}
                        </View>
                    ))}
                </View>
            </ScrollView>
        </View>
    );
}

const styles = StyleSheet.create({
    quote: { borderLeftWidth: 3, paddingLeft: 12, gap: 8 },
    codeHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 14 },
    tableRow: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth },
});
