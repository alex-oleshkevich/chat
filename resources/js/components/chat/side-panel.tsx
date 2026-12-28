import { useEffect, useState, type ReactNode } from 'react';

import { t } from '@/lib/i18n';
import { cn } from 'cn';

/** Shows what was here last, so that a panel does not go blank on its way out. */
export function Kept({ children }: { children: ReactNode }) {
    const [last, setLast] = useState(children);
    useEffect(() => {
        if (children) {
            setLast(children);
        }
    }, [children]);

    return children || last;
}

interface SidePanelProps {
    /** The work takes the whole screen and lays itself out there. */
    whole: boolean;
    /** Half of the screen for a work, less for a source. */
    roomy: boolean;
    /** Nothing here closes the panel. */
    children: ReactNode;
}

const CLOSING_MS = 250;

export function SidePanel({ whole, roomy, children }: SidePanelProps) {
    const open = children !== null;
    const [gone, setGone] = useState(!open);
    if (open && gone) {
        setGone(false);
    }
    // Out of the whole screen nothing slides, so the end of the movement cannot be waited for.
    useEffect(() => {
        if (open) {
            return;
        }
        const timer = setTimeout(() => setGone(true), CLOSING_MS);

        return () => clearTimeout(timer);
    }, [open]);
    if (!open && gone) {
        return null;
    }

    return (
        <aside
            aria-label={t('Details')}
            inert={!open}
            className={
                whole && open
                    ? 'contents'
                    : cn(
                          'my-2 shrink-0 overflow-hidden rounded-2xl bg-canvas transition-[width,margin,opacity] duration-200 ease-out',
                          open ? cn('me-2', roomy ? 'w-[58%]' : 'w-95') : 'w-0 opacity-0',
                      )
            }
        >
            <Kept>
                {open && (
                    // The width stays while the panel closes, so a page inside is not laid out again on every frame.
                    <div className={whole ? 'contents' : cn('h-full', roomy ? 'w-[58cqw]' : 'w-95')}>{children}</div>
                )}
            </Kept>
        </aside>
    );
}
