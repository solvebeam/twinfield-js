import { describe, expect, it } from 'vitest';
import { checkCode, emptyToNull, isValidIban, toAmount } from '../src/values.js';

describe('values', () => {
	it('checks codes', () => {
		expect(checkCode('ING_2+B-')).toBe('ING_2+B-');
		expect(() => checkCode('')).toThrow(TypeError);
		expect(() => checkCode('A'.repeat(17))).toThrow(TypeError);
	});

	it('normalizes amounts', () => {
		expect(toAmount('2000')).toBe('2000.00');
		expect(toAmount('-007.5')).toBe('-7.50');
		expect(toAmount('0.05')).toBe('0.05');
		expect(() => toAmount('1,00')).toThrow(TypeError);
	});

	it('validates IBANs', () => {
		expect(isValidIban('NL45INGB0003255112')).toBe(true);
		expect(isValidIban('GB82WEST12345698765432')).toBe(true);
		expect(isValidIban('NL46INGB0003255112')).toBe(false);
		expect(isValidIban('nl45ingb0003255112')).toBe(false);
	});

	it('turns empty values into null', () => {
		expect(emptyToNull(undefined)).toBeNull();
		expect(emptyToNull('')).toBeNull();
		expect(emptyToNull(null)).toBeNull();
		expect(emptyToNull('x')).toBe('x');
	});
});
