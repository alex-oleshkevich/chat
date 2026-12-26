import { router, usePage } from '@inertiajs/react';

import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { LANGUAGES, t } from '@/lib/i18n';

export function LanguageSelect() {
    const { locale } = usePage().props;

    function choose(next: string | null) {
        if (next && next !== locale) {
            router.put('/locale', { locale: next }, { onSuccess: () => location.reload() });
        }
    }

    return (
        <Select items={LANGUAGES} value={locale} onValueChange={choose}>
            <SelectTrigger aria-label={t('Language')} className="w-40">
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                <SelectGroup>
                    {Object.entries(LANGUAGES).map(([code, name]) => (
                        <SelectItem key={code} value={code} lang={code}>
                            {name}
                        </SelectItem>
                    ))}
                </SelectGroup>
            </SelectContent>
        </Select>
    );
}
