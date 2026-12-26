import { createServer } from 'node:http';

const port = Number(process.env.PORT ?? 4010);
const pace = Number(process.env.PACE_MS ?? 6);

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

createServer(async (request, response) => {
    if (request.url.endsWith('/models')) {
        response.setHeader('content-type', 'application/json');
        response.end(
            JSON.stringify({
                data: [
                    { id: 'fake-large', name: 'Fake Large' },
                    { id: 'fake-small', name: 'Fake Small' },
                ],
            }),
        );

        return;
    }

    let body = '';
    for await (const piece of request) {
        body += piece;
    }
    const { messages } = JSON.parse(body);
    const last = messages.at(-1).content;
    const question = typeof last === 'string' ? last : last.map((part) => part.text ?? '').join('');
    if (/fail/i.test(question)) {
        response.writeHead(429, { 'content-type': 'application/json' });
        response.end('{"error":{"message":"slow down"}}');

        return;
    }

    const answer = answerTo(question);
    const send = (data) =>
        response.write(
            `data: ${JSON.stringify({ id: 'fake', object: 'chat.completion.chunk', model: 'fake-large', ...data })}\n\n`,
        );
    response.writeHead(200, { 'content-type': 'text/event-stream' });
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
