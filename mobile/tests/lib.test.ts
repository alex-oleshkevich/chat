import assert from 'node:assert/strict';
import { test } from 'node:test';

import { merge } from '../../resources/js/lib/merge.ts';
import { chatOf, stepOf } from '../src/lib/links.ts';
import { blocksOf, wordsOf } from '../src/lib/markdown.ts';
import { EventReader } from '../src/lib/sse.ts';
import { before, placeOf, secondsOf } from '../src/lib/track.ts';

test('events come whole however the network cuts them', () => {
    const stream = 'event: chat\nid: 7\ndata: {"type":"delta"}\n\n: still here\n\nevent: gone\ndata: \n\n';
    for (const size of [1, 5, 1000]) {
        const reader = new EventReader();
        const events = [];
        for (let at = 0; at < stream.length; at += size) {
            events.push(...reader.read(stream.slice(at, at + size)));
        }
        assert.deepEqual(events, [
            { event: 'chat', id: '7', data: '{"type":"delta"}' },
            { event: 'gone', data: '' },
        ]);
    }
});

test('finished blocks of a growing answer stay the same', () => {
    const [before, after] = ['# One\n\nTwo **thr', '# One\n\nTwo **three** four'].map((text) =>
        blocksOf(text, { growing: true }),
    );

    assert.equal(before[0].source, after[0].source);
    assert.equal(wordsOf(before[1].node), 'Two thr');
    assert.equal(blocksOf('Text\n\n| Item | Pri', { growing: true }).length, 1);
});

test('sources are marked only in answers that have them', () => {
    const cited = blocksOf('Until 14 March [2].', { cites: true })[0].node.children;

    assert.deepEqual(
        cited.map(({ type, text }) => [type, text]),
        [
            ['text', 'Until 14 March '],
            ['cite', '2'],
            ['text', '.'],
        ],
    );
    assert.equal(wordsOf(blocksOf('Until 14 March [2].')[0].node), 'Until 14 March [2].');
});

test('remote pictures of an answer are not loaded', () => {
    const [picture] = blocksOf('![Cup](https://example.com/cup.png)')[0].node.children;

    assert.deepEqual([picture.type, picture.value], ['link', 'https://example.com/cup.png']);
});

test('a notice points to its chat and to the step that waits', () => {
    assert.deepEqual(chatOf('/c/abc?at=12'), { uid: 'abc', message: 12 });
    assert.deepEqual(chatOf('/c/abc'), { uid: 'abc', message: undefined });
    assert.equal(chatOf('/loops/abc'), undefined);
    assert.deepEqual(stepOf('step:12:call:1'), { message: 12, call: 'call:1' });
    assert.equal(stepOf('login:3'), undefined);
});

test('words typed on two devices are both kept', () => {
    assert.equal(merge('', 'mine', ''), 'mine');
    assert.equal(merge('old', 'old', 'theirs'), 'theirs');
    assert.equal(merge('old', 'old and new', 'old'), 'old and new');
    assert.equal(merge('milk', 'milk, bread', 'buy milk'), 'buy milk, bread');
    assert.equal(merge('', 'mine', 'theirs'), 'theirs\n\nmine');
    assert.equal(merge('$&', '$& more', 'so $&'), 'so $& more');
});

test('a moment of an answer read aloud falls into its part', () => {
    const parts = { letters: [150, 300, 150], seconds: [20, undefined, undefined] };

    assert.equal(secondsOf(parts, 1), 40);
    assert.equal(before(parts, 3), 80);
    assert.deepEqual(placeOf(parts, 0), { part: 0, share: 0 });
    assert.deepEqual(placeOf(parts, 40), { part: 1, share: 0.5 });
    assert.deepEqual(placeOf(parts, 999), { part: 2, share: 0.99 });
    assert.equal(secondsOf({ letters: [30], seconds: [undefined] }, 0), 2);
});
