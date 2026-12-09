/**
 * An exact JSON number for a request body, from a numeric string: a percentage `21.5`, an amount or a quantity.
 * JavaScript numbers are doubles, so decimals go as strings and are written with exactly their digits.
 *
 * ```ts
 * await twinfield.rest('PUT', path, { body: { debit: jsonNumber('1000.10'), credit: jsonNumber('0') } });
 * // {"debit":1000.10,"credit":0}
 * ```
 */
export class JsonNumber {
	readonly value: string;

	/** @throws TypeError For anything but a plain decimal, such as `'1e3'`, `'1,5'` or `'.5'`. */
	constructor(value: string) {
		if (!/^-?(0|[1-9]\d*)(\.\d+)?$/.test(value)) {
			throw new TypeError(`"${value}" is not a number: use e.g. "21.5".`);
		}

		this.value = value;
	}
}

/** Shorthand for `new JsonNumber(value)`. */
export function jsonNumber(value: string): JsonNumber {
	return new JsonNumber(value);
}

/** A JSON request body: plain objects, arrays, strings, booleans, `null`, safe integers and {@link JsonNumber}s. */
export type JsonBody = { readonly [key: string]: JsonBodyValue } | readonly JsonBodyValue[];

export type JsonBodyValue =
	| string
	| number
	| boolean
	| null
	| undefined
	| JsonNumber
	| { readonly [key: string]: JsonBodyValue }
	| readonly JsonBodyValue[];

/**
 * Encodes a request body. {@link JsonNumber}s keep their digits; `undefined` properties are left out, as in
 * `JSON.stringify`.
 *
 * @throws TypeError For a number that is not a safe integer: send decimals as a `JsonNumber`.
 */
export function encodeJsonBody(body: JsonBody): string {
	const numbers: string[] = [];
	const marker = `@number-${crypto.randomUUID()}@`;
	const json = JSON.stringify(body, (key, value: unknown) => {
		if (value instanceof JsonNumber) {
			numbers.push(value.value);

			return `${marker}${numbers.length - 1}`;
		}

		if (typeof value === 'number' && !Number.isSafeInteger(value)) {
			throw new TypeError(
				`Request body value ${key === '' ? '(root)' : key} is ${value}: send decimals as jsonNumber('…').`,
			);
		}

		return value;
	});

	return json.replace(new RegExp(`"${marker}(\\d+)"`, 'g'), (_match, index: string) => numbers[Number(index)] ?? '');
}
