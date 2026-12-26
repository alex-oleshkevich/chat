import { useState } from 'react';

import { t } from '@/lib/i18n';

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
                <button type="button" className="mt-1 block font-medium text-brand" onClick={() => setWhole(!whole)}>
                    {whole ? t('Show less') : t('Show all')}
                </button>
            )}
        </div>
    );
}
