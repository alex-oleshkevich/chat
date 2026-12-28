/** Puts two texts together so that nothing typed is lost. */
export function merge(base: string, mine: string, theirs: string) {
    if (mine === base || theirs.startsWith(mine) || theirs.endsWith(mine)) {
        return theirs;
    }
    if (theirs === base || mine.startsWith(theirs) || mine.endsWith(theirs)) {
        return mine;
    }
    if (base && theirs.includes(base)) {
        return theirs.replace(base, () => mine);
    }

    return `${theirs}\n\n${mine}`;
}
