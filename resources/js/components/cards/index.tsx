import { Component, lazy, Suspense, useMemo, type ComponentType, type ReactNode } from 'react';

import { t } from '@/lib/i18n';
import type { Step } from '@/types';

import { CardPlace } from './parts';
import type { Card, CardName } from './types';

type Drawn = (props: never) => ReactNode;

// Cards of one kind come in one file, so a chat loads only what it shows.
const from = <Name extends string>(load: () => Promise<Record<Name, Drawn>>, name: Name) =>
    lazy(async () => ({ default: (await load())[name] as ComponentType }));
const sky = () => import('./sky');
const market = () => import('./market');
const media = () => import('./media');
const home = () => import('./home');
const money = () => import('./money');
const travel = () => import('./travel');
const data = () => import('./data');
const learn = () => import('./learn');
const work = () => import('./work');

/** Takes all cards while the page has nothing to do. A release removes the old files, and a card asked for later would
 * load the whole page again in the middle of an answer. */
export function loadCards() {
    const load = () => [sky, market, media, home, money, travel, data, learn, work].forEach((file) => void file());
    if (!('requestIdleCallback' in window)) {
        const timer = setTimeout(load, 2000);

        return () => clearTimeout(timer);
    }
    const idle = requestIdleCallback(load);

    return () => cancelIdleCallback(idle);
}

const CARDS: Record<CardName, ComponentType> = {
    weather: from(sky, 'Weather'),
    rates: from(market, 'Rates'),
    crypto: from(market, 'Crypto'),
    video: from(media, 'Video'),
    before_after: from(media, 'BeforeAfter'),
    recipe: from(home, 'Recipe'),
    timer: from(home, 'Timer'),
    checklist: from(home, 'Checklist'),
    countdown: from(home, 'Countdown'),
    event: from(home, 'Event'),
    nutrition: from(home, 'Nutrition'),
    workout: from(home, 'Workout'),
    loan: from(money, 'Loan'),
    split: from(money, 'Split'),
    units: from(money, 'Units'),
    trip: from(travel, 'Trip'),
    places: from(travel, 'Places'),
    flights: from(travel, 'Flights'),
    clock: from(travel, 'Clock'),
    chart: from(data, 'Chart'),
    numbers: from(data, 'Numbers'),
    products: from(data, 'Products'),
    decision: from(data, 'Decision'),
    timeline: from(data, 'Timeline'),
    game: from(data, 'Game'),
    quiz: from(learn, 'Quiz'),
    flashcards: from(learn, 'Flashcards'),
    word: from(learn, 'Word'),
    guide: from(learn, 'Guide'),
    palette: from(work, 'Palette'),
    letter: from(work, 'Letter'),
};

const Player = lazy(async () => ({ default: (await media()).Sound }));

/** A card that cannot be drawn must not take the whole chat with it. */
class Safe extends Component<{ children: ReactNode }, { failed: boolean }> {
    state = { failed: false };

    static getDerivedStateFromError() {
        return { failed: true };
    }

    render() {
        return this.state.failed ? (
            <p className="text-muted-foreground">{t('This card could not be shown.')}</p>
        ) : (
            this.props.children
        );
    }
}

export function CardComes() {
    return (
        <div role="status" className="my-1.5 w-full max-w-xl animate-pulse rounded-2xl bg-card p-5 shadow-hairline">
            <span className="sr-only">{t('A card is being made')}</span>
            <div className="h-4 w-2/5 rounded-md bg-accent" />
            <div className="mt-4 h-24 rounded-xl bg-accent" />
            <div className="mt-3 h-4 w-3/4 rounded-md bg-accent" />
        </div>
    );
}

export function CardView({ card, id, files = '/files' }: { card: Card; id?: string; files?: string }) {
    const place = useMemo(() => ({ id, files }), [id, files]);
    // The type of the data follows from the name of the card, which TypeScript cannot carry through the table.
    const Drawn = CARDS[card.card] as unknown as ComponentType<Card> | undefined;

    return (
        Drawn && (
            <Safe>
                <CardPlace value={place}>
                    <Suspense fallback={<CardComes />}>
                        <Drawn {...card} />
                    </Suspense>
                </CardPlace>
            </Safe>
        )
    );
}

/** The cards of an answer, and a place for those on their way. */
export function StepCards({ steps, messageId }: { steps: Step[]; messageId: number }) {
    return steps.map(
        (step) =>
            step.tool === 'show_card' &&
            (step.detail?.card ? (
                <CardView key={step.call_id} card={step.detail.card} id={`${messageId}.${step.call_id}`} />
            ) : (
                step.status === 'running' && <CardComes key={step.call_id} />
            )),
    );
}

export function Sound(props: { src: string; name: string; edit?: string }) {
    return (
        <Suspense fallback={<div className="my-1.5 h-24 w-full max-w-xl rounded-2xl bg-muted" />}>
            <Player {...props} />
        </Suspense>
    );
}
