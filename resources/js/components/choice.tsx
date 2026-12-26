import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from 'cn';

interface ChoiceProps<T extends string> {
    label: string;
    value: T;
    options: Record<T, string>;
    onChange: (value: T) => void;
    className?: string;
}

export function Choice<T extends string>({ label, value, options, onChange, className }: ChoiceProps<T>) {
    return (
        <Select items={options} value={value} onValueChange={(next) => next && onChange(next)}>
            <SelectTrigger aria-label={label} className={cn('w-52', className)}>
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                <SelectGroup>
                    {(Object.entries(options) as [T, string][]).map(([key, text]) => (
                        <SelectItem key={key} value={key}>
                            {text}
                        </SelectItem>
                    ))}
                </SelectGroup>
            </SelectContent>
        </Select>
    );
}
