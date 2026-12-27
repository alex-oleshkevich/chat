import { Head, router } from '@inertiajs/react';
import { ArrowUpRightIcon } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';

import { CardComes, CardView, Sound } from '@/components/cards';
import { samplesIn, type Sample, type Shelf } from '@/components/cards/samples';
import tune from '@/components/cards/samples/tune.mp3';
import type { Card } from '@/components/cards/types';
import { SectionHead, Sectioned } from '@/components/section-nav';
import { mySections } from '@/components/sections';
import { Button } from '@/components/ui/button';
import { locale, t } from '@/lib/i18n';
import { drafts } from '@/lib/storage';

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
            <Sectioned title={t('Settings')} sections={mySections()}>
                <p className="mb-6 max-w-xl text-muted-foreground">
                    {t(
                        'The answer picks a card by itself when it fits the question. Press, move and try them here: what they show is an example.',
                    )}
                </p>
                <Row name={t('Fresh data')}>
                    {live === undefined && [0, 1, 2].map((place) => <CardComes key={place} />)}
                    {fresh.map((sample) => (
                        <Try key={sample.card.card} {...sample} />
                    ))}
                </Row>
                {shelves.map((shelf, index) => (
                    <Row key={shelf.name} name={shelf.name}>
                        {shelf.samples.map((sample) => (
                            <Try key={sample.ask} {...sample} />
                        ))}
                        {index === shelves.length - 1 && (
                            <Asked ask={t('Compose a calm piano tune for a morning video')}>
                                <Sound src={tune} name={t('Morning tune')} />
                            </Asked>
                        )}
                    </Row>
                ))}
            </Sectioned>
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

function Try({ ask, card }: Sample) {
    return (
        <Asked ask={ask}>
            <CardView card={card} />
        </Asked>
    );
}

function Asked({ ask, children }: { ask: string; children: ReactNode }) {
    function begin() {
        drafts.write('new:0', ask);
        router.visit('/');
    }

    return (
        <div className="mb-6 max-w-xl break-inside-avoid">
            <div className="flex items-center justify-between gap-3 px-1">
                <p className="min-w-0 text-[13px] text-muted-foreground">{ask}</p>
                <Button variant="ghost" size="sm" className="shrink-0" onClick={begin}>
                    {t('Try it')}
                    <ArrowUpRightIcon />
                </Button>
            </div>
            {children}
        </div>
    );
}
