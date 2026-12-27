import { CheckIcon, CopyIcon, MailIcon } from 'lucide-react';
import { useId, useState } from 'react';

import { Segments } from '@/components/segments';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { t } from '@/lib/i18n';

import { Head, Shell, useKept } from './parts';
import type { Cards } from './types';

function useCopy() {
    const [copied, setCopied] = useState<string>();

    return [
        copied,
        async (text: string) => {
            await navigator.clipboard.writeText(text);
            setCopied(text);
            setTimeout(() => setCopied(undefined), 1500);
        },
    ] as const;
}

function brightness(hex: string) {
    const [red, green, blue] = [1, 3, 5].map((at) => {
        const part = parseInt(hex.slice(at, at + 2), 16) / 255;

        return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
    });

    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** Black or white, whichever is easier to read on this color. */
const inkOn = (hex: string) => (brightness(hex) > 0.179 ? '#000000' : '#ffffff');

export function Palette({ title, colors }: Cards['palette']) {
    const [copied, copy] = useCopy();
    const css = colors.map((color, index) => `--color-${index + 1}: ${color.hex}; /* ${color.name} */`).join('\n');

    return (
        <Shell>
            <Head title={title} note={t('Press a color to copy it')}>
                <Button size="sm" variant="secondary" onClick={() => void copy(css)}>
                    {copied === css ? <CheckIcon /> : <CopyIcon />}
                    {copied === css ? t('Copied') : t('Copy for CSS')}
                </Button>
            </Head>
            <ul className="flex flex-col @md:h-52 @md:flex-row">
                {colors.map((color) => (
                    <li
                        key={color.hex + color.name}
                        className="min-w-0 flex-1 transition-[flex-grow] duration-300 @md:hover:grow-[1.5]"
                    >
                        <button
                            type="button"
                            className="flex size-full min-h-14 items-end justify-between gap-2 px-4 py-3 text-start focus-visible:outline-offset-[-4px] @md:flex-col @md:items-start @md:justify-end"
                            style={{ background: color.hex, color: inkOn(color.hex), outlineColor: inkOn(color.hex) }}
                            onClick={() => void copy(color.hex)}
                        >
                            <span className="max-w-full truncate font-medium">{color.name}</span>
                            <span className="font-mono text-[13px]">
                                {copied === color.hex ? t('Copied') : color.hex}
                            </span>
                        </button>
                    </li>
                ))}
            </ul>
        </Shell>
    );
}

export function Letter({ title, to, versions }: Cards['letter']) {
    const [chosen, setChosen] = useState(0);
    const [edited, setEdited] = useKept<Record<number, { subject: string; text: string }>>({});
    const [copied, copy] = useCopy();
    const id = useId();
    const letter = edited[chosen] ?? { subject: versions[chosen].subject ?? '', text: versions[chosen].text };
    const write = (change: Partial<typeof letter>) => setEdited({ ...edited, [chosen]: { ...letter, ...change } });
    const address = to?.includes('@') ? to : '';
    const mail = `mailto:${encodeURIComponent(address)}?subject=${encodeURIComponent(letter.subject)}&body=${encodeURIComponent(letter.text)}`;

    return (
        <Shell>
            <Head title={title} note={to && t('To: :name', { name: to })}>
                {versions.length > 1 && (
                    <Segments
                        label={t('Tone')}
                        value={String(chosen)}
                        options={Object.fromEntries(versions.map((version, index) => [String(index), version.name]))}
                        onChange={(index) => setChosen(Number(index))}
                    />
                )}
            </Head>
            <div className="flex flex-col gap-2.5 px-5 pb-4">
                {versions[chosen].subject !== null && (
                    <label className="flex items-center gap-3">
                        <span className="text-muted-foreground">{t('Subject')}</span>
                        <Input value={letter.subject} onChange={(event) => write({ subject: event.target.value })} />
                    </label>
                )}
                <Textarea
                    id={id}
                    aria-label={t('Text')}
                    dir="auto"
                    className="field-sizing-content max-h-96 min-h-32 text-[15px] leading-relaxed"
                    value={letter.text}
                    onChange={(event) => write({ text: event.target.value })}
                />
            </div>
            <footer className="flex flex-wrap gap-2 border-t px-5 py-3">
                <Button size="sm" onClick={() => void copy(letter.text)}>
                    {copied === letter.text ? <CheckIcon /> : <CopyIcon />}
                    {copied === letter.text ? t('Copied') : t('Copy')}
                </Button>
                <Button size="sm" variant="outline" nativeButton={false} render={<a href={mail} />}>
                    <MailIcon />
                    {t('Open in the mail')}
                </Button>
            </footer>
        </Shell>
    );
}
