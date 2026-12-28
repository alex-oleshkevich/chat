/** How fast voices usually read. It is needed only until the first part is heard. */
const LETTERS_A_SECOND = 15;

/** An answer read aloud comes in parts, and the length of a part is known only after it has come. */
export interface Parts {
    /** Letters in every part. */
    letters: number[];
    /** Seconds in the parts that have come. */
    seconds: (number | undefined)[];
}

export function secondsOf({ letters, seconds }: Parts, part: number) {
    const known = letters.map((count, index) => ({ count, length: seconds[index] })).filter(({ length }) => length);
    const read = known.reduce((sum, { count }) => sum + count, 0);
    const pace = read > 0 ? known.reduce((sum, { length = 0 }) => sum + length, 0) / read : 1 / LETTERS_A_SECOND;

    return seconds[part] ?? (letters[part] ?? 0) * pace;
}

export function before(parts: Parts, part: number) {
    return Array.from({ length: part }, (_, index) => secondsOf(parts, index)).reduce((sum, length) => sum + length, 0);
}

/** The part a moment falls into, and the share of the part that is over by then. */
export function placeOf(parts: Parts, at: number) {
    let part = 0;
    let left = Math.max(0, at);
    while (part + 1 < parts.letters.length && left >= secondsOf(parts, part)) {
        left -= secondsOf(parts, part);
        part += 1;
    }

    return { part, share: Math.min(0.99, left / (secondsOf(parts, part) || 1)) };
}
