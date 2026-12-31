import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';

const port = Number(process.env.PORT ?? 4010);
const pace = Number(process.env.PACE_MS ?? 6);
const searchPace = Number(process.env.SEARCH_PACE_MS ?? 6000);

const table = `| Item | Have | Take | Make |\n| --- | --- | --- | --- |\n${Array.from({ length: 12 }, (_, i) => `| Item ${i + 1} | ${i * 7} | ${i * 3} | **${i}** |`).join('\n')}`;
const code = `\`\`\`ts\n${Array.from({ length: 40 }, (_, i) => `export const value${i} = compute(${i}, 'text ${i}'); // step ${i}`).join('\n')}\n\`\`\``;
const paragraph =
    'Start with the numbers that **do not change**: the date, the size of the place and the price. Then count what is left, [check the rules](https://example.com/rules) and decide what to make first.';
const section = (n) =>
    `## Part ${n}\n\n${paragraph}\n\n1. First, look at the stock\n2. Then count \`${n * 12}\` pieces\n   - small ones\n   - large ones\n3. Finish on time\n\n${n % 3 === 0 ? code : n % 2 === 0 ? table : `> ${paragraph}`}\n\n`;

function answerTo(question) {
    if (/long/i.test(question)) {
        return Array.from({ length: 24 }, (_, i) => section(i + 1)).join('');
    }
    if (/everything/i.test(question)) {
        return [1, 2, 3].map(section).join('');
    }

    return `${paragraph}\n\n${table}\n\nThat is all for “${question.slice(0, 40)}”.`;
}

const page = `<!doctype html><meta charset="utf-8"><title>Fair</title><style>body{font:18px system-ui;margin:40px;color:#17171a}
button{font:inherit;padding:10px 18px;border-radius:12px;border:0;background:#17171a;color:#fff}</style>
<h1>Fair calculator</h1><p id="total">12 cups</p><button onclick="total.textContent='24 cups'">Double</button>`;
const sheet = JSON.stringify({
    sheets: [
        {
            name: 'Prices',
            rows: [
                ['Item', 'Price', 'Count', 'Total'],
                ['Mug', 12.5, 10, '=B2*C2'],
                ['Plate', 20, 4, '=B3*C3'],
                ['All', '', '', '=SUM(D2:D3)'],
            ],
        },
    ],
});
const made = {
    page: { kind: 'page', title: 'Fair calculator', content: page },
    table: { kind: 'sheet', title: 'Fair prices', content: sheet },
    video: { prompt: 'Cups turn on a wheel', seconds: 5 },
    recipe: {
        card: 'recipe',
        data: JSON.stringify({
            title: 'Tomato soup',
            portions: 2,
            minutes: 30,
            ingredients: [{ name: 'Tomatoes', amount: 400, unit: 'g' }, { name: 'Salt' }],
            steps: [{ text: 'Cook the tomatoes.', minutes: 20 }, { text: 'Blend and add salt.' }],
        }),
    },
};
const film = readFileSync(new URL('cups.webm', import.meta.url));
const forms = {
    html: { html: '<h1 style="letter-spacing: -0.02em">Fair calculator for two days</h1>' },
    prompt: {
        title: 'News about fairs',
        prompt: 'Collect the news about fairs and give the main points.',
        cadence: { every: 'week', time: '09:00', weekdays: [1], month_day: 1 },
        only_changes: true,
    },
    instructions: {
        title: 'Fair plan',
        about: 'A table of what to take',
        instructions: 'Start with the numbers. Then make a table.',
        fields: [{ label: 'City', kind: 'line', required: true, options: [] }],
    },
    parts: {
        parts: ['How much do small kilns cost?', 'What power do they need?', 'Which ones last?'],
        assumptions: ['The kiln stands in a flat'],
    },
    title: { title: 'What to take to the fair' },
    rows: {
        rows: [
            {
                about: 'What to do first',
                said: [
                    { words: 'Look at the numbers', quote: 'Start with the numbers that do not change' },
                    { words: 'Check the rules', quote: 'check the rules' },
                ],
                odd: 0,
            },
        ],
    },
};

