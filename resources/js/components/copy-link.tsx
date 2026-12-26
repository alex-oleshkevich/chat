import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { t } from '@/lib/i18n';

export function CopyLink({ link, children }: { link: string; children: string }) {
    const [copied, setCopied] = useState(false);

    async function copy() {
        await navigator.clipboard.writeText(link);
        setCopied(true);
    }

    return (
        <div role="status" className="flex flex-col gap-2 rounded-xl bg-brand-soft p-4">
            <p>{children}</p>
            <div className="flex gap-2">
                <Input readOnly value={link} aria-label={t('Link')} onFocus={(event) => event.target.select()} />
                <Button className="h-10" onClick={copy}>
                    {copied ? t('Copied') : t('Copy')}
                </Button>
            </div>
        </div>
    );
}
