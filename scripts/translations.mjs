import { globSync, readFileSync } from 'node:fs';

const string = String.raw`(['"])((?:\\.|(?!\1).)*)\1`;
const inScripts = [
    new RegExp(String.raw`\bt\(\s*${string}`, 'gs'),
    /\btn\([^'"]*?(?:'(?:\\.|[^'])*'|"(?:\\.|[^"])*"),\s*(['"])((?:\\.|(?!\1).)*)\1/gs,
];
// A step has two phrases: while it goes on and when it is done.
const inApp = [
    ...inScripts,
    new RegExp(String.raw`\beither\(\s*${string}`, 'gs'),
    /\beither\(\s*"(?:\\.|[^"])*",\s*(")((?:\\.|[^"])*)"/gs,
];
const inServer = [/lang::get!\(\s*(")((?:\\.|[^"])*)"/gs];

const wanted = new Set();
function collect(files, patterns) {
    for (const file of globSync(files)) {
        const code = readFileSync(file, 'utf8');
        for (const pattern of patterns) {
            for (const [, , text] of code.matchAll(pattern)) {
                wanted.add(text.replace(/\\\n\s*/g, '').replace(/\\(['"])/g, '$1'));
            }
        }
    }
}
collect('resources/js/**/*.{ts,tsx}', inScripts);
// The app for Android speaks with the phrases of the website.
collect('android/app/src/main/**/*.kt', inApp);
collect('src/**/*.rs', inServer);
for (const { about } of JSON.parse(readFileSync('resources/connectors.json', 'utf8'))) {
    wanted.add(about);
}

for (const language of ['ru', 'uk', 'pl']) {
    const known = JSON.parse(readFileSync(`lang/${language}.json`, 'utf8'));
    const absent = [...wanted].filter((text) => !(text in known));
    const unused = Object.keys(known).filter((text) => !wanted.has(text));
    console.log(`${language}: ${absent.length} missing, ${unused.length} not found in the code`);
    if (process.argv.includes('--list')) {
        console.log([...absent, '--', ...unused].map((text) => JSON.stringify(text)).join('\n'));
    }
    process.exitCode ||= absent.length > 0 ? 1 : 0;
}
