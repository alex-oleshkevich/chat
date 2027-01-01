import { ChevronRightIcon, PencilIcon } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { Markdown } from '@/components/chat/markdown';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { reason, send } from '@/lib/http';
import { t } from '@/lib/i18n';

interface SummaryProps {
    text: string;
    url: string;
    /** The person may correct it, and the model still reads it. */
    editable?: boolean;
    busy: boolean;
}

export function Summary({ text, url, editable, busy }: SummaryProps) {
    const [draft, setDraft] = useState<string>();
    const [saving, setSaving] = useState(false);

    async function save() {
        setSaving(true);
        try {
            await send('PUT', url, { text: draft!.trim() });
            setDraft(undefined);
        } catch (error) {
            toast.error(reason(error));
        }
        setSaving(false);
    }

    return (
        <details className="group/summary mt-3 border-t pt-1 text-[13px] text-muted-foreground">
            <summary className="flex min-h-8 cursor-pointer list-none items-center gap-1.5 hover:text-foreground pointer-coarse:min-h-11">
                <ChevronRightIcon className="size-3.5 shrink-0 transition-transform group-open/summary:rotate-90" />
                {t('This chat is long, so the model goes on with a summary of what is above')}
            </summary>
            <div className="flex flex-col items-start gap-2 ps-5 pb-2">
                {draft === undefined ? (
                    <>
                        <Markdown text={text} growing={false} />
                        {editable && (
                            <Button variant="outline" size="sm" disabled={busy} onClick={() => setDraft(text)}>
                                <PencilIcon />
                                {t('Edit')}
                            </Button>
                        )}
                    </>
                ) : (
                    <>
                        <Textarea
                            autoFocus
                            dir="auto"
                            aria-label={t('Summary')}
                            className="max-h-[50dvh] text-base text-foreground"
                            maxLength={30_000}
                            value={draft}
                            onChange={(event) => setDraft(event.target.value)}
                        />
                        <div className="flex gap-2">
                            <Button size="sm" disabled={saving || busy || !draft.trim()} onClick={save}>
                                {t('Save')}
                            </Button>
                            <Button variant="ghost" size="sm" onClick={() => setDraft(undefined)}>
                                {t('Cancel')}
                            </Button>
                        </div>
                    </>
                )}
            </div>
        </details>
    );
}
