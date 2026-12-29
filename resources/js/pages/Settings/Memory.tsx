import { Head } from '@inertiajs/react';
import { useState } from 'react';
import { toast } from 'sonner';

import { SectionHead, Sectioned } from '@/components/section-nav';
import { useMySections } from '@/components/sections';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Unsaved } from '@/components/unsaved';
import { reason, send } from '@/lib/http';
import { count, t } from '@/lib/i18n';
import { cn } from 'cn';

interface Memory {
    text: string;
    instructions: string;
    updated_at: number;
}

interface MemoryProps {
    memory: Memory;
    on: boolean;
    most: number;
    most_instructions: number;
}

export default function MemoryPage({ memory, on, most, most_instructions: mostInstructions }: MemoryProps) {
    const [saved, setSaved] = useState(memory);
    const [text, setText] = useState(memory.text);
    const [instructions, setInstructions] = useState(memory.instructions);
    const [remembers, setRemembers] = useState(on);
    const [saving, setSaving] = useState(false);
    const isChanged = text !== saved.text || instructions !== saved.instructions;
    const fits = lettersOf(text) <= most && lettersOf(instructions) <= mostInstructions;

    async function save() {
        setSaving(true);
        try {
            const next = { text, instructions };
            const { updated_at } = await send<{ updated_at: number }>('PUT', '/settings/memory', {
                ...next,
                updated_at: saved.updated_at,
            });
            setSaved({ ...next, updated_at });
            toast(t('Saved.'));
        } catch (error) {
            toast.error(reason(error));
        } finally {
            setSaving(false);
        }
    }

    async function turn(next: boolean) {
        setRemembers(next);
        try {
            await send('PUT', '/settings/memory/on', { on: next });
        } catch (error) {
            setRemembers(!next);
            toast.error(reason(error));
        }
    }

    return (
        <Sectioned title={t('Settings')} sections={useMySections()}>
            <Head title={t('Instructions and memory')} />
            <Unsaved unsaved={isChanged} />
            <div className="flex max-w-2xl flex-col gap-8">
                <section>
                    <SectionHead title={t('How to answer you')} />
                    <Textarea
                        dir="auto"
                        aria-label={t('How to answer you')}
                        className="max-h-[30vh] min-h-28"
                        placeholder={t('For example: answer briefly, start with the main thing, prices in euros')}
                        value={instructions}
                        onChange={(event) => setInstructions(event.target.value)}
                    />
                    <Room letters={lettersOf(instructions)} most={mostInstructions} />
                </section>
                <section>
                    <SectionHead title={t('Memory')}>
                        <Switch aria-label={t('Use the memory')} checked={remembers} onCheckedChange={turn} />
                    </SectionHead>
                    <Textarea
                        dir="auto"
                        aria-label={t('Memory')}
                        className="max-h-[45vh] min-h-64"
                        placeholder={t('For example: I run a coffee shop in Gdansk, my daughter is allergic to nuts')}
                        value={text}
                        onChange={(event) => setText(event.target.value)}
                    />
                    <Room letters={lettersOf(text)} most={most} />
                </section>
                <Button
                    className="self-start pointer-coarse:h-11"
                    disabled={saving || !isChanged || !fits}
                    onClick={save}
                >
                    {t('Save')}
                </Button>
            </div>
        </Sectioned>
    );
}

/** As the server counts them, where a smile is one letter. */
function lettersOf(text: string) {
    return Array.from(text).length;
}

/** Quiet until the room is nearly used up. A paste is never cut, so the person decides what to take out. */
function Room({ letters, most }: { letters: number; most: number }) {
    if (letters < most * 0.8) {
        return null;
    }

    return (
        <p className={cn('mt-2 text-[13px]', letters > most ? 'text-destructive' : 'text-muted-foreground')}>
            {letters > most
                ? t('Too long by :count letters', { count: count(letters - most) })
                : t(':count of :most letters', { count: count(letters), most: count(most) })}
        </p>
    );
}
