import { render } from '@/lib/markdown';
import { linksIn } from '@/lib/sources';
import type { Message } from '@/types';

const BORDER = '1px solid #999';

/** The answer as a page of its own: without our buttons and classes, which mean nothing to Word or a letter. */
function pageOf(message: Message) {
    const { content, sources } = message;
    const blocks = render(content, sources.length > 0, linksIn(message)).map(({ html, code }) => {
        if (!code) {
            return html;
        }
        const pre = document.createElement('pre');
        pre.append(Object.assign(document.createElement('code'), { textContent: code.text.replace(/\n$/, '') }));

        return pre.outerHTML;
    });
    const { body } = new DOMParser().parseFromString(blocks.join(''), 'text/html');

    for (const cite of body.querySelectorAll<HTMLElement>('[data-source]')) {
        const url = sources.find(({ number }) => number === Number(cite.dataset.source))?.url;
        const link = document.createElement(url ? 'a' : 'span');
        link.textContent = `[${cite.dataset.source}]`;
        if (url) {
            link.setAttribute('href', url);
        }
        cite.replaceWith(link);
    }
    // Editors do not understand our formulas, and their source says more than letters without places.
    for (const formula of body.querySelectorAll('.katex')) {
        formula.replaceWith(formula.querySelector('annotation')?.textContent ?? formula.textContent);
    }
    for (const box of body.querySelectorAll('input')) {
        box.replaceWith(box.hasAttribute('checked') ? '☑ ' : '☐ ');
    }
    for (const table of body.querySelectorAll('table')) {
        table.setAttribute('border', '1');
        table.style.borderCollapse = 'collapse';
        table.parentElement?.replaceWith(table);
        for (const cell of table.querySelectorAll<HTMLElement>('th, td')) {
            cell.style.border = BORDER;
            cell.style.padding = '4px 8px';
        }
    }
    for (const link of body.querySelectorAll('a')) {
        link.setAttribute('href', new URL(link.getAttribute('href') ?? '', location.href).href);
        link.removeAttribute('target');
        link.removeAttribute('rel');
    }

    return body.innerHTML;
}

async function wordsAt(url: string) {
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(response.statusText);
    }

    return response.text();
}

/** A plain field gets the Markdown, an editor of documents gets headings, lists and tables. */
export async function copyAnswer(message: Message, url: string) {
    // The server takes strange links out of a report. A messenger would open them by itself to show a preview.
    const text = message.research ? wordsAt(`${url}/download?format=md`) : Promise.resolve(message.content);
    try {
        const kinds = { 'text/plain': text, 'text/html': pageOf(message) };
        await navigator.clipboard.write([
            new ClipboardItem(
                Object.fromEntries(
                    Object.entries(kinds).map(([type, value]) => [
                        type,
                        Promise.resolve(value).then((words) => new Blob([words], { type })),
                    ]),
                ),
            ),
        ]);
    } catch {
        await navigator.clipboard.writeText(await text);
    }
}
