import { Head } from '@inertiajs/react';
import { CheckIcon, SearchIcon } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { AdminHead } from '@/components/admin-layout';
import { ServiceGroups, ServiceSearch } from '@/components/service-groups';
import { ServiceLogo } from '@/components/service-logo';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { reason, send } from '@/lib/http';
import { locale, t } from '@/lib/i18n';
import type { Offer } from '@/types';

type Choice = Pick<Offer, 'on' | 'countries'>;

interface ConnectionsProps {
    offers: Offer[];
    countries: string[];
}

export default function Connections({ offers, countries }: ConnectionsProps) {
    const [items, setItems] = useState(offers);
    const [words, setWords] = useState('');
    const [open, setOpen] = useState<Offer>();
    const [saving, setSaving] = useState<string[]>([]);
    const names = new Intl.DisplayNames(locale(), { type: 'region' });

    function put(url: string, choice: Choice) {
        setItems((all) => all.map((item) => (item.url === url ? { ...item, ...choice } : item)));
    }

    function save({ url, on, countries: before }: Offer, choice: Choice) {
        put(url, choice);
        setSaving((all) => [...all, url]);
        send('PUT', '/admin/connections', { url, ...choice })
            .catch((error: unknown) => {
                put(url, { on, countries: before });
                toast.error(reason(error));
            })
            .finally(() => setSaving((all) => all.filter((other) => other !== url)));
    }

    return (
        <>
            <Head title={t('Connections')} />
            <AdminHead title={t('Connections')}>
                <ServiceSearch words={words} onChange={setWords} />
            </AdminHead>
            <ServiceGroups offers={items} words={words}>
                {(offer) => (
                    <li key={offer.url} className="flex items-center gap-3">
                        <button
                            type="button"
                            className="-ms-2 flex min-w-0 flex-1 items-center gap-3 rounded-xl p-2 text-start hover:bg-muted"
                            disabled={saving.includes(offer.url)}
                            onClick={() => setOpen(offer)}
                        >
                            <ServiceLogo icon={offer.icon} logo={offer.logo} />
                            <span className="min-w-0 flex-1 truncate font-medium">{offer.name}</span>
                            {offer.countries.length > 0 && (
                                <span className="max-w-1/2 truncate text-[13px] text-muted-foreground">
                                    {offer.countries.map((code) => names.of(code)).join(', ')}
                                </span>
                            )}
                        </button>
                        <Switch
                            aria-label={offer.name}
                            checked={offer.on}
                            disabled={saving.includes(offer.url)}
                            onCheckedChange={(on) => save(offer, { on, countries: offer.countries })}
                        />
                    </li>
                )}
            </ServiceGroups>
            <Dialog open={open !== undefined} onOpenChange={(next) => !next && setOpen(undefined)}>
                <DialogContent>
                    {open && (
                        <Regions
                            offer={open}
                            countries={countries.map((code) => [code, names.of(code) ?? code])}
                            onSave={(chosen) => {
                                save(open, { on: open.on, countries: chosen });
                                setOpen(undefined);
                            }}
                        />
                    )}
                </DialogContent>
            </Dialog>
        </>
    );
}

interface RegionsProps {
    offer: Offer;
    countries: [code: string, name: string][];
    onSave: (countries: string[]) => void;
}

function Regions({ offer, countries, onSave }: RegionsProps) {
    const [where, setWhere] = useState(offer.countries.length > 0 ? 'regions' : 'everywhere');
    const [chosen, setChosen] = useState(offer.countries);
    const [words, setWords] = useState('');
    const wanted = words.trim().toLowerCase();
    const first = ([code]: [string, string]) => (offer.countries.includes(code) ? 0 : 1);
    const shown = countries
        .filter(([, name]) => name.toLowerCase().includes(wanted))
        .sort((a, b) => first(a) - first(b) || a[1].localeCompare(b[1], locale()));

    return (
        <>
            <DialogHeader>
                <DialogTitle>{offer.name}</DialogTitle>
            </DialogHeader>
            <Tabs value={where} onValueChange={setWhere}>
                <TabsList>
                    <TabsTrigger value="everywhere">{t('Everywhere')}</TabsTrigger>
                    <TabsTrigger value="regions">{t('Only in regions')}</TabsTrigger>
                </TabsList>
                <TabsContent value="regions" className="flex flex-col gap-2">
                    <InputGroup className="h-9 pointer-coarse:h-11">
                        <InputGroupAddon>
                            <SearchIcon />
                        </InputGroupAddon>
                        <InputGroupInput
                            type="search"
                            aria-label={t('Find a country')}
                            placeholder={t('Find a country')}
                            value={words}
                            onChange={(event) => setWords(event.target.value)}
                        />
                    </InputGroup>
                    <ul className="-mx-2 h-64 overflow-y-auto">
                        {shown.map(([code, name]) => (
                            <li key={code}>
                                <label className="flex h-9 cursor-pointer items-center justify-between rounded-lg px-2 hover:bg-muted has-focus-visible:ring-3 has-focus-visible:ring-ring/50 has-focus-visible:ring-inset pointer-coarse:h-11">
                                    {name}
                                    <input
                                        type="checkbox"
                                        className="peer sr-only"
                                        checked={chosen.includes(code)}
                                        onChange={(event) =>
                                            setChosen(
                                                event.target.checked
                                                    ? [...chosen, code]
                                                    : chosen.filter((other) => other !== code),
                                            )
                                        }
                                    />
                                    <CheckIcon className="hidden size-4 text-brand peer-checked:block" />
                                </label>
                            </li>
                        ))}
                    </ul>
                </TabsContent>
            </Tabs>
            <DialogFooter>
                <Button
                    disabled={where === 'regions' && chosen.length === 0}
                    onClick={() => onSave(where === 'regions' ? chosen : [])}
                >
                    {t('Save')}
                </Button>
            </DialogFooter>
        </>
    );
}
