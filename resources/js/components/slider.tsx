interface SliderProps {
    label: string;
    value: number;
    min: number;
    max: number;
    step?: number;
    unit?: string;
    /** Where the slider changes nothing. A double click returns there. */
    neutral?: number;
    onChange: (value: number) => void;
}

export function Slider({ label, value, min, max, step = 1, unit = '', neutral = min, onChange }: SliderProps) {
    const share = (at: number) => ((at - min) / (max - min)) * 100;
    const [from, to] = [share(Math.min(value, neutral)), share(Math.max(value, neutral))];

    return (
        <label className="flex flex-col gap-1">
            <span className="flex justify-between text-[13px]">
                {label}
                <span className="text-muted-foreground tabular-nums">
                    {neutral > min && value > neutral ? '+' : ''}
                    {value}
                    {unit}
                </span>
            </span>
            <input
                type="range"
                className="slider"
                style={{
                    backgroundImage: `linear-gradient(to right, var(--input) ${from}%, var(--brand) ${from}%, var(--brand) ${to}%, var(--input) ${to}%)`,
                }}
                {...{ value, min, max, step }}
                onChange={(event) => onChange(event.target.valueAsNumber)}
                onDoubleClick={() => onChange(neutral)}
            />
        </label>
    );
}
