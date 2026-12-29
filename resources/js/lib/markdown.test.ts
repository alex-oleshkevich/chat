import { expect, test } from 'vite-plus/test';

import { render } from '@/lib/markdown';

const sourcesIn = (text: string) =>
    [...render(text, true)[0].html.matchAll(/data-source="(\d+)"/g)].map(([, number]) => number);

test('sources in one pair of brackets are told apart', () => {
    expect(sourcesIn('It is so [7], and so [7, 12,17].')).toEqual(['7', '7', '12', '17']);
    expect(sourcesIn('Not these: [7, x], [1234], [2, 6](https://a.example) and `[2, 6]`.')).toEqual([]);
});
