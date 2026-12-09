import { TwinfieldError } from '../errors.js';

/** The company has no bank book with this code (CashBookService fault `CashBookNotFound`). */
export class CashBookNotFoundError extends TwinfieldError {
	override name = 'CashBookNotFoundError';

	readonly cashBookCode: string;
	/** The message of Twinfield. */
	readonly reason: string;

	constructor(cashBookCode: string, reason: string, options?: ErrorOptions) {
		super(`Cash book ${cashBookCode} not found: ${reason}`, options);
		this.cashBookCode = cashBookCode;
		this.reason = reason;
	}
}

/** The company already has a book with this code (CashBookService fault `CashBookAlreadyExists`). */
export class CashBookAlreadyExistsError extends TwinfieldError {
	override name = 'CashBookAlreadyExistsError';

	readonly cashBookCode: string;
	/** The message of Twinfield. */
	readonly reason: string;

	constructor(cashBookCode: string, reason: string, options?: ErrorOptions) {
		super(`Cash book ${cashBookCode} already exists: ${reason}`, options);
		this.cashBookCode = cashBookCode;
		this.reason = reason;
	}
}
