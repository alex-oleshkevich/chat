import type { ArtifactKind } from '@/types';

/** The arguments of a call that makes an artifact, as far as the model has written them. */
export interface Draft {
    id: number;
    call_id: string;
    text: string;
}

export interface DraftParts {
    kind?: ArtifactKind;
    title: string;
    content: string;
}

// A quote inside a string is always escaped, so these names are found only outside of the strings.
const KIND = /"kind"\s*:\s*"(\w+)"/;
const TITLE = /"title"\s*:\s*("(?:[^"\\]|\\.)*")/;
const CONTENT = /"content"\s*:\s*"([^"\\]*(?:\\(?:u[\da-f]{4}|[^u])[^"\\]*)*)/i;

export function partsOf({ text }: Draft): DraftParts {
    return {
        kind: KIND.exec(text)?.[1] as ArtifactKind | undefined,
        title: unquoted(TITLE.exec(text)?.[1] ?? '""'),
        content: unquoted(`"${CONTENT.exec(text)?.[1] ?? ''}"`),
    };
}

function unquoted(json: string) {
    try {
        return JSON.parse(json) as string;
    } catch {
        return '';
    }
}

type Cell = string | number | boolean | null;

/** The finished rows of a sheet that is still being written. */
export function rowsOf(content: string): Cell[][] {
    const end = content.lastIndexOf(']');
    for (const tail of [']}]}', '}]}', ']}', '']) {
        try {
            const book = JSON.parse(content.slice(0, end + 1) + tail) as { sheets?: { rows?: Cell[][] }[] };

            return book.sheets?.at(-1)?.rows ?? [];
        } catch {
            continue;
        }
    }

    return [];
}
