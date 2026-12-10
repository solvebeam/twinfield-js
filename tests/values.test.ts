import { describe, expect, it } from 'vitest';
import { toDateTime, toXmlDate } from '../src/dates.js';
import { element, elementWithAttributes } from '../src/index.js';
import { amountToCents, centsToAmount, checkCode, emptyToNull, isValidIban, toAmount } from '../src/values.js';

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
		expect(toAmount('-0')).toBe('0.00');
		expect(toAmount('-00.00')).toBe('0.00');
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

	it('adds amounts in cents', () => {
		expect(amountToCents('-7.5')).toBe(-750n);
		expect(centsToAmount(-5n)).toBe('-0.05');
		expect(centsToAmount(14350n)).toBe('143.50');
		expect(centsToAmount(0n)).toBe('0.00');
	});

	it('reads dates and times', () => {
		expect(toDateTime('2026-11-01', 'Date')).toBe('2026-11-01T00:00:00');
		expect(toDateTime('2026-11-01T23:59:59', 'Date')).toBe('2026-11-01T23:59:59');
		expect(() => toDateTime('2026-11-01T24:00:00', 'Date')).toThrow(TypeError);
		expect(toXmlDate('2026-11-09', 'Date')).toBe('20261109');
		expect(() => toXmlDate('2026-02-30', 'Date')).toThrow('Date must be a date yyyy-mm-dd, "2026-02-30" given.');
	});

	it('refuses characters that XML does not allow, with where they are', () => {
		expect(element('name', 'tab\tand\nnewline é 😀').xml).toBe('<name>tab\tand\nnewline é 😀</name>');
		expect(() => element('name', 'Bad\u0001name')).toThrow(
			'<name> has a character that XML does not allow: U+0001 at position 3 of "Bad\\u0001name".',
		);
		expect(() => element('name', 'lone \uD800')).toThrow('U+D800');
		expect(() => elementWithAttributes('line', { id: '\uFFFF' })).toThrow('Attribute id of <line>');
	});

	it('builds elements with attributes', () => {
		expect(elementWithAttributes('a', { b: 'x"y', c: undefined, d: null }).xml).toBe('<a b="x&quot;y"/>');
		expect(elementWithAttributes('a', {}, 'text').xml).toBe('<a>text</a>');
	});
});
