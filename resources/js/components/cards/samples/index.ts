import type { Card } from '../types';
import after from './after.svg?url';
import before from './before.svg?url';

export interface Sample {
    /** What to write in a chat to get such a card. */
    ask: string;
    card: Card;
}

export interface Shelf {
    name: string;
    samples: Sample[];
}

const files = import.meta.glob<Record<string, string>>('./*.json', { import: 'default' });

const MINUTE = 60;

/** The same moment some days ahead, as a card wants it. */
function ahead(days: number, time: string) {
    const date = new Date();
    date.setDate(date.getDate() + days);
    const day = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0'));

    return `${day.join('-')}${time && `T${time}`}`;
}

export async function samplesIn(language: string): Promise<Shelf[]> {
    const words = (await files[`./${language}.json`]?.()) ?? {};
    const s = (text: string) => words[text] ?? text;
    const nothing = { amount: null, unit: null };

    return [
        {
            name: s('Every day'),
            samples: [
                {
                    ask: s('How do I make carbonara for two?'),
                    card: {
                        card: 'recipe',
                        title: s('Carbonara'),
                        portions: 2,
                        minutes: 25,
                        ingredients: [
                            { name: s('Spaghetti'), amount: 200, unit: s('g') },
                            { name: s('Guanciale or bacon'), amount: 100, unit: s('g') },
                            { name: s('Egg yolks'), amount: 3, unit: null },
                            { name: s('Pecorino'), amount: 50, unit: s('g') },
                            { name: s('Black pepper'), ...nothing },
                        ],
                        steps: [
                            { text: s('Fry the bacon on a low heat until it is golden.'), minutes: 8 },
                            { text: s('Boil the pasta and keep a cup of its water.'), minutes: 9 },
                            { text: s('Mix the yolks with the cheese and pepper.'), minutes: null },
                            {
                                text: s(
                                    'Take the pan off the heat and stir in the pasta, the sauce and a little water.',
                                ),
                                minutes: null,
                            },
                        ],
                        note: s('Do not add the eggs over the fire, or they turn into an omelette.'),
                    },
                },
                {
                    ask: s('Set a timer: 25 minutes of work and a 5 minute break, four rounds'),
                    card: {
                        card: 'timer',
                        title: s('Work in rounds'),
                        phases: [
                            { name: s('Work'), seconds: 25 * MINUTE },
                            { name: s('Break'), seconds: 5 * MINUTE },
                        ],
                        repeat: 4,
                    },
                },
                {
                    ask: s('Make a packing list for a weekend in the mountains'),
                    card: {
                        card: 'checklist',
                        title: s('A weekend in the mountains'),
                        groups: [
                            {
                                name: s('Clothes'),
                                items: [s('Rain jacket'), s('Warm sweater'), s('Two pairs of socks')],
                            },
                            {
                                name: s('In the backpack'),
                                items: [s('Water, two liters'), s('First aid kit'), s('Charged power bank')],
                            },
                        ],
                    },
                },
                {
                    ask: s('Count down to the New Year'),
                    card: {
                        card: 'countdown',
                        title: s('Until the New Year'),
                        date: `${new Date().getFullYear() + 1}-01-01T00:00`,
                        note: null,
                    },
                },
                {
                    ask: s('Make an event: dinner with Anna next Friday at seven, Trattoria Da Enzo'),
                    card: {
                        card: 'event',
                        title: s('Dinner with Anna'),
                        start: ahead(5, '19:00'),
                        end: ahead(5, '21:30'),
                        place: s('Trattoria Da Enzo, Rome'),
                        note: s('Book a table by the window'),
                    },
                },
                {
                    ask: s('How many calories are in a chicken and avocado bowl?'),
                    card: {
                        card: 'nutrition',
                        title: s('Chicken and avocado bowl'),
                        portions: 1,
                        calories: 612,
                        protein: 42,
                        fat: 26,
                        carbs: 52,
                        items: [
                            { name: s('Chicken breast, 150 g'), calories: 248 },
                            { name: s('Rice, 150 g'), calories: 195 },
                            { name: s('Avocado, half'), calories: 160 },
                            { name: s('Vegetables'), calories: 9 },
                        ],
                    },
                },
                {
                    ask: s('Give me a full body workout for home, 30 minutes'),
                    card: {
                        card: 'workout',
                        title: s('Full body at home'),
                        exercises: [
                            { name: s('Squats'), sets: 4, reps: s('12 times'), weight: null, rest: 60 },
                            { name: s('Push-ups'), sets: 3, reps: s('10 times'), weight: null, rest: 60 },
                            { name: s('Dumbbell row'), sets: 3, reps: s('12 times'), weight: s('8 kg'), rest: 45 },
                            { name: s('Plank'), sets: 3, reps: s('40 seconds'), weight: null, rest: 30 },
                        ],
                    },
                },
            ],
        },
        {
            name: s('Money'),
            samples: [
                {
                    ask: s('What will I pay for a loan of 300,000 zloty at 7.2% for 20 years?'),
                    card: {
                        card: 'loan',
                        title: s('Loan for a flat'),
                        currency: 'PLN',
                        amount: 300_000,
                        rate: 7.2,
                        years: 20,
                    },
                },
                {
                    ask: s('Split a bill of 86.40 euros between four, with a 10% tip'),
                    card: {
                        card: 'split',
                        title: s('Dinner for four'),
                        currency: 'EUR',
                        total: 86.4,
                        people: 4,
                        tip: 10,
                    },
                },
                {
                    ask: s('How many kilometers are in 26.2 miles?'),
                    card: { card: 'units', quantity: 'length', from: 'mi', to: 'km', amount: 26.2 },
                },
            ],
        },
        {
            name: s('Travel'),
            samples: [
                {
                    ask: s('Plan two days in Rome without rushing'),
                    card: {
                        card: 'trip',
                        title: s('Two days in Rome'),
                        days: [
                            {
                                title: s('The ancient city'),
                                date: ahead(20, ''),
                                stops: [
                                    {
                                        time: '09:00',
                                        name: s('Colosseum'),
                                        note: s('Come at the opening, there are no lines yet'),
                                        address: 'Piazza del Colosseo, 1',
                                    },
                                    { time: '12:30', name: s('Lunch in Monti'), note: null, address: null },
                                    {
                                        time: '15:00',
                                        name: s('Pantheon'),
                                        note: s('Look for the ray of light under the dome'),
                                        address: 'Piazza della Rotonda',
                                    },
                                ],
                            },
                            {
                                title: s('Across the river'),
                                date: ahead(21, ''),
                                stops: [
                                    {
                                        time: '10:00',
                                        name: s('Vatican Museums'),
                                        note: s('Buy tickets ahead'),
                                        address: 'Viale Vaticano',
                                    },
                                    {
                                        time: '16:00',
                                        name: s('A walk in Trastevere'),
                                        note: s('Narrow streets, coffee and gelato'),
                                        address: null,
                                    },
                                ],
                            },
                        ],
                    },
                },
                {
                    ask: s('Where to drink good coffee in the center of Krakow?'),
                    card: {
                        card: 'places',
                        title: s('Coffee in Krakow'),
                        places: [
                            {
                                name: s('Coffee house by the square'),
                                kind: s('Coffee house'),
                                address: 'Rynek Główny, Kraków',
                                rating: 4.6,
                                price: 2,
                                hours: '8:00–20:00',
                                note: s('Bright, quiet in the morning, strong filter coffee'),
                                link: null,
                            },
                            {
                                name: s('Bakery on the corner'),
                                kind: s('Bakery'),
                                address: 'Kazimierz, Kraków',
                                rating: 4.8,
                                price: 1,
                                hours: '7:00–17:00',
                                note: s('Bread and cardamom buns'),
                                link: null,
                            },
                            {
                                name: s('Roastery in the yard'),
                                kind: s('Roastery'),
                                address: 'Podgórze, Kraków',
                                rating: 4.7,
                                price: 3,
                                hours: '9:00–19:00',
                                note: null,
                                link: null,
                            },
                        ],
                    },
                },
                {
                    ask: s('Find flights from Warsaw to Lisbon next month'),
                    card: {
                        card: 'flights',
                        title: s('Warsaw to Lisbon'),
                        currency: 'EUR',
                        flights: [
                            {
                                airline: s('Direct airline'),
                                number: 'EX 571',
                                from: 'WAW',
                                to: 'LIS',
                                departs: ahead(30, '11:10'),
                                arrives: ahead(30, '14:35'),
                                minutes: 265,
                                stops: 0,
                                price: 184,
                                link: null,
                            },
                            {
                                airline: s('Night airline'),
                                number: 'EX 902',
                                from: 'WAW',
                                to: 'LIS',
                                departs: ahead(30, '18:20'),
                                arrives: ahead(31, '00:45'),
                                minutes: 445,
                                stops: 1,
                                price: 121,
                                link: null,
                            },
                        ],
                    },
                },
                {
                    ask: s('What time is it in New York, Warsaw and Tokyo?'),
                    card: {
                        card: 'clock',
                        title: s('Time of the team'),
                        cities: [
                            { name: s('New York'), timezone: 'America/New_York' },
                            { name: s('Warsaw'), timezone: 'Europe/Warsaw' },
                            { name: s('Tokyo'), timezone: 'Asia/Tokyo' },
                        ],
                    },
                },
            ],
        },
        {
            name: s('Numbers and choices'),
            samples: [
                {
                    ask: s('Draw a chart of sales in the shop and online for half a year'),
                    card: {
                        card: 'chart',
                        title: s('Sales for half a year'),
                        look: 'bar',
                        labels: [s('Jan'), s('Feb'), s('Mar'), s('Apr'), s('May'), s('Jun')],
                        series: [
                            { name: s('In the shop'), values: [42, 38, 51, 47, 55, 61] },
                            { name: s('Online'), values: [18, 24, 29, 37, 41, 52] },
                        ],
                        unit: s('thousand'),
                        note: null,
                    },
                },
                {
                    ask: s('Show how I spend my money by parts'),
                    card: {
                        card: 'chart',
                        title: s('Spending in a month'),
                        look: 'donut',
                        labels: [s('Home'), s('Food'), s('Transport'), s('Fun'), s('Savings')],
                        series: [{ name: s('Spent'), values: [1450, 820, 310, 260, 600] }],
                        unit: '€',
                        note: null,
                    },
                },
                {
                    ask: s('Show the main numbers of the shop for the week'),
                    card: {
                        card: 'numbers',
                        title: s('The shop this week'),
                        items: [
                            {
                                label: s('Income'),
                                value: s('€12,480'),
                                change: 8.4,
                                less_is_better: false,
                                trend: [9, 11, 10, 12, 11, 14, 15],
                            },
                            {
                                label: s('Orders'),
                                value: '316',
                                change: 3.1,
                                less_is_better: false,
                                trend: [40, 42, 39, 47, 44, 51, 53],
                            },
                            {
                                label: s('Returns'),
                                value: s('2.1%'),
                                change: -0.6,
                                less_is_better: true,
                                trend: [3.1, 2.9, 3, 2.6, 2.4, 2.2, 2.1],
                            },
                        ],
                    },
                },
                {
                    ask: s('Compare three headphones for the office'),
                    card: {
                        card: 'products',
                        title: s('Headphones for the office'),
                        currency: 'EUR',
                        items: [
                            {
                                name: s('Quiet Pro'),
                                price: 279,
                                rating: 4.7,
                                best: true,
                                pluses: [s('Best noise cancelling'), s('30 hours of work')],
                                minuses: [s('Do not fold')],
                                specs: [
                                    { name: s('Battery'), value: s('30 h') },
                                    { name: s('Weight'), value: s('250 g') },
                                ],
                                link: null,
                            },
                            {
                                name: s('Light Air'),
                                price: 149,
                                rating: 4.4,
                                best: false,
                                pluses: [s('Very light'), s('Two devices at once')],
                                minuses: [s('Weaker microphone')],
                                specs: [
                                    { name: s('Battery'), value: s('40 h') },
                                    { name: s('Weight'), value: s('190 g') },
                                ],
                                link: null,
                            },
                            {
                                name: s('Simple One'),
                                price: 69,
                                rating: 4.1,
                                best: false,
                                pluses: [s('Low price')],
                                minuses: [s('No noise cancelling')],
                                specs: [
                                    { name: s('Battery'), value: s('24 h') },
                                    { name: s('Weight'), value: s('210 g') },
                                ],
                                link: null,
                            },
                        ],
                    },
                },
                {
                    ask: s('Help me choose: rent a flat, buy one or build a house'),
                    card: {
                        card: 'decision',
                        title: s('Rent, buy or build?'),
                        options: [s('Rent'), s('Buy a flat'), s('Build a house')],
                        criteria: [
                            { name: s('Money at the start'), weight: 4, scores: [9, 4, 2] },
                            { name: s('Freedom to move'), weight: 2, scores: [10, 5, 2] },
                            { name: s('It is mine'), weight: 4, scores: [1, 8, 10] },
                            { name: s('Little trouble'), weight: 3, scores: [8, 7, 2] },
                        ],
                    },
                },
                {
                    ask: s('Tell the history of space flights in dates'),
                    card: {
                        card: 'timeline',
                        title: s('The way to space'),
                        events: [
                            {
                                when: '1957',
                                title: s('The first satellite'),
                                text: s('Sputnik 1 goes around the Earth'),
                            },
                            {
                                when: '1961',
                                title: s('The first person'),
                                text: s('Yuri Gagarin flies for 108 minutes'),
                            },
                            { when: '1969', title: s('Steps on the Moon'), text: s('Apollo 11 lands with two people') },
                            { when: '1998', title: s('A house in orbit'), text: s('The space station begins to grow') },
                        ],
                    },
                },
                {
                    ask: s('How did the World Cup final of 2022 end?'),
                    card: {
                        card: 'game',
                        competition: s('World Cup 2022, final'),
                        status: s('4:2 on penalties'),
                        home: s('Argentina'),
                        away: s('France'),
                        home_score: 3,
                        away_score: 3,
                        events: [
                            { minute: "23'", side: 'home', text: s('Messi (pen.)') },
                            { minute: "36'", side: 'home', text: s('Di María') },
                            { minute: "80'", side: 'away', text: s('Mbappé (pen.)') },
                            { minute: "81'", side: 'away', text: s('Mbappé') },
                            { minute: "108'", side: 'home', text: s('Messi') },
                            { minute: "118'", side: 'away', text: s('Mbappé (pen.)') },
                        ],
                        stats: [],
                    },
                },
            ],
        },
        {
            name: s('Learning and work'),
            samples: [
                {
                    ask: s('Make a short quiz about the Solar System'),
                    card: {
                        card: 'quiz',
                        title: s('The Solar System'),
                        questions: [
                            {
                                question: s('Which planet is the hottest?'),
                                options: [s('Mercury'), s('Venus'), s('Mars')],
                                right: 1,
                                why: s('Its thick air keeps the heat, about 465 °C.'),
                            },
                            {
                                question: s('How long does sunlight fly to the Earth?'),
                                options: [s('8 seconds'), s('8 minutes'), s('8 hours')],
                                right: 1,
                                why: s('150 million kilometers at the speed of light.'),
                            },
                        ],
                    },
                },
                {
                    ask: s('Make flashcards with Italian words for a restaurant'),
                    card: {
                        card: 'flashcards',
                        title: s('Italian in a restaurant'),
                        cards: [
                            { front: 'Il conto, per favore', back: s('The bill, please') },
                            { front: 'Acqua naturale', back: s('Still water') },
                            { front: 'Vorrei ordinare', back: s('I would like to order') },
                        ],
                    },
                },
                {
                    ask: s('What does the word “serendipity” mean?'),
                    card: {
                        card: 'word',
                        word: 'serendipity',
                        language: 'en-GB',
                        sound: '/ˌserənˈdɪpəti/',
                        kind: s('noun'),
                        meanings: [
                            {
                                meaning: s('a happy find made by chance'),
                                example: 'We found this place by pure serendipity.',
                                translation: s('We found this place by a happy chance.'),
                            },
                        ],
                    },
                },
                {
                    ask: s('How do I bleed a radiator?'),
                    card: {
                        card: 'guide',
                        title: s('Let the air out of a radiator'),
                        steps: [
                            {
                                title: s('Turn the heating off'),
                                text: s('Wait half an hour, so the water is not hot.'),
                            },
                            {
                                title: s('Put a bowl under the valve'),
                                text: s('It is a small screw at the top, on one side.'),
                            },
                            {
                                title: s('Turn the key half a turn'),
                                text: s('Air will hiss. Close the valve when water runs in an even stream.'),
                            },
                        ],
                    },
                },
                {
                    ask: s('Pick colors for the site of a coffee shop'),
                    card: {
                        card: 'palette',
                        title: s('Colors for a coffee shop'),
                        colors: [
                            { name: s('Espresso'), hex: '#2f1f1a' },
                            { name: s('Cinnamon'), hex: '#a4552b' },
                            { name: s('Milk foam'), hex: '#f4eadc' },
                            { name: s('Mint'), hex: '#7fb7a3' },
                            { name: s('Berry'), hex: '#b5304a' },
                        ],
                    },
                },
                {
                    ask: s('Write to a client that the order will be two days late'),
                    card: {
                        card: 'letter',
                        title: s('The order is late'),
                        to: s('the client'),
                        versions: [
                            {
                                name: s('Warm'),
                                subject: s('Your order comes on Thursday'),
                                text: s(
                                    'Hello!\n\nYour order needs two more days: the glaze has to dry properly. It leaves on Thursday, and delivery is on us.\n\nSorry for the wait, and thank you for your patience!',
                                ),
                            },
                            {
                                name: s('Business'),
                                subject: s('New delivery date'),
                                text: s(
                                    'Hello,\n\nThe delivery of your order moves to Thursday for technical reasons. The cost of delivery will be returned.\n\nWe apologize for the inconvenience.',
                                ),
                            },
                        ],
                    },
                },
            ],
        },
        {
            name: s('Pictures, video and sound'),
            samples: [
                {
                    ask: s('Find the film Big Buck Bunny on YouTube'),
                    card: {
                        card: 'video',
                        id: 'aqz-KE-bpKQ',
                        title: 'Big Buck Bunny 60fps 4K - Official Blender Foundation Short Film',
                        author: 'Blender',
                        chapters: [
                            { at: 0, title: s('Morning in the forest') },
                            { at: 150, title: s('The butterfly') },
                            { at: 330, title: s('The revenge') },
                        ],
                    },
                },
                {
                    ask: s('Draw a sketch of a house in the mountains, then color it and compare the two'),
                    card: { card: 'before_after', title: s('From a sketch to a picture'), before, after },
                },
            ],
        },
    ];
}
