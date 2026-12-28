export interface ServerSentEvent {
    event: string;
    data: string;
    id?: string;
}

/** Cuts a stream of server-sent events into events, however the network has cut it into pieces. */
export class EventReader {
    private rest = '';

    read(piece: string): ServerSentEvent[] {
        const blocks = (this.rest + piece).replaceAll('\r\n', '\n').split('\n\n');
        this.rest = blocks.pop() ?? '';

        return blocks.map(parse).filter((event) => event !== undefined);
    }
}

function parse(block: string): ServerSentEvent | undefined {
    const found: ServerSentEvent = { event: 'message', data: '' };
    const data: string[] = [];
    for (const line of block.split('\n')) {
        const colon = line.indexOf(':');
        // A line that begins with a colon only keeps the connection open.
        if (colon === 0) {
            continue;
        }
        const name = colon < 0 ? line : line.slice(0, colon);
        const value = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '');
        if (name === 'data') {
            data.push(value);
        } else if (name === 'event') {
            found.event = value;
        } else if (name === 'id') {
            found.id = value;
        }
    }
    if (data.length === 0 && found.event === 'message') {
        return undefined;
    }

    return { ...found, data: data.join('\n') };
}
