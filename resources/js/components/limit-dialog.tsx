import { useState, type FormEvent, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { t } from '@/lib/i18n';

interface LimitDialogProps {
    title: string;
    limitNano: number | null;
    onSave: (nano: number | null) => void;
    onClose: () => void;
    children?: ReactNode;
}

export function LimitDialog({ title, limitNano, onSave, onClose, children }: LimitDialogProps) {
    const [dollars, setDollars] = useState(limitNano === null ? '' : String(limitNano / 1e9));

    function submit(event: FormEvent) {
        event.preventDefault();
        onSave(dollars.trim() === '' ? null : Math.round(Number(dollars) * 1e9));
        onClose();
    }

    return (
        <Dialog open onOpenChange={(open) => !open && onClose()}>
            <DialogContent>
                <form className="flex flex-col gap-4" onSubmit={submit}>
                    <DialogHeader>
                        <DialogTitle>{title}</DialogTitle>
                        <DialogDescription>{t('Leave the field empty for no limit.')}</DialogDescription>
                    </DialogHeader>
                    <InputGroup className="h-10">
                        <InputGroupAddon>$</InputGroupAddon>
                        <InputGroupInput
                            type="number"
                            min={0}
                            max={1_000_000}
                            step="0.01"
                            inputMode="decimal"
                            aria-label={t('Limit for a month, dollars')}
                            value={dollars}
                            onChange={(event) => setDollars(event.target.value)}
                        />
                    </InputGroup>
                    {children}
                    <DialogFooter>
                        <Button type="submit">{t('Save')}</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
