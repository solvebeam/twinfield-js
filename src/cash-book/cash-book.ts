import type { ResultReader } from '../command-query/result-reader.js';
import type { CodeNameSummary } from '../finder/code-name-summary.js';
import type { CompanyReference } from '../organisation.js';
import { checkCode } from '../values.js';

/**
 * A cash book as Twinfield returns it (CashBookService `GetCashBook`).
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/cash-book/
 */
export interface CashBook {
	/** The company (office) with its organisation. */
	readonly company: CompanyReference;
	/** The code of the cash book (a transaction type), e.g. `KAS`. */
	readonly code: string;
	readonly name: string;
	readonly shortName: string | null;
	/** The balance sheet account, e.g. `1000`. */
	readonly generalLedgerAccount: string | null;
}

/** A cash book in search results: code and name. */
export type CashBookSummary = CodeNameSummary;

/** A new cash book. */
export interface CashBookInput {
	/** E.g. `KAS`: 1-16 times A-Z, 0-9, `_`, `-` or `+`. */
	readonly code: string;
	readonly name: string;
	readonly shortName?: string | null | undefined;
	/** The balance sheet account of the cash, e.g. `1000`. */
	readonly generalLedgerAccount?: string | null | undefined;
}

/**
 * Changes to a cash book. Leave a field out to keep it; `null` removes it. Twinfield refuses to change the general
 * ledger account once the cash book is used.
 */
export interface CashBookChanges {
	readonly name?: string | undefined;
	readonly shortName?: string | null | undefined;
	readonly generalLedgerAccount?: string | null | undefined;
}

/**
 * Error codes of the CashBookService, in `CommandQueryFaultError.errorCode` (type `CashBookServiceFault`). From the
 * WSDL. `NotFound` and `AlreadyExists` are thrown as `CashBookNotFoundError` and `CashBookAlreadyExistsError`.
 */
export const CashBookServiceFaultCode = {
	NotFound: 'CashBookNotFound',
	AlreadyExists: 'CashBookAlreadyExists',
	InvalidGeneralLedgerAccount: 'CashBookInvalidGeneralLedgerAccount',
	GeneralLedgerAccountMayNotBeChanged: 'CashBookGeneralLedgerAccountMayNotBeChanged',
} as const;

export type CashBookServiceFaultCode = (typeof CashBookServiceFaultCode)[keyof typeof CashBookServiceFaultCode];

/** From a `GetCashBookResult`. The result has no code: it is the code of the request. */
export function cashBookFromResult(result: ResultReader, company: CompanyReference, code: string): CashBook {
	return {
		company,
		code,
		name: result.string('Name'),
		shortName: result.nullableString('ShortName'),
		generalLedgerAccount: result.nullableString('GeneralLedgerAccount'),
	};
}

/** Checks a new cash book. */
export function checkCashBookInput(input: CashBookInput): void {
	checkCode(input.code);

	if (input.name === '') {
		throw new TypeError('Cash book name must not be empty.');
	}
}
