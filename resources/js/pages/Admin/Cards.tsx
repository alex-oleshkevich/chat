import { Head } from '@inertiajs/react';
import { useEffect, useState, type ReactNode } from 'react';

import { AdminHead } from '@/components/admin-layout';
import { CardComes, CardView, Sound } from '@/components/cards';
import { samplesIn, type Sample, type Shelf } from '@/components/cards/samples';
import tune from '@/components/cards/samples/tune.mp3';
import type { Card } from '@/components/cards/types';
import { SectionHead } from '@/components/section-nav';
import { locale, t } from '@/lib/i18n';

export default function Cards({ live }: { live?: Card[] }) {
    const [shelves, setShelves] = useState<Shelf[]>([]);

    useEffect(() => {
        void samplesIn(locale()).then(setShelves);
    }, []);

    const asks: Partial<Record<Card['card'], string>> = {
        weather: t('What is the weather in Warsaw this week?'),
        rates: t('How much is 100 euros in zloty?'),
        crypto: t('How much is bitcoin now?'),
    };
    const fresh: Sample[] = (live ?? []).map((card) => ({ card, ask: asks[card.card] ?? '' }));

    return (
        <>
            <Head title={t('Cards')} />
            <AdminHead title={t('Cards')} />
            <p className="mb-6 max-w-xl text-muted-foreground">
                {t(
                    'The answer picks a card by itself when it fits the question. Press, move and try them here: what they show is an example.',
                )}
            </p>
            <Row name={t('Fresh data')}>
                {live === undefined && [0, 1, 2].map((place) => <CardComes key={place} />)}
                {fresh.map((sample) => (
                    <Example key={sample.card.card} {...sample} />
                ))}
            </Row>
            {shelves.map((shelf, index) => (
                <Row key={shelf.name} name={shelf.name}>
                    {shelf.samples.map((sample) => (
                        <Example key={sample.ask} {...sample} />
                    ))}
                    {index === shelves.length - 1 && (
                        <Asked ask={t('Compose a calm piano tune for a morning video')}>
                            <Sound src={tune} name={t('Morning tune')} />
                        </Asked>
                    )}
                </Row>
            ))}
        </>
    );
}

function Row({ name, children }: { name: string; children: ReactNode }) {
    return (
        <section className="mb-10">
            <SectionHead title={name} />
            <div className="gap-x-6 xl:columns-2 min-[1900px]:columns-3">{children}</div>
        </section>
    );
}

function Example({ ask, card }: Sample) {
    return (
        <Asked ask={ask}>
            <CardView card={card} />
        </Asked>
    );
}

function Asked({ ask, children }: { ask: string; children: ReactNode }) {
    return (
        <div className="mb-6 max-w-xl break-inside-avoid">
            <p className="mb-2 px-1 text-[13px] text-muted-foreground">{ask}</p>
            {children}
        </div>
    );
}
