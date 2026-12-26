import type { ComponentProps, ReactNode } from 'react';

import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';

interface FormFieldProps extends ComponentProps<'input'> {
    name: string;
    label: string;
    error?: string;
    hint?: ReactNode;
}

export function FormField({ name, label, error, hint, id = name, ...props }: FormFieldProps) {
    const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ');

    return (
        <Field data-invalid={error ? true : undefined}>
            <FieldLabel htmlFor={id}>{label}</FieldLabel>
            <Input
                id={id}
                name={name}
                aria-invalid={error ? true : undefined}
                aria-describedby={described || undefined}
                {...props}
            />
            {hint && <FieldDescription id={`${id}-hint`}>{hint}</FieldDescription>}
            {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
        </Field>
    );
}
