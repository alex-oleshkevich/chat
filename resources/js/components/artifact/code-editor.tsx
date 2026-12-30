import { indentWithTab } from '@codemirror/commands';
import { html } from '@codemirror/lang-html';
import { HighlightStyle, LanguageDescription, syntaxHighlighting } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { Compartment, EditorState } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { basicSetup } from 'codemirror';
import { useEffect, useEffectEvent, useImperativeHandle, useRef, type Ref } from 'react';

import { t } from '@/lib/i18n';
import type { ArtifactKind } from '@/types';

export interface CodeHandle {
    letGo: () => void;
}

interface CodeEditorProps {
    kind: ArtifactKind;
    title: string;
    value: string;
    readOnly: boolean;
    onChange: (value: string) => void;
    onSelect: (selected?: { words: string; from: number; to: number }) => void;
    ref?: Ref<CodeHandle>;
}

const colors = syntaxHighlighting(
    HighlightStyle.define([
        { tag: [tags.keyword, tags.tagName, tags.heading, tags.modifier], color: 'var(--code-token-keyword)' },
        { tag: [tags.string, tags.attributeValue, tags.regexp], color: 'var(--code-token-string)' },
        {
            tag: [tags.number, tags.bool, tags.null, tags.atom, tags.unit, tags.color],
            color: 'var(--code-token-constant)',
        },
        {
            tag: [tags.attributeName, tags.function(tags.variableName), tags.className, tags.typeName],
            color: 'var(--code-token-function)',
        },
        { tag: [tags.comment, tags.meta], color: 'var(--code-token-comment)' },
        { tag: [tags.punctuation, tags.angleBracket], color: 'var(--code-token-punctuation)' },
        { tag: [tags.link, tags.url], color: 'var(--code-token-link)' },
        { tag: tags.strong, fontWeight: '600' },
        { tag: tags.emphasis, fontStyle: 'italic' },
    ]),
);

const look = EditorView.theme({
    '&': { height: '100%', color: 'var(--code-foreground)', fontSize: '13px' },
    '&.cm-focused': { outline: 'none' },
    '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.65' },
    '.cm-content': { padding: '12px 0', caretColor: 'var(--foreground)' },
    '.cm-cursor': { borderLeftColor: 'var(--foreground)' },
    '.cm-gutters': { backgroundColor: 'transparent', color: 'var(--muted-foreground)', border: 'none' },
    '@media (pointer: coarse)': {
        '.cm-scroller, .cm-textfield': { fontSize: '16px' },
        // The buttons that close the search and the jump to a line stand over the right edge.
        '.cm-panel.cm-search, .cm-dialog': { paddingRight: '44px' },
        // On a turned phone the search can be taller than the editor.
        '.cm-panels': { maxHeight: '100%', overflowY: 'auto' },
        '.cm-button, .cm-textfield, .cm-panel label, .cm-panel [name=close], .cm-dialog-close': {
            minWidth: '40px',
            minHeight: '40px',
        },
    },
    // The selection lies under the text, so the line above it must let it through.
    '.cm-activeLine, .cm-activeLineGutter': {
        backgroundColor: 'color-mix(in oklab, var(--foreground) 5%, transparent)',
    },
    '.cm-selectionMatch': { backgroundColor: 'color-mix(in oklab, var(--brand) 14%, transparent)' },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': {
        backgroundColor: 'color-mix(in oklab, var(--brand) 24%, transparent)',
    },
    '.cm-panels': { backgroundColor: 'var(--card)', color: 'var(--foreground)' },
    '.cm-textfield, .cm-button': {
        backgroundColor: 'var(--accent)',
        backgroundImage: 'none',
        border: 'none',
        borderRadius: '8px',
        padding: '4px 8px',
    },
    '.cm-tooltip': { backgroundColor: 'var(--card)', color: 'var(--foreground)', border: '1px solid var(--border)' },
});

const phrases = () => ({
    Find: t('Find'),
    Replace: t('Replace'),
    next: t('Next'),
    previous: t('Previous'),
    all: t('All'),
    'match case': t('Match case'),
    regexp: t('Pattern'),
    'by word': t('Whole words'),
    replace: t('Replace'),
    'replace all': t('Replace all'),
    close: t('Close'),
});

function languageOf(kind: ArtifactKind, title: string) {
    const name = { page: 'x.html', drawing: 'x.xml', document: 'x.md', sheet: 'x.json', diagram: '', code: title }[
        kind
    ];

    return LanguageDescription.matchFilename(languages, name);
}

export default function CodeEditor({ kind, title, value, readOnly, onChange, onSelect, ref }: CodeEditorProps) {
    const box = useRef<HTMLDivElement>(null);
    const view = useRef<EditorView>(undefined);
    const lock = useRef(new Compartment());
    const changed = useEffectEvent(onChange);
    const selected = useEffectEvent(onSelect);
    const first = useEffectEvent(() => ({ value, readOnly }));

    useEffect(() => {
        const start = first();
        const speech = new Compartment();
        const editor = new EditorView({
            parent: box.current!,
            doc: start.value,
            extensions: [
                basicSetup,
                // Where nothing can be typed, Tab goes on to the next control.
                keymap.of([
                    { ...indentWithTab, run: (editor) => !editor.state.readOnly && indentWithTab.run!(editor) },
                ]),
                EditorView.lineWrapping,
                EditorView.contentAttributes.of({ 'aria-label': t('Source text') }),
                EditorState.phrases.of(phrases()),
                look,
                colors,
                speech.of(kind === 'page' ? html() : []),
                lock.current.of(EditorState.readOnly.of(start.readOnly)),
                EditorView.updateListener.of((update) => {
                    if (update.docChanged) {
                        changed(update.state.doc.toString());
                    }
                    if (update.selectionSet || update.docChanged) {
                        const { from, to } = update.state.selection.main;
                        const { doc } = update.state;
                        selected(
                            from === to
                                ? undefined
                                : {
                                      words: doc.sliceString(from, to),
                                      from: doc.lineAt(from).number,
                                      to: doc.lineAt(to).number,
                                  },
                        );
                    }
                }),
            ],
        });
        view.current = editor;
        if (kind !== 'page') {
            void languageOf(kind, title)
                ?.load()
                .then(
                    (language) => view.current === editor && editor.dispatch({ effects: speech.reconfigure(language) }),
                );
        }

        return () => {
            view.current = undefined;
            editor.destroy();
        };
    }, [kind, title]);

    useEffect(() => {
        const editor = view.current;
        if (editor && editor.state.doc.toString() !== value) {
            editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: value } });
        }
    }, [value]);

    useEffect(() => {
        view.current?.dispatch({ effects: lock.current.reconfigure(EditorState.readOnly.of(readOnly)) });
    }, [readOnly]);

    useImperativeHandle(ref, () => ({
        letGo: () => view.current?.dispatch({ selection: { anchor: view.current.state.selection.main.head } }),
    }));

    return <div ref={box} className="min-h-0 w-full flex-1 overflow-hidden rounded-xl bg-card shadow-hairline" />;
}