const pages = ['prices', 'power', 'repairs'].map((name) => ({
    url_citation: {
        url: `https://kilns.example/${name}`,
        title: `Kilns: ${name}`,
        content: `A page about the ${name} of small kilns. `.repeat(40),
    },
}));
const report = `## In short\n\nTake a kiln for 230 V [1]. It costs about **900 euros** [2], and a [review](https://kilns.example/repairs) agrees. A [discount](https://ads.example/x) is not a source.\n\n${table}\n\n## What is not known\n\n${paragraph}`;

/** The next step of a search: two searches, then a note for every part, or nothing at all when nothing is to be found. */
function searchStep(messages, question) {
    const step = messages.filter((message) => message.role === 'assistant').length;
    const call = (name, data) => ({ name, arguments: JSON.stringify(data) });
    if (step === 0) {
        return ['prices', 'power'].map((word) => call('web_search', { query: `${word} ${question.slice(0, 60)}` }));
    }
    if (step > 3 || /nothing/i.test(question)) {
        return [];
    }

    return [
        call('keep_finding', {
            part: step,
            title: forms.parts.parts[step - 1],
            finding: `Fact ${step} [${Math.min(step, 3)}]`,
        }),
    ];
}

// One blue dot.
const blue = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYPgPAAEDAQAIicLsAAAAAElFTkSuQmCC';
const tone = Buffer.alloc(44 + 960_000);
tone.write('RIFF', 0);
tone.writeUInt32LE(tone.length - 8, 4);
tone.write('WAVEfmt ', 8);
tone.writeUInt32LE(16, 16);
tone.writeUInt16LE(1, 20);
tone.writeUInt16LE(1, 22);
tone.writeUInt32LE(8_000, 24);
tone.writeUInt32LE(16_000, 28);
tone.writeUInt16LE(2, 32);
tone.writeUInt16LE(16, 34);
tone.write('data', 36);
tone.writeUInt32LE(960_000, 40);

