import type { Message, Model } from '@/types';

const TYPICAL_ANSWER = 700;

export function tokensIn(text: string) {
    return Math.ceil(text.length * 0.4);
}

export function estimate(model: Model, inputTokens: number) {
    const factor = model.long_after_tokens && inputTokens > model.long_after_tokens ? model.long_multiplier : 1;

    return ((inputTokens * model.input_pico + TYPICAL_ANSWER * model.output_pico) * factor) / 1000;
}

export function tokensBefore(path: Message[]) {
    let tokens = 400;

    for (const message of path) {
        if (message.input_tokens) {
            tokens = message.input_tokens + (message.output_tokens ?? 0);
        } else if (message.status !== 'streaming') {
            tokens += tokensIn(message.content);
        }
    }

    return tokens;
}
