import { createCssVariablesTheme, createHighlighterCore } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import { bundledLanguages } from 'shiki/langs';

const theme = createCssVariablesTheme({ name: 'chat', variablePrefix: '--code-' });
const ready = createHighlighterCore({
    themes: [theme],
    langs: [],
    engine: createJavaScriptRegexEngine({ forgiving: true }),
});

async function highlight(text: string, language: string) {
    const load = bundledLanguages[language as keyof typeof bundledLanguages];
    if (!load) {
        return null;
    }

    const highlighter = await ready;
    await highlighter.loadLanguage(load);
    const html = highlighter.codeToHtml(text, { lang: language, theme: 'chat' });

    return html.slice(html.indexOf('<code>') + 6, html.lastIndexOf('</code>'));
}

self.onmessage = async ({ data }: MessageEvent<{ id: number; text: string; language: string }>) => {
    const html = await highlight(data.text, data.language).catch(() => null);
    self.postMessage({ id: data.id, html });
};
