import { cn } from 'cn';

export function Meter({ share, label }: { share: number; label: string }) {
    const filled = Math.min(1, Math.max(0, share));

    return (
        <div
            role="meter"
            aria-label={label}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(filled * 100)}
            className="h-1.5 w-full overflow-hidden rounded-full bg-accent"
        >
            <div
                className={cn(
                    'h-full origin-left rounded-full rtl:origin-right',
                    share >= 0.9 ? 'bg-attn' : 'bg-brand',
                )}
                style={{ transform: `scaleX(${filled})` }}
            />
        </div>
    );
}
