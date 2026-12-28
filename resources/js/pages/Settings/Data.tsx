import { Head, router } from '@inertiajs/react';
import { DownloadIcon, UploadIcon } from 'lucide-react';
import { useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { toast } from 'sonner';

import { SectionHead, Sectioned } from '@/components/section-nav';
import { useMySections } from '@/components/sections';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { reason, send } from '@/lib/http';
import { t } from '@/lib/i18n';
import { bring, read, type Found } from '@/lib/import';

async function consent(free: boolean) {
    try {
        await send('PUT', '/settings/consent', { free });
        router.reload({ only: ['free_agreed', 'plan'] });
    } catch (error) {
        toast.error(reason(error));
    }
}

export default function Data({ free_agreed }: { free_agreed: boolean }) {
    const picker = useRef<HTMLInputElement>(null);
    const [reading, setReading] = useState(false);
    const [found, setFound] = useState<Found>();
    const [done, setDone] = useState<number>();

    async function choose(event: ChangeEvent<HTMLInputElement>) {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) {
            return;
        }
        setReading(true);
        const chats = await read(file);
        setReading(false);
        if (chats) {
            setFound(chats);
        } else {
            toast.error(t('No chats of ChatGPT or Claude were found in this file.'));
        }
    }

    async function start(chosen: Found) {
        setDone(0);
        try {
            const added = await bring(chosen, setDone);
            toast(t('Chats added: :count. They are in the folder “:folder”.', { count: added, folder: chosen.from }));
            setFound(undefined);
            router.reload({ only: ['sidebar'] });
        } catch (error) {
            toast.error(reason(error));
        } finally {
            setDone(undefined);
        }
    }

    return (
        <Sectioned title={t('Settings')} sections={useMySections()}>
            <Head title={t('Your data')} />
            <div className="flex max-w-2xl flex-col gap-10">
                <SectionHead title={t('Your data')} />
                <Part title={t('Bring your chats from ChatGPT or Claude')}>
                    <ol className="flex list-decimal flex-col gap-1.5 ps-5 text-muted-foreground">
                        <li>
                            {t('In ChatGPT or Claude open the settings, find the data section and ask for an export.')}
                        </li>
                        <li>{t('They send you a letter with a link. Download the archive and do not open it.')}</li>
                        <li>{t('Choose the archive here. Pictures and files from it stay on your computer.')}</li>
                    </ol>
                    {found ? (
                        <div className="flex flex-wrap items-center gap-3">
                            <p className="flex-1" aria-live="polite">
                                {done === undefined
                                    ? t('Chats found: :count', { count: found.chats.length })
                                    : t('Bringing: :done of :count', { done, count: found.chats.length })}
                            </p>
                            <Button variant="ghost" disabled={done !== undefined} onClick={() => setFound(undefined)}>
                                {t('Cancel')}
                            </Button>
                            <Button disabled={done !== undefined} onClick={() => start(found)}>
                                {t('Bring them all')}
                            </Button>
                        </div>
                    ) : (
                        <>
                            <Button
                                variant="outline"
                                className="self-start"
                                disabled={reading}
                                onClick={() => picker.current?.click()}
                            >
                                <UploadIcon />
                                {reading ? t('Reading the archive') : t('Choose the archive')}
                            </Button>
                            <input
                                ref={picker}
                                type="file"
                                accept=".zip,.json"
                                className="hidden"
                                aria-label={t('Archive with chats')}
                                onChange={choose}
                            />
                        </>
                    )}
                </Part>
                {free_agreed && (
                    <Part title={t('Free models')}>
                        <label className="flex items-center justify-between gap-6">
                            {t('May keep my chats, files and memory and learn from them')}
                            <Switch checked onCheckedChange={consent} />
                        </label>
                    </Part>
                )}
                <Part title={t('Take everything with you')}>
                    <p className="text-muted-foreground">
                        {t(
                            'One archive with your chats, files, pages, tables, documents, skills and memory. Chats come as readable texts and as data for programs.',
                        )}
                    </p>
                    <Button
                        variant="outline"
                        nativeButton={false}
                        className="self-start"
                        render={<a href="/export" download />}
                    >
                        <DownloadIcon />
                        {t('Download everything')}
                    </Button>
                </Part>
            </div>
        </Sectioned>
    );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section className="flex flex-col gap-4">
            <h2 className="text-base font-semibold tracking-tight">{title}</h2>
            {children}
        </section>
    );
}
