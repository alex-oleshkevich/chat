import { tex } from '@mdit/plugin-tex';
import MarkdownIt from 'markdown-it';
import type { Token } from 'markdown-it';
import remend from 'remend';

import { t } from '@/lib/i18n';
import { math } from '@/lib/math';

export interface Block {
    html: string;
    code?: { text: string; language: string };
}

const md = new MarkdownIt({ html: false, linkify: true, breaks: true }).use(tex, {
    render: (text, display) => math.render(text, display),
    delimiters: 'all',
});
const escape = md.utils.escapeHtml;

const openLink = (href: string) =>
    href.startsWith('/') && !href.startsWith('//')
        ? `<a href="${escape(href)}">`
        : `<a href="${escape(href)}" target="_blank" rel="noopener noreferrer nofollow">`;

/** A page may talk the model into a link that carries away what it knows, so a report links only to its sources. */
const isStrange = (href: string, { links }: Env) => links !== undefined && !links.has(href);

md.renderer.rules.link_open = (tokens, index, _, context) => {
    const env = context as Env;
    const href = String(tokens[index].attrGet('href') ?? '');
    env.closes = !isStrange(href, env);

    return env.closes ? openLink(href) : '';
};
md.renderer.rules.link_close = (_tokens, _index, _options, env) => ((env as Env).closes ? '</a>' : '');
// A remote picture would tell its server that this answer was opened, so it stays a link.
md.renderer.rules.image = (tokens, index, options, env, self) => {
    const source = String(tokens[index].attrGet('src') ?? '');
    const text = self.renderInlineAsText(tokens[index].children ?? [], options, env);

    if (isStrange(source, env as Env)) {
        return escape(text);
    }

    return `${openLink(source)}${escape(text || source)}</a>`;
};
md.renderer.rules.table_open = () => '<div class="table-scroll" tabindex="0"><table>';
md.renderer.rules.table_close = () => '</table></div>';
md.renderer.rules.fence = md.renderer.rules.code_block = (tokens, index) =>
    `<div class="code"><div class="code-head"><span>${escape(languageOf(tokens[index]))}</span>` +
    `<button type="button" data-copy>${escape(t('Copy'))}</button></div>` +
    `<pre tabindex="0"><code>${escape(tokens[index].content)}</code></pre></div>`;

md.inline.ruler.before('link', 'cite', (state, silent) => {
    const { cites } = state.env as unknown as Env;
    const found = cites ? /^\[(\d{1,3}(?:, ?\d{1,3})*)\](?!\()/.exec(state.src.slice(state.pos, state.pos + 64)) : null;
    if (!found) {
        return false;
    }
    if (!silent) {
        for (const number of found[1].split(',')) {
            state.push('cite', '', 0).content = number.trim();
        }
    }
    state.pos += found[0].length;

    return true;
});
md.renderer.rules.cite = (tokens, index) => {
    const number = tokens[index].content;

    return `<button type="button" class="cite" data-source="${number}" aria-label="${escape(t('Source :number', { number }))}">${number}</button>`;
};

md.core.ruler.after('inline', 'tasks', ({ tokens, Token }) => {
    tokens.forEach(({ children }, index) => {
        const item = tokens[index - 2];
        const first = children?.[0];
        const box = first?.type === 'text' ? /^\[([ xX])\] /.exec(first.content) : null;
        if (!children || !first || !box || item?.type !== 'list_item_open') {
            return;
        }
        first.content = first.content.slice(box[0].length);
        item.attrJoin('class', 'task');
        const input = new Token('html_inline', '', 0);
        input.content = `<input type="checkbox" aria-label="${escape(t('Done'))}" disabled${box[1] === ' ' ? '' : ' checked'}>`;
        children.unshift(input);
    });
});

type Env = {
    cites: boolean;
    links?: ReadonlySet<string>;
    /** The open link has to be closed. */
    closes?: boolean;
};

const linksOf = (links?: string) =>
    links === undefined ? undefined : new Set(links.split('\n').flatMap((url) => [url, md.normalizeLink(url)]));

function languageOf(token: Token) {
    return token.info.trim().split(/\s+/)[0] ?? '';
}

function split(source: string, cites: boolean, links?: ReadonlySet<string>) {
    const env: Env = { cites, links };
    const tokens = md.parse(source, env);
    const parts: { block: Block; line: number }[] = [];
    let start = 0;

    tokens.forEach((token, index) => {
        if (token.level !== 0 || token.nesting === 1) {
            return;
        }

        const first = tokens[start];
        const code =
            token.type === 'fence' || token.type === 'code_block'
                ? { text: token.content, language: languageOf(token) }
                : undefined;
        const html = code ? '' : md.renderer.render(tokens.slice(start, index + 1), md.options, env);
        parts.push({ block: { html, code }, line: first.map?.[0] ?? 0 });
        start = index + 1;
    });

    return parts;
}

function offsetOfLine(text: string, line: number) {
    let offset = 0;
    for (let passed = 0; passed < line; passed++) {
        offset = text.indexOf('\n', offset) + 1;
    }

    return offset;
}

export function render(text: string, cites: boolean, links?: string): Block[] {
    return split(text, cites, linksOf(links)).map((part) => part.block);
}

/** Parses a growing answer: finished blocks are kept, only the last one is read again. */
export class GrowingMarkdown {
    private seen = '';
    private finished: Block[] = [];
    private offset = 0;

    private readonly links?: ReadonlySet<string>;

    constructor(
        private readonly cites: boolean,
        links?: string,
    ) {
        this.links = linksOf(links);
    }

    update(raw: string): Block[] {
        const text = raw.replaceAll('\r\n', '\n');
        if (!text.startsWith(this.seen)) {
            this.finished = [];
            this.offset = 0;
        }
        this.seen = text;

        const tail = text.slice(this.offset);
        const parts = split(remend(tail, { linkMode: 'text-only' }), this.cites, this.links);
        const last = parts.pop();
        if (!last) {
            return this.finished;
        }
        if (parts.length > 0) {
            this.finished = [...this.finished, ...parts.map((part) => part.block)];
            this.offset += offsetOfLine(tail, last.line);
        }

        // Half of a table header still looks like text with bars.
        return last.block.html.startsWith('<p>|') ? this.finished : [...this.finished, last.block];
    }
}
