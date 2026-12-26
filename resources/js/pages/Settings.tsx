import { Form, Head, usePage } from '@inertiajs/react';
import type { ReactNode } from 'react';

import { Bar, Title } from '@/components/app-layout';
import { FormField } from '@/components/form-field';
import { LanguageSelect } from '@/components/language-select';
import { Button } from '@/components/ui/button';
import { FieldGroup } from '@/components/ui/field';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { t } from '@/lib/i18n';
import { usePreference, type Theme } from '@/lib/storage';

export default function Settings() {
    const { user, workspace } = usePage().props;
    const [theme, setTheme] = usePreference<Theme>('theme', 'system');
    const [enterKey, setEnterKey] = usePreference<'send' | 'newline'>('enter', 'send');

    return (
        <>
            <Head title={t('Settings')} />
            <Bar>
                <Title>{t('Settings')}</Title>
            </Bar>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-16 md:px-6">
                <div className="flex max-w-xl flex-col gap-10">
                    <Section title={t('On this device')}>
                        <Line label={t('Language')}>
                            <LanguageSelect />
                        </Line>
                        <Line label={t('Look')}>
                            <Choice
                                label={t('Look')}
                                value={theme}
                                options={{ system: t('Like the system'), light: t('Light'), dark: t('Dark') }}
                                onChange={setTheme}
                            />
                        </Line>
                        <Line label={t('Enter key')}>
                            <Choice
                                label={t('Enter key')}
                                value={enterKey}
                                options={{ send: t('Sends the question'), newline: t('Starts a new line') }}
                                onChange={setEnterKey}
                            />
                        </Line>
                    </Section>
                    <Section title={t('Profile')}>
                        <Form method="put" action="/settings/profile">
                            {({ errors, processing }) => (
                                <FieldGroup>
                                    <FormField
                                        name="name"
                                        label={t('Your name')}
                                        autoComplete="name"
                                        defaultValue={user?.name}
                                        maxLength={80}
                                        required
                                        error={errors.name}
                                    />
                                    <Save disabled={processing} />
                                </FieldGroup>
                            )}
                        </Form>
                    </Section>
                    <Section title={t('Email')}>
                        <Form method="put" action="/settings/email" resetOnSuccess={['email_password']}>
                            {({ errors, processing }) => (
                                <FieldGroup>
                                    <FormField
                                        name="email"
                                        label={t('Email')}
                                        type="email"
                                        autoComplete="email"
                                        defaultValue={user?.email}
                                        required
                                        error={errors.email}
                                    />
                                    <FormField
                                        name="email_password"
                                        label={t('Current password')}
                                        type="password"
                                        autoComplete="current-password"
                                        required
                                        error={errors.email_password}
                                    />
                                    <Save disabled={processing} />
                                </FieldGroup>
                            )}
                        </Form>
                    </Section>
                    <Section title={t('Password')}>
                        <Form method="put" action="/settings/password" resetOnSuccess resetOnError>
                            {({ errors, processing }) => (
                                <FieldGroup>
                                    <FormField
                                        name="current_password"
                                        label={t('Current password')}
                                        type="password"
                                        autoComplete="current-password"
                                        required
                                        error={errors.current_password}
                                    />
                                    <FormField
                                        name="password"
                                        label={t('New password')}
                                        type="password"
                                        autoComplete="new-password"
                                        minLength={10}
                                        required
                                        hint={t('At least 10 characters')}
                                        error={errors.password}
                                    />
                                    <Save disabled={processing} />
                                </FieldGroup>
                            )}
                        </Form>
                    </Section>
                    {workspace && workspace.role !== 'member' && (
                        <Section title={t('Workspace')}>
                            <Form method="put" action="/workspace">
                                {({ errors, processing }) => (
                                    <FieldGroup>
                                        <FormField
                                            id="workspace-name"
                                            name="name"
                                            label={t('Name')}
                                            defaultValue={workspace.name}
                                            maxLength={80}
                                            required
                                            error={errors.name}
                                        />
                                        <Save disabled={processing} />
                                    </FieldGroup>
                                )}
                            </Form>
                        </Section>
                    )}
                </div>
            </div>
        </>
    );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section className="flex flex-col gap-4">
            <h2 className="text-base font-semibold tracking-tight">{title}</h2>
            {children}
        </section>
    );
}

function Line({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="flex items-center justify-between gap-4">
            <span>{label}</span>
            {children}
        </div>
    );
}

function Save({ disabled }: { disabled: boolean }) {
    return (
        <Button type="submit" className="self-start" disabled={disabled}>
            {t('Save')}
        </Button>
    );
}

interface ChoiceProps<T extends string> {
    label: string;
    value: T;
    options: Record<T, string>;
    onChange: (value: T) => void;
}

function Choice<T extends string>({ label, value, options, onChange }: ChoiceProps<T>) {
    return (
        <Select items={options} value={value} onValueChange={(next) => next && onChange(next)}>
            <SelectTrigger aria-label={label} className="w-52">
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
