import { describe, expect, it } from 'vitest';
import { localDateString } from './date';

describe('localDateString', () => {
	it('ローカル日付を YYYY-MM-DD で返す', () => {
		expect(localDateString(new Date(2027, 0, 1, 0, 30))).toBe('2027-01-01');
		expect(localDateString(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-31');
	});

	it('1桁の月日をゼロ埋めする', () => {
		expect(localDateString(new Date(2026, 2, 5))).toBe('2026-03-05');
	});
});
