import MarkdownIt from 'markdown-it';
import type { Token } from 'markdown-it';
import remend from 'remend';

import { t } from '@/lib/i18n';

export interface Block {
    html: string;
    code?: { text: string; language: string };
}

const md = new MarkdownIt({ html: false, linkify: true });
const escape = md.utils.escapeHtml;

const openLink = (href: string) => `<a href="${escape(href)}" target="_blank" rel="noopener noreferrer nofollow">`;

md.renderer.rules.link_open = (tokens, index) => openLink(String(tokens[index].attrGet('href') ?? ''));
// A remote picture would tell its server that this answer was opened, so it stays a link.
md.renderer.rules.image = (tokens, index, options, env, self) => {
    const source = String(tokens[index].attrGet('src') ?? '');
    const text = self.renderInlineAsText(tokens[index].children ?? [], options, env);

    return `${openLink(source)}${escape(text || source)}</a>`;
};
md.renderer.rules.table_open = () => '<div class="table-scroll" tabindex="0"><table>';
md.renderer.rules.table_close = () => '</table></div>';
md.renderer.rules.fence = md.renderer.rules.code_block = (tokens, index) =>
    `<div class="code"><div class="code-head"><span>${escape(languageOf(tokens[index]))}</span>` +
    `<button type="button" data-copy>${escape(t('Copy'))}</button></div>` +
    `<pre tabindex="0"><code>${escape(tokens[index].content)}</code></pre></div>`;

function languageOf(token: Token) {
    return token.info.trim().split(/\s+/)[0] ?? '';
}

function split(source: string) {
    const env = {};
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

export function render(text: string): Block[] {
    return split(text).map((part) => part.block);
}

/** Parses a growing answer: finished blocks are kept, only the last one is read again. */
export class GrowingMarkdown {
    private seen = '';
    private finished: Block[] = [];
    private offset = 0;

    update(raw: string): Block[] {
        const text = raw.replaceAll('\r\n', '\n');
        if (!text.startsWith(this.seen)) {
            this.finished = [];
            this.offset = 0;
        }
        this.seen = text;

        const tail = text.slice(this.offset);
        const parts = split(remend(tail, { linkMode: 'text-only' }));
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
