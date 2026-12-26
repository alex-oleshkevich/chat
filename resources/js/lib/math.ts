import type { default as Katex } from 'katex';

let katex: typeof Katex | undefined;
let loading = false;
const listeners = new Set<() => void>();

const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/** Formulas are rare and their library is large, so it is loaded by the first formula. */
export const math = {
    render(tex: string, displayMode: boolean) {
        if (katex) {
            return katex.renderToString(tex, { displayMode, throwOnError: false, trust: false, maxExpand: 500 });
        }
        if (!loading) {
            loading = true;
            void Promise.all([import('katex'), import('katex/dist/katex.min.css')]).then(([module]) => {
                katex = module.default;
                listeners.forEach((listener) => listener());
            });
        }

        return `<code>${escape(tex)}</code>`;
    },
    subscribe: (listener: () => void) => {
        listeners.add(listener);

        return () => listeners.delete(listener);
    },
    ready: () => katex !== undefined,
};
