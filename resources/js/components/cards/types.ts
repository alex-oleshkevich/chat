import type { Quantity } from '@/lib/units';

export interface Hour {
    at: number;
    hours: number;
    degrees: number;
    feels: number;
    sky: string;
    rain: number;
    wind: number;
    humidity: number;
}

export interface Rate {
    date: string;
    rate: number;
}

export type Look = 'line' | 'area' | 'bar' | 'donut';

export interface Series {
    name: string;
    values: number[];
}

type Maybe<T> = T | null;

/** The data of every card, as src/actions/cards.rs lets it through. */
export interface Cards {
    weather: { place: string; timezone: string; forecast: Hour[] };
    rates: { base: string; quote: string; amount: number; history: Rate[] };
    crypto: { coin: string; currency: string; history: Rate[] };
    video: { id: string; title: string; author: string; chapters: { at: number; title: string }[] };
    before_after: { title: string; before: string; after: string };
    recipe: {
        title: string;
        portions: number;
        minutes: number;
        ingredients: { name: string; amount: Maybe<number>; unit: Maybe<string> }[];
        steps: { text: string; minutes: Maybe<number> }[];
        note: Maybe<string>;
    };
    timer: { title: string; phases: { name: string; seconds: number }[]; repeat: number };
    checklist: { title: string; groups: { name: Maybe<string>; items: string[] }[] };
    countdown: { title: string; date: string; note: Maybe<string> };
    event: { title: string; start: string; end: string; place: Maybe<string>; note: Maybe<string> };
    nutrition: {
        title: string;
        portions: number;
        calories: number;
        protein: number;
        fat: number;
        carbs: number;
        items: { name: string; calories: number }[];
    };
    workout: {
        title: string;
        exercises: { name: string; sets: number; reps: string; weight: Maybe<string>; rest: number }[];
    };
    loan: { title: string; currency: string; amount: number; rate: number; years: number };
    split: { title: string; currency: string; total: number; people: number; tip: number };
    units: { quantity: Quantity; from: string; to: string; amount: number };
    trip: {
        title: string;
        days: {
            title: string;
            date: Maybe<string>;
            stops: { time: Maybe<string>; name: string; note: Maybe<string>; address: Maybe<string> }[];
        }[];
    };
    places: {
        title: string;
        places: {
            name: string;
            kind: string;
            address: string;
            rating: Maybe<number>;
            price: Maybe<number>;
            hours: Maybe<string>;
            note: Maybe<string>;
            link: Maybe<string>;
        }[];
    };
    flights: {
        title: string;
        currency: string;
        flights: {
            airline: string;
            number: string;
            from: string;
            to: string;
            departs: string;
            arrives: string;
            minutes: number;
            stops: number;
            price: Maybe<number>;
            link: Maybe<string>;
        }[];
    };
    clock: { title: string; cities: { name: string; timezone: string }[] };
    chart: {
        title: string;
        look: Look;
        labels: string[];
        series: Series[];
        unit: Maybe<string>;
        note: Maybe<string>;
    };
    numbers: {
        title: string;
        items: { label: string; value: string; change: Maybe<number>; less_is_better: boolean; trend: number[] }[];
    };
    products: {
        title: string;
        currency: string;
        items: {
            name: string;
            price: number;
            rating: Maybe<number>;
            best: boolean;
            pluses: string[];
            minuses: string[];
            specs: { name: string; value: string }[];
            link: Maybe<string>;
        }[];
    };
    decision: { title: string; options: string[]; criteria: { name: string; weight: number; scores: number[] }[] };
    timeline: { title: string; events: { when: string; title: string; text: string }[] };
    game: {
        competition: string;
        status: string;
        home: string;
        away: string;
        home_score: number;
        away_score: number;
        events: { minute: string; side: 'home' | 'away'; text: string }[];
        stats: { name: string; home: number; away: number }[];
    };
    quiz: { title: string; questions: { question: string; options: string[]; right: number; why: string }[] };
    flashcards: { title: string; cards: { front: string; back: string }[] };
    word: {
        word: string;
        language: string;
        sound: Maybe<string>;
        kind: string;
        meanings: { meaning: string; example: string; translation: string }[];
    };
    guide: { title: string; steps: { title: string; text: string }[] };
    palette: { title: string; colors: { name: string; hex: string }[] };
    letter: {
        title: string;
        to: Maybe<string>;
        versions: { name: string; subject: Maybe<string>; text: string }[];
    };
}

export type CardName = keyof Cards;

export type Card = { [Name in CardName]: { card: Name } & Cards[Name] }[CardName];
