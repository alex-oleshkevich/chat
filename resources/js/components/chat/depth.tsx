import { usePage } from '@inertiajs/react';
import { ColumnsIcon, GaugeIcon, LightbulbIcon, TelescopeIcon, type LucideIcon } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { t } from '@/lib/i18n';
import type { Depth, Model } from '@/types';
import { cn } from 'cn';

const ICONS: Record<Depth, LucideIcon> = { usual: GaugeIcon, think: LightbulbIcon, research: TelescopeIcon };

function nameOf(depth: Depth) {
    return { usual: t('Usual answer'), think: t('Think longer'), research: t('Deep research') }[depth];
}

/** The depths one can ask this model for. A research has a model of its own to search. One is no choice. */
export function useDepths(model: Model | undefined): Depth[] {
    const { internet } = usePage().props;

    return ['usual', ...(model?.thinks ? (['think'] as const) : []), ...(internet ? (['research'] as const) : [])];
}

interface DepthProps {
    depths: Depth[];
    value: Depth;
    onChange: (depth: Depth) => void;
    /** Opens the choice of models that answer together. */
    onCompare?: () => void;
}

function DepthItems({ depths, value, onChange, onCompare }: DepthProps) {
    return (
        <DropdownMenuGroup>
            {depths.length > 1 && (
                <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
                    {depths.map((depth) => {
                        const Icon = ICONS[depth];

                        return (
                            <DropdownMenuRadioItem closeOnClick key={depth} value={depth} className="gap-2.5">
                                <Icon className="text-muted-foreground" />
                                {nameOf(depth)}
                            </DropdownMenuRadioItem>
                        );
                    })}
                </DropdownMenuRadioGroup>
            )}
            {onCompare && (
                <DropdownMenuItem className="gap-2.5" onClick={onCompare}>
                    <ColumnsIcon className="text-muted-foreground" />
                    {t('Compare models')}
                </DropdownMenuItem>
            )}
        </DropdownMenuGroup>
    );
}

/** Where there is little room the choice is a part of the menu behind the plus. */
export function DepthSection(props: DepthProps) {
    return (
        (props.depths.length > 1 || props.onCompare) && (
            <>
                <DropdownMenuSeparator />
                <DepthItems {...props} />
            </>
        )
    );
}

export function DepthButton(props: DepthProps) {
    const { depths, value, onCompare } = props;
    if (depths.length < 2 && !onCompare) {
        return null;
    }
    const usual = value === 'usual';
    const Icon = ICONS[usual ? (depths[1] ?? 'usual') : value];

    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={t('How to answer: :name', { name: nameOf(value) })}
                        title={nameOf(value)}
                        className={cn(
                            'rounded-full pointer-coarse:h-11',
                            usual
                                ? 'text-muted-foreground @max-lg:hidden'
                                : 'bg-brand-soft text-brand hover:bg-brand-soft hover:text-brand',
                        )}
                    />
                }
            >
                <Icon />
                {!usual && <span className="hidden @lg:inline">{nameOf(value)}</span>}
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" className="w-80 max-w-[calc(100vw-24px)]">
                <DepthItems {...props} />
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

/** Stands above a question that asked for more than a usual answer. */
export function DepthNote({ depth = 'usual' }: { depth?: Depth }) {
    if (depth === 'usual') {
        return null;
    }
    const Icon = ICONS[depth];

    return (
        <span className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
            <Icon className="size-3.5" />
            {nameOf(depth)}
        </span>
    );
}
