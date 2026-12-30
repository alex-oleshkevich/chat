import { cn } from 'cn';

interface SegmentsProps<T extends string> {
    label: string;
    /** Nothing is pressed until a choice is made. */
    value: T | undefined;
    options: Record<T, string>;
    /** These cannot be used now, but tell why when they are chosen. */
    faint?: T[];
    /** Takes the whole width, in equal parts. */
    wide?: boolean;
    onChange: (value: T) => void;
}

export function Segments<T extends string>({
    label,
    value,
    options,
    faint = [],
    wide = false,
    onChange,
}: SegmentsProps<T>) {
    return (
        <div role="group" aria-label={label} className="flex max-w-full overflow-x-auto rounded-xl bg-accent p-0.5">
            {(Object.entries(options) as [T, string][]).map(([key, name]) => (
                <button
                    key={key}
                    type="button"
                    aria-pressed={value === key}
                    aria-disabled={faint.includes(key) || undefined}
                    className={cn(
                        'h-8 rounded-[10px] px-3 whitespace-nowrap text-muted-foreground pointer-coarse:h-10',
                        wide && 'flex-1',
                        value === key && 'bg-card font-medium text-foreground shadow-lift',
                        faint.includes(key) && 'opacity-50',
                    )}
                    onClick={() => onChange(key)}
                >
                    <span className="inline-block pointer-coarse:min-w-4">{name}</span>
                </button>
            ))}
        </div>
    );
}
