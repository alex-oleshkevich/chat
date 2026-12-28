import { Component, type ComponentType, type ReactNode } from 'react';
import { View } from 'react-native';

import type { Card, CardName } from '@/components/cards/types';
import { Txt } from '@/components/ui';
import { t } from '@/lib/i18n';
import { useColors } from '@/lib/theme';
import type { Step } from '@/types';

import { Chart, Decision, Game, Numbers, Products, Timeline } from './data';
import { Checklist, Countdown, Event, Nutrition, Recipe, Timer, Workout } from './home';
import { Flashcards, Guide, Quiz, Word } from './learn';
import { Crypto, Rates } from './market';
import { BeforeAfter, Video } from './media';
import { Loan, Split, Units } from './money';
import { CardId, Shell } from './parts';
import { Weather } from './sky';
import { Clock, Flights, Places, Trip } from './travel';
import { Letter, Palette } from './work';

const CARDS = {
    weather: Weather,
    rates: Rates,
    crypto: Crypto,
    video: Video,
    before_after: BeforeAfter,
    recipe: Recipe,
    timer: Timer,
    checklist: Checklist,
    countdown: Countdown,
    event: Event,
    nutrition: Nutrition,
    workout: Workout,
    loan: Loan,
    split: Split,
    units: Units,
    trip: Trip,
    places: Places,
    flights: Flights,
    clock: Clock,
    chart: Chart,
    numbers: Numbers,
    products: Products,
    decision: Decision,
    timeline: Timeline,
    game: Game,
    quiz: Quiz,
    flashcards: Flashcards,
    word: Word,
    guide: Guide,
    palette: Palette,
    letter: Letter,
} satisfies Record<CardName, unknown>;

/** A card that cannot be drawn must not take the whole chat with it. */
class Safe extends Component<{ children: ReactNode }, { failed: boolean }> {
    state = { failed: false };

    static getDerivedStateFromError() {
        return { failed: true };
    }

    render() {
        return this.state.failed ? <Txt tone="muted">{t('This card could not be shown.')}</Txt> : this.props.children;
    }
}

export function CardView({ card, id }: { card: Card; id: string }) {
    // The type of the data follows from the name of the card, which TypeScript cannot carry through the table.
    const Drawn = CARDS[card.card] as unknown as ComponentType<Card> | undefined;

    return Drawn ? (
        <Safe>
            <CardId value={id}>
                <Drawn {...card} />
            </CardId>
        </Safe>
    ) : (
        // The website learned a new card and this app is not updated yet.
        <Txt tone="muted">{t('This card could not be shown.')}</Txt>
    );
}

function CardComes() {
    const back = { backgroundColor: useColors().fill, borderRadius: 8 };

    return (
        <Shell style={{ padding: 18, gap: 12 }}>
            <View accessibilityLabel={t('A card is being made')} style={[back, { width: '40%', height: 16 }]} />
            <View style={[back, { height: 96 }]} />
            <View style={[back, { width: '75%', height: 16 }]} />
        </Shell>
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