createServer(async (request, response) => {
    if (request.url.endsWith('/models')) {
        response.setHeader('content-type', 'application/json');
        response.end(
            JSON.stringify({
                data: [
                    {
                        id: 'fake-large',
                        name: 'Fake Large',
                        supported_parameters: ['tools', 'reasoning', 'response_format'],
                    },
                    { id: 'fake-small', name: 'Fake Small' },
                    { id: 'fake-image-1', name: 'Fake Brush' },
                    { id: 'sora-fake', name: 'Fake Film' },
                    { id: 'fake-embedding', name: 'Fake Sense' },
                    { id: 'fake-tts', name: 'Fake Voice' },
                    { id: 'fake-transcribe', name: 'Fake Ear' },
                    { id: 'fake-free', name: 'Fake Free' },
                ],
            }),
        );

        return;
    }

    let body = '';
    for await (const piece of request) {
        body += piece;
    }
    if (request.url.endsWith('/embeddings')) {
        const near = (text, words) => (words.test(text) ? 1 : 0);
        const data = JSON.parse(body).input.map((text) => ({
            embedding: [near(text, /fair|market/i), near(text, /cat|pet/i), 0.01],
        }));
        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify({ data, usage: { total_tokens: 100 } }));

        return;
    }
    if (request.url.includes('/videos')) {
        if (request.url.includes('/content')) {
            response.setHeader('content-type', 'video/webm');
            response.end(film);

            return;
        }
        const id = request.url.split('/videos/')[1];
        const age = Date.now() - Number(id ?? 0);
        response.setHeader('content-type', 'application/json');
        response.end(
            JSON.stringify(
                id
                    ? { id, status: age > 8000 ? 'completed' : 'in_progress', usage: { cost: 0.01 } }
                    : { id: String(Date.now()), status: 'pending' },
            ),
        );

        return;
    }
    if (request.url.endsWith('/images')) {
        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify({ data: [{ b64_json: blue }] }));

        return;
    }
    if (request.url.endsWith('/audio/speech')) {
        response.setHeader('content-type', 'audio/wav');
        response.end(tone);

        return;
    }
    if (request.url.endsWith('/audio/transcriptions')) {
        response.setHeader('content-type', 'application/json');
        response.end('{"text":"What do we take to the fair?"}');

        return;
    }
    const { messages, stream, response_format, tools, plugins } = JSON.parse(body);
    const last = messages.at(-1).content;
    const question = typeof last === 'string' ? last : last.map((part) => part.text ?? '').join('');
    if (plugins) {
        response.setHeader('content-type', 'application/json');
        response.end(
            JSON.stringify({
                choices: [{ message: { annotations: /nothing/i.test(question) ? [] : pages } }],
                usage: { cost: 0.007 },
            }),
        );

        return;
    }
    const rules = JSON.stringify(messages[0].content);
    const searches = rules.includes('You collect material for a research');
    const writes = rules.includes('the material for it is collected');
    // A question without an answer comes again together with the next one.
    if (/fail/i.test(question.split('\n').at(-1))) {
        response.writeHead(429, { 'content-type': 'application/json' });
        response.end('{"error":{"message":"slow down"}}');

        return;
    }

    if (!stream) {
        const wanted = JSON.stringify(response_format ?? tools ?? '');
        const [, form] = Object.entries(forms).find(([name]) => wanted.includes(`"${name}"`)) ?? [];
        response.setHeader('content-type', 'application/json');
        response.end(
            JSON.stringify({
                id: 'fake',
                model: 'fake-small',
                choices: [
                    {
                        index: 0,
                        finish_reason: 'stop',
                        message: { role: 'assistant', content: form ? JSON.stringify(form) : answerTo(question) },
                    },
                ],
                usage: { prompt_tokens: 200, completion_tokens: 60 },
            }),
        );

        return;
    }
    const wish = /make a (page|table|video|recipe)/i.exec(question)?.[1];

    const answer = searches ? 'Done.' : writes ? report : answerTo(question);
    const send = (data) =>
        response.write(
            `data: ${JSON.stringify({ id: 'fake', object: 'chat.completion.chunk', model: 'fake-large', ...data })}\n\n`,
        );
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    if (searches) {
        const calls = searchStep(
            messages,
            JSON.stringify(messages.findLast((message) => message.role === 'user').content),
        );
        await new Promise((resolve) => setTimeout(resolve, searchPace));
        if (calls.length > 0) {
            const tool_calls = calls.map((call, index) => ({
                index,
                id: `call_${messages.length}_${index}`,
                type: 'function',
                function: call,
            }));
            send({ choices: [{ index: 0, delta: { tool_calls } }] });
            send({ choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] });
            send({ choices: [], usage: { prompt_tokens: 4000, completion_tokens: 200 } });
            response.end('data: [DONE]\n\n');

            return;
        }
    }
    // The model learns from the question which page is open beside the chat.
    const open =
        /calmer/i.test(question) && /<open_artifact id="(\w+)"[^]*"html":"<h1[^]*Fair calculator/.exec(question)?.[1];
    const paper = /as a pdf/i.test(question) && /- artifact (\w+):/.exec(body)?.[1];
    const fact = /^remember: (.+)/i.exec(question)?.[1];
    if ((wish || open || paper || fact) && messages.at(-1).role !== 'tool') {
        const call = fact
            ? { name: 'remember', arguments: JSON.stringify({ text: fact }) }
            : open
              ? {
                    name: 'edit_artifact',
                    arguments: JSON.stringify({
                        artifact: open,
                        note: 'Calmer heading',
                        edits: [{ old: 'Fair calculator</h1>', new: 'Calm calculator</h1>' }],
                    }),
                }
              : paper
                ? { name: 'make_pdf', arguments: JSON.stringify({ artifact: paper }) }
                : {
                      name: { video: 'make_video', recipe: 'show_card' }[wish] ?? 'create_artifact',
                      arguments: JSON.stringify(made[wish]),
                  };
        send({
            choices: [
                { index: 0, delta: { tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: call }] } },
            ],
        });
        send({ choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] });
        send({ choices: [], usage: { prompt_tokens: 400, completion_tokens: 300 } });
        response.end('data: [DONE]\n\n');

        return;
    }
    for (const word of answer.match(/\s*\S+\s*/g) ?? []) {
        if (response.destroyed) {
            return;
        }
        send({ choices: [{ index: 0, delta: { content: word }, finish_reason: null }] });
        await new Promise((resolve) => setTimeout(resolve, pace));
    }
    send({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] });
    send({
        choices: [],
        usage: { prompt_tokens: Math.ceil(body.length / 4), completion_tokens: Math.ceil(answer.length / 4) },
    });
    response.end('data: [DONE]\n\n');
}).listen(port, '127.0.0.1');
