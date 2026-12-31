import { expect, test } from 'vite-plus/test';
import { chosenDate } from './i18n';

test('a chosen day stays that day west of London', () => {
    process.env.TZ = 'America/New_York';

    expect(chosenDate('2026-01-05')).toBe('January 5, 2026');
    expect(chosenDate('2026-01-05T23:30')).toMatch(/^January 5, 2026.*11:30/);
});
