import { useQuery } from '@tanstack/react-query';
import { ChevronLeftIcon, ChevronRightIcon, GlobeIcon, XIcon } from 'lucide-react-native';
import { useEffect, useRef } from 'react';
import { Linking, ScrollView, View, type ScrollViewInstance } from 'react-native';

import { Button, IconButton, Txt, Waiting } from '@/components/ui';
import { reason, send } from '@/lib/api';
import { shortDate, t } from '@/lib/i18n';
import { closest, type Source } from '@/lib/sources';
import { useColors } from '@/lib/theme';
import type { Message } from '@/types';

export interface Cited {
    message: Message;
    number: number;
    /** The words of the answer that rest on this source. */
    sentence: string;
}

interface SourceViewProps {
    chatUid: string;
    cited: Cited;
    onNumber: (number: number) => void;
    onClose: () => void;
}

export function SourceView({ chatUid, cited: { message, number, sentence }, onNumber, onClose }: SourceViewProps) {
    const colors = useColors();
    const scroll = useRef<ScrollViewInstance>(null);
    const position = message.sources.findIndex((source) => source.number === number);
    const { data, error } = useQuery({
        queryKey: ['source', message.id, number],
        queryFn: () => send<Source>('GET', `/chats/${chatUid}/messages/${message.id}/sources/${number}`),
        staleTime: Infinity,
    });
    const paragraphs = data?.text.split(/\n+/).filter((paragraph) => paragraph.trim() !== '') ?? [];
    const best = closest(paragraphs, sentence);

    useEffect(() => scroll.current?.scrollTo({ y: 0, animated: false }), [number]);

    return (
        <View style={{ flex: 1, backgroundColor: colors.background }}>
            <View
                style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    paddingLeft: 20,
                    paddingRight: 8,
                    paddingVertical: 6,
                }}
            >
                <Txt size="small" tone="muted" style={{ flex: 1 }}>
                    {t('Source :number of :total', { number: position + 1, total: message.sources.length })}
                </Txt>
                <IconButton
                    icon={ChevronLeftIcon}
                    label={t('Previous source')}
                    disabled={position <= 0}
                    onPress={() => onNumber(message.sources[position - 1].number)}
                />
                <IconButton
                    icon={ChevronRightIcon}
                    label={t('Next source')}
                    disabled={position >= message.sources.length - 1}
                    onPress={() => onNumber(message.sources[position + 1].number)}
                />
                <IconButton icon={XIcon} label={t('Close')} onPress={onClose} />
            </View>
            {!data && !error && <Waiting />}
            {error && (
                <Txt tone="bad" style={{ padding: 20 }}>
                    {reason(error)}
                </Txt>
            )}
            {data && (
                <>
                    <ScrollView
                        ref={scroll}
                        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24, gap: 12 }}
                    >
                        <View>
                            <Txt size="title" weight="bold">
                                {data.title}
                            </Txt>
                            <Txt size="small" tone="muted">
                                {`${/^https?:\/\/([^/?#]+)/.exec(data.url)?.[1] ?? data.url}, ${shortDate(data.read_at)}`}
                            </Txt>
                        </View>
                        {paragraphs.map((paragraph, index) => (
                            <View
                                key={index}
                                onLayout={({ nativeEvent }) => {
                                    if (index === best) {
                                        scroll.current?.scrollTo({ y: nativeEvent.layout.y - 90, animated: false });
                                    }
                                }}
                            >
                                <Txt
                                    selectable
                                    tone={index === best ? 'text' : 'muted'}
                                    style={index === best && { backgroundColor: colors.mark }}
                                >
                                    {paragraph}
                                </Txt>
                            </View>
                        ))}
                    </ScrollView>
                    <View style={{ padding: 16 }}>
                        <Button kind="plain" icon={GlobeIcon} onPress={() => void Linking.openURL(data.url)}>
                            {t('Open the site')}
                        </Button>
                    </View>
                </>
            )}
        </View>
    );
}
