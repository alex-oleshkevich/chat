import { ThumbsDownIcon, ThumbsUpIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';

import { IconButton } from '@/components/icon-button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { reason as words, send } from '@/lib/http';
import { t } from '@/lib/i18n';

type Reason = 'wrong' | 'missed' | 'long';

interface RatingProps {
    url: string;
    first?: boolean | null;
}

export function Rating({ url, first = null }: RatingProps) {
    const [good, setGood] = useState(first);
    const [saving, setSaving] = useState(false);
    // The server may answer the requests in any order, so a change waits until the one before it is saved.
    const inFlight = useRef(false);

    async function rate(next: boolean | null, reason?: Reason) {
        if (inFlight.current) return;
        inFlight.current = true;
        setSaving(true);
        const before = good;
        setGood(next);
        try {
            await (next === null ? send('DELETE', url) : send('PUT', url, { good: next, reason }));
        } catch (error) {
            setGood(before);
            toast.error(words(error));
        } finally {
            inFlight.current = false;
            setSaving(false);
        }
    }

    const down = (
        <IconButton
            label={t('Bad answer')}
            aria-pressed={good === false}
            disabled={saving}
            onClick={good === false ? () => rate(null) : undefined}
        >
            <ThumbsDownIcon className={good === false ? 'fill-current text-foreground' : undefined} />
        </IconButton>
    );

    return (
        <>
            <IconButton
                label={t('Good answer')}
                aria-pressed={good === true}
                disabled={saving}
                onClick={() => rate(good === true ? null : true)}
            >
                <ThumbsUpIcon className={good === true ? 'fill-current text-foreground' : undefined} />
            </IconButton>
            {good === false ? (
                down
            ) : (
                <DropdownMenu>
                    <DropdownMenuTrigger render={down} />
                    <DropdownMenuContent align="end" className="w-48">
                        <DropdownMenuItem onClick={() => rate(false, 'wrong')}>{t('Mistakes in it')}</DropdownMenuItem>
                        <DropdownMenuItem onClick={() => rate(false, 'missed')}>
                            {t('Not what I asked')}
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => rate(false, 'long')}>{t('Too long')}</DropdownMenuItem>
                        <DropdownMenuItem onClick={() => rate(false)}>{t('Just bad')}</DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            )}
        </>
    );
}
