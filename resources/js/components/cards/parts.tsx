import { MinusIcon, PlusIcon } from 'lucide-react';
import { createContext, useContext, useEffect, useId, useState, type CSSProperties, type ReactNode } from 'react';

import { IconButton } from '@/components/icon-button';
import { locale } from '@/lib/i18n';
import { cn } from 'cn';

interface Place {
    /** What a person ticks on this card is kept under this name. */
    id?: string;
    /** Where the files of this chat are. */
    files: string;
}

export const CardPlace = createContext<Place>({ files: '/files' });

/** A state that is still there after the page is opened again. */
export function useKept<T>(initial: T) {
    const { id } = useContext(CardPlace);
    const key = id && `card:${id}`;
    const [value, setValue] = useState<T>(() => {
        try {
            const kept = key && localStorage.getItem(key);

            return kept ? (JSON.parse(kept) as T) : initial;
        } catch {
            return initial;
        }
    });

    useEffect(() => {
        if (key && value !== initial) {
            localStorage.setItem(key, JSON.stringify(value));
        }
        // The first value is made anew on every drawing.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, value]);

    return [value, setValue] as const;
}

/** The time now, told again every so often. */
export function useNow(every: number, on = true) {
    const [now, setNow] = useState(Date.now);

    useEffect(() => {
        if (!on) {
            return;
        }
        setNow(Date.now());
        const timer = setInterval(() => setNow(Date.now()), every);

        return () => clearInterval(timer);
    }, [every, on]);

    return now;
}

export function num(value: number, digits = Math.abs(value) < 1 ? 2 : Math.abs(value) < 10 ? 1 : 0) {
    return value.toLocaleString(locale(), { maximumFractionDigits: digits });
}

export function cash(value: number, currency: string, digits?: number) {
    return value.toLocaleString(locale(), {
        style: 'currency',
        currency,
        currencyDisplay: 'narrowSymbol',
        minimumFractionDigits: digits ?? (Number.isInteger(value) ? 0 : 2),
        maximumFractionDigits: digits ?? 2,
    });
}

export function clockText(seconds: number) {
    const whole = Math.max(0, Math.ceil(seconds));
    const parts = [Math.floor(whole / 60) % 60, whole % 60].map((part) => String(part).padStart(2, '0'));

    return whole >= 3600 ? `${Math.floor(whole / 3600)}:${parts.join(':')}` : parts.join(':');
}

export function duration(minutes: number) {
    const unit = (value: number, name: 'hour' | 'minute') =>
        value.toLocaleString(locale(), { style: 'unit', unit: name, unitDisplay: 'short' });
    const whole = Math.round(minutes);
    const [hours, rest] = [Math.floor(whole / 60), whole % 60];

    return [hours > 0 && unit(hours, 'hour'), (rest > 0 || hours === 0) && unit(rest, 'minute')]
        .filter(Boolean)
        .join(' ');
}

export const mapOf = (address: string) =>
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;

export function Shell({ className, children }: { className?: string; children: ReactNode }) {
    return (
        <article
            dir="auto"
            className={cn(
                '@container my-1.5 w-full max-w-xl overflow-hidden rounded-2xl bg-card text-sm shadow-hairline',
                className,
            )}
        >
            {children}
        </article>
    );
}

interface HeadProps {
    title: string;
    note?: ReactNode;
    children?: ReactNode;
}

export function Head({ title, note, children }: HeadProps) {
    return (
        <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-5 pt-4.5 pb-3">
            <div className="min-w-0 flex-1 basis-40">
                <h2 className="text-base leading-snug font-semibold tracking-tight wrap-anywhere">{title}</h2>
                {note && <p className="mt-0.5 text-[13px] text-muted-foreground">{note}</p>}
            </div>
            {children}
        </header>
    );
}

interface StepperProps {
    label: string;
    value: number;
    min?: number;
    max?: number;
    onChange: (value: number) => void;
    children?: ReactNode;
}

export function Stepper({ label, value, min = 1, max = 99, onChange, children }: StepperProps) {
    return (
        <div role="group" aria-label={label} className="flex items-center rounded-xl bg-accent p-0.5">
            <IconButton label={`${label} −1`} disabled={value <= min} onClick={() => onChange(value - 1)}>
                <MinusIcon />
            </IconButton>
            <span aria-live="polite" className="min-w-8 px-1 text-center font-medium tabular-nums">
                {children ?? value}
            </span>
            <IconButton label={`${label} +1`} disabled={value >= max} onClick={() => onChange(value + 1)}>
                <PlusIcon />
            </IconButton>
        </div>
    );
}

interface SlideProps {
    label: string;
    shown: string;
    value: number;
    min: number;
    max: number;
    step: number;
    onChange: (value: number) => void;
}

export function Slide({ label, shown, ...range }: SlideProps) {
    const id = useId();

    return (
        <div>
            <div className="flex items-baseline justify-between gap-3">
                <label htmlFor={id} className="text-muted-foreground">
                    {label}
                </label>
                <output htmlFor={id} className="font-medium tabular-nums">
                    {shown}
                </output>
            </div>
            <input
                {...range}
                id={id}
                type="range"
                aria-valuetext={shown}
                dir="ltr"
                className="slide mt-1.5 block h-6 w-full pointer-coarse:h-9"
                style={
                    {
                        '--at': `${((range.value - range.min) / (range.max - range.min)) * 100}%`,
                    } as CSSProperties
                }
                onChange={(event) => range.onChange(event.target.valueAsNumber)}
            />
        </div>
    );
}

interface TickProps {
    done: boolean;
    onChange: (done: boolean) => void;
    children: ReactNode;
}

export function Tick({ done, onChange, children }: TickProps) {
    return (
        <label className="flex min-h-9 cursor-pointer items-start gap-3 py-2 pointer-coarse:min-h-11 pointer-coarse:py-3">
            <input
                type="checkbox"
                className="mt-px size-4.5 shrink-0 accent-brand"
                checked={done}
                onChange={(event) => onChange(event.target.checked)}
            />
            <span className={cn('min-w-0 flex-1 transition-colors', done && 'text-muted-foreground line-through')}>
                {children}
            </span>
        </label>
    );
}

interface RingProps {
    parts: { share: number; color: string }[];
    size?: number;
    thickness?: number;
    /** Part that stands out while others are pale. */
    active?: number;
    children?: ReactNode;
}

/** A circle filled clockwise from the top. */
export function Ring({ parts, size = 132, thickness = 12, active, children }: RingProps) {
    const radius = (size - thickness) / 2;
    const around = 2 * Math.PI * radius;
    const gap = parts.filter((part) => part.share > 0).length > 1 ? 2 : 0;
    let start = 0;

    return (
        <div className="relative shrink-0" style={{ width: size, height: size }}>
            <svg viewBox={`0 0 ${size} ${size}`} className="size-full -rotate-90" aria-hidden>
                <circle
                    cx={size / 2}
                    cy={size / 2}
                    r={radius}
                    fill="none"
                    stroke="var(--accent)"
                    strokeWidth={thickness}
                />
                {parts.map((part, index) => {
                    const length = Math.max(0, Math.min(1, part.share) * around - gap);
                    const offset = -start * around;
                    start += part.share;

                    return (
                        <circle
                            key={index}
                            cx={size / 2}
                            cy={size / 2}
                            r={radius}
                            fill="none"
                            stroke={part.color}
                            strokeWidth={thickness}
                            strokeDasharray={`${length} ${around}`}
                            strokeDashoffset={offset}
                            opacity={active === undefined || active === index ? 1 : 0.3}
                            className="transition-[stroke-dasharray,opacity] duration-300"
                        />
                    );
                })}
            </svg>
            <div className="absolute inset-0 grid place-content-center text-center">{children}</div>
        </div>
    );
}

export function Stars({ rating }: { rating: number }) {
    return (
        <span className="inline-flex items-center gap-1 tabular-nums">
            <svg viewBox="0 0 16 16" className="size-3.5" fill="var(--series-4)" aria-hidden>
                <path d="M8 1.2l2 4.3 4.7.6-3.4 3.2.9 4.6L8 11.6l-4.2 2.3.9-4.6L1.3 6.1 6 5.5z" />
            </svg>
            {num(rating, 1)}
        </span>
    );
}
