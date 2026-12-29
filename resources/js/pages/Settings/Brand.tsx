import { Head } from '@inertiajs/react';
import { ImageUpIcon, XIcon } from 'lucide-react';
import { useId, useState, type ChangeEvent, type ReactNode } from 'react';
import { toast } from 'sonner';

import { Choice } from '@/components/choice';
import { IconButton } from '@/components/icon-button';
import { SectionHead, Sectioned } from '@/components/section-nav';
import { useMySections } from '@/components/sections';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Unsaved } from '@/components/unsaved';
import { reason, send } from '@/lib/http';
import { t } from '@/lib/i18n';

const MOST_LOGO_BYTES = 300_000;
const LOGO_KINDS = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'];

type Color = 'main' | 'accent' | 'words' | 'background';
type Font = '' | 'sans' | 'serif' | 'rounded' | 'mono';
type Brand = Record<Color, string> & { font: Font; voice: string; logo: string };

const FAMILY: Record<Font, string | undefined> = {
    '': undefined,
    sans: "'Helvetica Neue', Arial, sans-serif",
    serif: "Georgia, 'Times New Roman', serif",
    rounded: "ui-rounded, 'SF Pro Rounded', Quicksand, Nunito, sans-serif",
    mono: "ui-monospace, 'JetBrains Mono', Consolas, monospace",
};

function read(file: File) {
    return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => reject(reader.error ?? new Error('unreadable'));
        reader.readAsDataURL(file);
    });
}

const isColor = (code: string) => /^#[0-9a-f]{6}$/.test(code);

export default function BrandPage({ brand: known, can_edit: canEdit }: { brand: Brand; can_edit: boolean }) {
    const [saved, setSaved] = useState(known);
    const [brand, setBrand] = useState(saved);
    const [saving, setSaving] = useState(false);
    const put = (part: Partial<Brand>) => setBrand((old) => ({ ...old, ...part }));

    const colors: Record<Color, string> = {
        main: t('Main'),
        accent: t('Accent'),
        words: t('Text'),
        background: t('Background'),
    };

    const fits = (Object.keys(colors) as Color[]).every((name) => brand[name] === '' || isColor(brand[name]));

    async function takeLogo(event: ChangeEvent<HTMLInputElement>) {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) {
            return;
        }
        if (!LOGO_KINDS.includes(file.type) || file.size > MOST_LOGO_BYTES) {
            toast.error(t('The logo must be a PNG, JPEG, WebP or SVG up to 300 KB.'));

            return;
        }
        const logo = await read(file);
        const picture = new Image();
        picture.src = logo;
        try {
            await picture.decode();
            put({ logo });
        } catch {
            toast.error(t('The picture did not open.'));
        }
    }

    async function save() {
        setSaving(true);
        try {
            await send('PUT', '/settings/brand', brand);
            setSaved(brand);
            toast(t('Saved.'));
        } catch (error) {
            toast.error(reason(error));
        } finally {
            setSaving(false);
        }
    }

    return (
        <Sectioned title={t('Settings')} sections={useMySections()}>
            <Head title={t('Brand')} />
            <Unsaved unsaved={JSON.stringify(brand) !== JSON.stringify(saved)} />
            <div className="max-w-2xl">
                <SectionHead title={t('Brand')} />
                <p className="-mt-1 mb-6 text-muted-foreground">
                    {canEdit
                        ? t(
                              'Pages, pictures and texts made in this workspace follow it. Leave empty what you have not decided.',
                          )
                        : t(
                              'Pages, pictures and texts made in this workspace follow it. The owner of the workspace can change it.',
                          )}
                </p>
                <fieldset disabled={!canEdit} className="flex flex-col gap-7">
                    <Row label={t('Logo')}>
                        {brand.logo ? (
                            <div className="flex items-center gap-2">
                                <span className="flex h-16 items-center rounded-xl bg-white p-3 shadow-hairline">
                                    <img src={brand.logo} alt={t('Logo')} className="h-10 max-w-48 object-contain" />
                                </span>
                                {canEdit && (
                                    <IconButton label={t('Remove the logo')} onClick={() => put({ logo: '' })}>
                                        <XIcon />
                                    </IconButton>
                                )}
                            </div>
                        ) : (
                            <Button
                                variant="outline"
                                nativeButton={false}
                                className="self-start"
                                render={<label htmlFor="logo" />}
                            >
                                <ImageUpIcon />
                                {t('Choose a picture')}
                            </Button>
                        )}
                        <input
                            id="logo"
                            type="file"
                            accept={LOGO_KINDS.join()}
                            className="sr-only"
                            aria-label={t('Logo')}
                            onChange={takeLogo}
                        />
                    </Row>
                    <Row label={t('Colors')}>
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                            {(Object.entries(colors) as [Color, string][]).map(([name, label]) => (
                                <ColorField
                                    key={name}
                                    label={label}
                                    value={brand[name]}
                                    onChange={(value) => put({ [name]: value })}
                                />
                            ))}
                        </div>
                    </Row>
                    <Row label={t('Font')}>
                        <Choice
                            label={t('Font')}
                            value={brand.font || 'any'}
                            options={{
                                any: t('Not decided'),
                                sans: t('Plain'),
                                serif: t('Classic'),
                                rounded: t('Round'),
                                mono: t('Typewriter'),
                            }}
                            onChange={(font) => put({ font: font === 'any' ? '' : font })}
                        />
                    </Row>
                    <Row label={t('How your texts sound')} htmlFor="voice">
                        <Textarea
                            id="voice"
                            dir="auto"
                            maxLength={1500}
                            className="min-h-28"
                            placeholder={t(
                                'For example: we speak simply and warmly, address people by name, no exclamation marks',
                            )}
                            value={brand.voice}
                            onChange={(event) => put({ voice: event.target.value })}
                        />
                    </Row>
                    <Preview brand={brand} />
                    {canEdit && (
                        <Button className="self-start" disabled={saving || !fits} onClick={save}>
                            {t('Save')}
                        </Button>
                    )}
                </fieldset>
            </div>
        </Sectioned>
    );
}

