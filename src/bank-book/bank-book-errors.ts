import { TwinfieldError } from '../errors.js';

/** The company has no bank book with this code (BankBookService fault `BankBookNotFound`). */
export class BankBookNotFoundError extends TwinfieldError {
	override name = 'BankBookNotFoundError';

	readonly bankBookCode: string;
	/** The message of Twinfield. */
	readonly reason: string;

	constructor(bankBookCode: string, reason: string, options?: ErrorOptions) {
		super(`Bank book ${bankBookCode} not found: ${reason}`, options);
		this.bankBookCode = bankBookCode;
		this.reason = reason;
	}
}

/** The company already has a book with this code (BankBookService fault `BankBookAlreadyExists`). */
export class BankBookAlreadyExistsError extends TwinfieldError {
	override name = 'BankBookAlreadyExistsError';

	readonly bankBookCode: string;
	/** The message of Twinfield. */
	readonly reason: string;

	constructor(bankBookCode: string, reason: string, options?: ErrorOptions) {
		super(`Bank book ${bankBookCode} already exists: ${reason}`, options);
		this.bankBookCode = bankBookCode;
		this.reason = reason;
	}
}
