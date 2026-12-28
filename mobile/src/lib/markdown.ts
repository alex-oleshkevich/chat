import MarkdownIt from 'markdown-it';
import type { Token } from 'markdown-it';
import remend from 'remend';

const md = new MarkdownIt({ html: false, linkify: true, breaks: true });

md.inline.ruler.before('link', 'cite', (state, silent) => {
    const found = /^\[(\d{1,3})\](?!\()/.exec(state.src.slice(state.pos, state.pos + 6));
    if (!found || !(state.env as { cites?: boolean }).cites) {
        return false;
    }
    if (!silent) {
        state.push('cite', '', 0).content = found[1];
    }
    state.pos += found[0].length;

    return true;
});

export interface Node {
    type: string;
    text: string;
    /** The language of code, the address of a link, the first number of a list. */
    value: string;
    level: number;
    children: Node[];
}

export interface Block {
    /** The same source gives the same block, so a growing answer draws only its last one again. */
    source: string;
    node: Node;
}

const leaf = (type: string, text = '', value = ''): Node => ({ type, text, value, level: 0, children: [] });

function nest(tokens: Token[]): Node[] {
    const root = leaf('root');
    const open = [root];
    for (const token of tokens) {
        const parent = open[open.length - 1];
        const name = token.type.replace(/_(open|close)$/, '');
        if (token.nesting === 1) {
            const node = leaf(name, '', String(token.attrGet('href') ?? token.attrGet('start') ?? ''));
            node.level = Number(/^h(\d)$/.exec(token.tag)?.[1] ?? 0);
            parent.children.push(node);
            open.push(node);
        } else if (token.nesting === -1) {
            open.pop();
        } else if (token.type === 'inline') {
            parent.children.push(...nest(token.children ?? []));
        } else if (token.type === 'fence' || token.type === 'code_block') {
            parent.children.push(leaf('code', token.content.replace(/\n$/, ''), token.info.trim().split(/\s+/)[0]));
        } else if (token.type === 'image') {
            // A remote picture would tell its server that this answer was opened, so it stays a link.
            const source = String(token.attrGet('src') ?? '');
            const link = leaf('link', '', source);
            link.children.push(leaf('text', token.content || source));
            parent.children.push(link);
        } else {
            parent.children.push(leaf(token.type, token.content));
        }
    }

    return root.children;
}

export function blocksOf(text: string, { growing = false, cites = false } = {}): Block[] {
    const source = growing ? remend(text, { linkMode: 'text-only' }) : text;
    const lines = source.split('\n');
    const tokens = md.parse(source, { cites });
    const blocks: Block[] = [];
    let start = 0;
    tokens.forEach((token, index) => {
        if (token.level !== 0 || token.nesting === 1) {
            return;
        }
        const [from, to] = tokens[start].map ?? [0, 0];
        for (const node of nest(tokens.slice(start, index + 1))) {
            blocks.push({ source: lines.slice(from, to).join('\n'), node });
        }
        start = index + 1;
    });
    // Half of a table header still looks like text with bars.
    if (growing && blocks.at(-1)?.node.type === 'paragraph' && blocks.at(-1)?.source.startsWith('|')) {
        blocks.pop();
    }

    return blocks;
}

export function wordsOf(node: Node): string {
    return node.text + node.children.map(wordsOf).join('');
}
