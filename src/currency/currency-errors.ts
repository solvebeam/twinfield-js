import { TwinfieldError } from '../errors.js';

/** The currency does not exist in the company. */
export class CurrencyNotFoundError extends TwinfieldError {
	override name = 'CurrencyNotFoundError';

	readonly currencyCode: string;

	constructor(currencyCode: string, options?: ErrorOptions) {
		super(`Currency ${currencyCode} not found.`, options);
		this.currencyCode = currencyCode;
	}
}

/** `create()` was called for a code that already exists. Use `update()` or `save()` to change it. */
export class CurrencyAlreadyExistsError extends TwinfieldError {
	override name = 'CurrencyAlreadyExistsError';

	readonly currencyCode: string;

	constructor(currencyCode: string, options?: ErrorOptions) {
		super(`Currency ${currencyCode} already exists.`, options);
		this.currencyCode = currencyCode;
	}
}
