import type { Message } from '@/types';

export interface Source {
    url: string;
    title: string;
    text: string;
    read_at: number;
}

/** The only addresses a report may link to, one in a line. Other answers link anywhere. */
export const linksIn = ({ research, sources }: Message) =>
    research ? sources.map(({ url }) => url).join('\n') : undefined;

const wordsOf = (text: string) => new Set(text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu));

/** The paragraph that shares the most words with the sentence. */
export function closest(paragraphs: string[], sentence: string) {
    const wanted = wordsOf(sentence);
    let best = { index: -1, score: 1 };
    paragraphs.forEach((paragraph, index) => {
        const score = [...wordsOf(paragraph)].filter((word) => wanted.has(word)).length;
        if (score > best.score) {
            best = { index, score };
        }
    });

    return best.index;
}
