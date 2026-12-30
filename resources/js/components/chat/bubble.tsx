import { useState } from 'react';

import { FileChip } from '@/components/chat/attachments';
import { t } from '@/lib/i18n';
import type { FileCard } from '@/types';

const LONG_QUESTION = 1400;

export function Bubble({ text }: { text: string }) {
    const [whole, setWhole] = useState(false);
    const long = text.length > LONG_QUESTION;

    return (
        <div
            dir="auto"
            className="max-w-[min(540px,88%)] rounded-3xl bg-accent px-4 py-2.5 text-[15.5px] leading-normal wrap-anywhere whitespace-pre-wrap"
        >
            {long && !whole ? `${text.slice(0, LONG_QUESTION)}…` : text}
            {long && (
                <button
                    type="button"
                    className="mt-1 block font-medium text-brand pointer-coarse:min-h-10"
                    onClick={() => setWhole(!whole)}
                >
                    {whole ? t('Show less') : t('Show all')}
                </button>
            )}
        </div>
    );
}

export function QuestionFiles({ files }: { files: FileCard[] }) {
    if (files.length === 0) {
        return null;
    }

    return (
        <div className="flex flex-wrap justify-end gap-2">
            {files.map((file) => (
                <a key={file.uid} href={`/files/${file.uid}`} target="_blank" rel="noreferrer" title={file.name}>
                    <FileChip file={file} />
                </a>
            ))}
        </div>
    );
}

export function Thinking({ deep = false }: { deep?: boolean }) {
    return (
        <p role="status" className="flex h-7 items-center gap-2 text-muted-foreground">
            <span aria-hidden className="thinking flex gap-1">
                <i />
                <i />
                <i />
            </span>
            {deep ? t('Thinking it over') : <span className="sr-only">{t('The answer is coming')}</span>}
        </p>
    );
}