function Row({ label, htmlFor, children }: { label: string; htmlFor?: string; children: ReactNode }) {
    return (
        <div className="flex flex-col gap-2.5">
            {htmlFor ? (
                <label htmlFor={htmlFor} className="font-medium">
                    {label}
                </label>
            ) : (
                <h2 className="font-medium">{label}</h2>
            )}
            {children}
        </div>
    );
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
    const id = useId();
    const [typing, setTyping] = useState(false);
    const isWrong = value !== '' && !isColor(value) && !typing;

    function finish() {
        setTyping(false);
        const color = value.trim().toLowerCase().replace(/^#?/, '#');
        onChange(isColor(color) ? color : value.trim());
    }

    return (
        <div className="flex flex-col gap-1.5">
            <span className="text-[13px] text-muted-foreground">{label}</span>
            <span className="flex items-center gap-2">
                <input
                    type="color"
                    aria-label={label}
                    value={isColor(value) ? value : '#ffffff'}
                    className="h-10 w-10 shrink-0 rounded-md bg-transparent"
                    onChange={(event) => onChange(event.target.value)}
                />
                <Input
                    aria-label={t(':color as a code', { color: label })}
                    placeholder="#"
                    maxLength={7}
                    className="h-10 min-w-0 font-mono text-[13px]"
                    value={value}
                    aria-invalid={isWrong || undefined}
                    aria-describedby={isWrong ? id : undefined}
                    onFocus={() => setTyping(true)}
                    onChange={(event) => onChange(event.target.value)}
                    onBlur={finish}
                />
            </span>
            {isWrong && (
                <span id={id} role="alert" className="text-[13px] text-destructive">
                    {t('A code looks like :code', { code: '#2b59f5' })}
                </span>
            )}
        </div>
    );
}

function readable(color: string) {
    const [red = 0, green = 0, blue = 0] = color.match(/[0-9a-f]{2}/g)?.map((part) => parseInt(part, 16)) ?? [];

    return red * 0.299 + green * 0.587 + blue * 0.114 > 150 ? '#111111' : '#ffffff';
}

function Preview({ brand }: { brand: Brand }) {
    const main = brand.main || '#111111';
    const accent = brand.accent || main;

    return (
        <section
            aria-label={t('How it looks')}
            className="flex flex-col items-start gap-4 rounded-2xl p-7 shadow-hairline"
            style={{
                backgroundColor: brand.background || '#ffffff',
                color: brand.words || '#111111',
                fontFamily: FAMILY[brand.font],
            }}
        >
            {brand.logo && <img src={brand.logo} alt="" className="h-9 max-w-40 object-contain" />}
            <p className="text-2xl font-semibold tracking-tight">{t('This is how a heading looks')}</p>
            <p>{t('And this is a text below it, with a color for the things that matter.')}</p>
            <span className="flex gap-2">
                <span className="rounded-lg px-4 py-2" style={{ backgroundColor: main, color: readable(main) }}>
                    {t('Main')}
                </span>
                <span className="rounded-lg px-4 py-2" style={{ backgroundColor: accent, color: readable(accent) }}>
                    {t('Accent')}
                </span>
            </span>
        </section>
    );
}
