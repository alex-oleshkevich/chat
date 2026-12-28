import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useDeferredValue, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';

import { Marked, SearchField } from '@/components/search';
import { Card, Line, Row, Sheet, Txt, Waiting } from '@/components/ui';
import { reason, send } from '@/lib/api';
import { shortDate, t } from '@/lib/i18n';

interface Mark {
    id: number;
    /** A question, or the text around the words with the words marked. */
    text: string;
    created_at: number;
}

interface ContentsProps {
    uid: string;
    onFind: (id: number) => void;
    onClose: () => void;
}

/** The questions of the whole chat and the search in it, the part that is not loaded included. */
export function Contents({ uid, onFind, onClose }: ContentsProps) {
    const { height } = useWindowDimensions();
    const [text, setText] = useState('');
    const query = useDeferredValue(text.trim());
    const { data, error } = useQuery({
        queryKey: ['inside', uid, query],
        // The chat may have grown since the last time.
        gcTime: 0,
        placeholderData: keepPreviousData,
        queryFn: ({ signal }) =>
            send<Mark[]>('GET', `/chats/${uid}/search?q=${encodeURIComponent(query)}`, undefined, signal),
    });

    return (
        <Sheet
            open
            title={t('Contents and search in this chat')}
            onClose={onClose}
            head={<SearchField value={text} label={t('Find in this chat')} onChange={setText} />}
        >
            {/* The sheet keeps its height while the words are typed. */}
            <View style={{ minHeight: height * 0.6 }}>
                {data === undefined && !error && <Waiting />}
                {error && <Txt tone="muted">{reason(error)}</Txt>}
                {data?.length === 0 && <Txt tone="muted">{t('Nothing found')}</Txt>}
                {data !== undefined && data.length > 0 && (
                    <Card>
                        {data.map((mark, index) => (
                            <View key={mark.id}>
                                {index > 0 && <Line />}
                                <Row
                                    title={<Marked text={mark.text} />}
                                    end={
                                        <Txt size="tiny" tone="muted">
                                            {shortDate(mark.created_at)}
                                        </Txt>
                                    }
                                    onPress={() => {
                                        onClose();
                                        onFind(mark.id);
                                    }}
                                />
                            </View>
                        ))}
                    </Card>
                )}
            </View>
        </Sheet>
    );
}
