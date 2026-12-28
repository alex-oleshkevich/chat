/** The chat and the message a link of a notice points to: /c/<uid>?at=<message>. */
export function chatOf(link: string) {
    const [, uid, message] = /^\/c\/([^/?#]+)(?:\?at=(\d+))?$/.exec(link) ?? [];

    return uid ? { uid, message: message === undefined ? undefined : Number(message) } : undefined;
}

/** The step that waits for a yes: step:<message>:<call>. */
export function stepOf(reference: string | null | undefined) {
    const [, message, call] = /^step:(\d+):(.+)$/s.exec(reference ?? '') ?? [];

    return call ? { message: Number(message), call } : undefined;
}
