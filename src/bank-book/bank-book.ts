import { Nil } from '../command-query/command-query.js';
import type { ResultReader } from '../command-query/result-reader.js';
import type { CodeNameSummary } from '../finder/code-name-summary.js';
import type { CompanyReference } from '../organisation.js';
import { checkCode, isValidIban } from '../values.js';

/**
 * A bank book as Twinfield returns it (BankBookService `GetBankBook`).
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/bank-book/
 */
export interface BankBook {
	/** The company (office) with its organisation. */
	readonly company: CompanyReference;
	/** The code of the bank book (a transaction type), e.g. `ING`. */
	readonly code: string;
	readonly name: string;
	readonly shortName: string | null;
	/** The balance sheet account, e.g. `1100`. `null` when not set, as on the default bank book `BNK`. */
	readonly generalLedgerAccount: string | null;
	readonly bankAccount: BankAccount;
	readonly automaticBankProcessing: AutomaticBankProcessing;
}

/** A bank book in search results: code and name. */
export type BankBookSummary = CodeNameSummary;

/** The bank account of a bank book. Every field is optional in Twinfield, so each one is `null` when not set. */
export interface BankAccount {
	/** The account holder, e.g. `Example B.V.`. */
	readonly name: string | null;
	/** The account number, e.g. `3255112`. The default bank book of a new company has `.`. */
	readonly number: string | null;
	/** E.g. `NL45INGB0003255112`. */
	readonly iban: string | null;
	/** E.g. `INGBNL2A`. */
	readonly bic: string | null;
	/** National bank identifier code. */
	readonly nbic: string | null;
	/** ISO 3166-1 alpha-2, e.g. `NL`. */
	readonly country: string | null;
	readonly referenceNumber: string | null;
}

export type AutomaticBankProcessingSignUpState = 'Inactive' | 'Pending' | 'Active';

/** Automatic bank processing of a bank book. Read-only: the BankBookService has no command to change it. */
export interface AutomaticBankProcessing {
	readonly signUpState: AutomaticBankProcessingSignUpState;
	/** Bank statements are imported automatically. */
	readonly processStatements: boolean;
	/** Payments are sent to the bank automatically. */
	readonly processPayments: boolean;
	/** Direct debits are sent to the bank automatically. */
	readonly processDirectDebits: boolean;
}

/**
 * A bank account to create or change. Leave a field out (or `undefined`) to keep it; `null` or `''` removes it.
 * The IBAN is stored without spaces in capitals and must have a valid check digit.
 */
export interface BankAccountInput {
	readonly name?: string | null | undefined;
	readonly number?: string | null | undefined;
	readonly iban?: string | null | undefined;
	readonly bic?: string | null | undefined;
	readonly nbic?: string | null | undefined;
	readonly country?: string | null | undefined;
	readonly referenceNumber?: string | null | undefined;
}

/** A new bank book. */
export interface BankBookInput {
	/** E.g. `ING`: 1-16 times A-Z, 0-9, `_`, `-` or `+`. */
	readonly code: string;
	readonly name: string;
	readonly shortName?: string | null | undefined;
	/** The balance sheet account of the bank, e.g. `1100`. */
	readonly generalLedgerAccount?: string | null | undefined;
	readonly bankAccount?: BankAccountInput | undefined;
}

/**
 * Changes to a bank book. Leave a field out to keep it; `null` removes it. Twinfield refuses to change the general
 * ledger account or the account number once the bank book is used.
 */
export interface BankBookChanges {
	readonly name?: string | undefined;
	readonly shortName?: string | null | undefined;
	readonly generalLedgerAccount?: string | null | undefined;
	/** Merged with the current account: leave a field out to keep it. */
	readonly bankAccount?: BankAccountInput | undefined;
}

/**
 * Error codes of the BankBookService, in `CommandQueryFaultError.errorCode` (type `BankBookServiceFault`). From the
 * WSDL. `NotFound` and `AlreadyExists` are thrown as `BankBookNotFoundError` and `BankBookAlreadyExistsError`.
 */
export const BankBookServiceFaultCode = {
	NotFound: 'BankBookNotFound',
	AlreadyExists: 'BankBookAlreadyExists',
	InvalidAccountSettings: 'BankBookInvalidAccountSettings',
	InvalidGeneralLedgerAccount: 'BankBookInvalidGeneralLedgerAccount',
	AccountNumberMayNotBeChanged: 'BankBookAccountNumberMayNotBeChanged',
	GeneralLedgerAccountMayNotBeChanged: 'BankBookGeneralLedgerAccountMayNotBeChanged',
} as const;

export type BankBookServiceFaultCode = (typeof BankBookServiceFaultCode)[keyof typeof BankBookServiceFaultCode];

/** From a `GetBankBookResult`. The result has no code: it is the code of the request. */
export function bankBookFromResult(result: ResultReader, company: CompanyReference, code: string): BankBook {
	const account = result.child('BankAccount');
	const processing = result.child('AutomaticBankProcessing');

	return {
		company,
		code,
		name: result.string('Name'),
		// Empty elements when not set.
		shortName: result.nullableString('ShortName'),
		generalLedgerAccount: result.nullableString('GeneralLedgerAccount'),
		bankAccount: {
			name: account.nullableString('Name'),
			number: account.nullableString('Number'),
			iban: account.nullableString('Iban'),
			bic: account.nullableString('Bic'),
			nbic: account.nullableString('Nbic'),
			country: account.nullableString('Country'),
			referenceNumber: account.nullableString('ReferenceNumber'),
		},
		automaticBankProcessing: {
			signUpState: processing.enum('SignUpState', ['Inactive', 'Pending', 'Active'] as const),
			processStatements: processing.bool('ProcessStatements'),
			processPayments: processing.bool('ProcessPayments'),
			processDirectDebits: processing.bool('ProcessDirectDebits'),
		},
	};
}

const EMPTY_ACCOUNT: BankAccount = {
	name: null,
	number: null,
	iban: null,
	bic: null,
	nbic: null,
	country: null,
	referenceNumber: null,
};

/**
 * The account after the changes, normalized as Twinfield stores it.
 *
 * @throws TypeError For an invalid IBAN, BIC or country code.
 */
export function mergeBankAccount(current: BankAccount = EMPTY_ACCOUNT, changes: BankAccountInput = {}): BankAccount {
	const value = (field: keyof BankAccount, normalize: (value: string) => string = (text) => text): string | null => {
		const change = changes[field];

		if (change === undefined) {
			return current[field];
		}

		return change === null || change === '' ? null : normalize(change);
	};
	const account: BankAccount = {
		name: value('name'),
		number: value('number'),
		iban: value('iban', (iban) => iban.replaceAll(' ', '').toUpperCase()),
		bic: value('bic', (bic) => bic.toUpperCase()),
		nbic: value('nbic'),
		country: value('country', (country) => country.toUpperCase()),
		referenceNumber: value('referenceNumber'),
	};

	if (account.iban !== null && !isValidIban(account.iban)) {
		throw new TypeError(`"${account.iban}" is not a valid IBAN.`);
	}

	if (account.bic !== null && !/^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}(?:[A-Z0-9]{3})?$/.test(account.bic)) {
		throw new TypeError(`"${account.bic}" is not a BIC: 8 or 11 letters and digits.`);
	}

	if (account.country !== null && !/^[A-Z]{2}$/.test(account.country)) {
		throw new TypeError(`"${account.country}" is not a country code such as NL.`);
	}

	return account;
}

export function isEmptyBankAccount(account: BankAccount): boolean {
	return Object.values(account).every((value) => value === null);
}

export function sameBankAccount(a: BankAccount, b: BankAccount): boolean {
	return (Object.keys(EMPTY_ACCOUNT) as (keyof BankAccount)[]).every((field) => a[field] === b[field]);
}

/**
 * The `BankAccount` fields of a command, in WSDL order. All fields but Country are required (nillable) in the
 * WSDL, so empty ones are sent as nil instead of being left out.
 */
export function bankAccountFields(account: BankAccount): Record<string, string | typeof Nil | null> {
	return {
		Bic: account.bic ?? Nil,
		Country: account.country,
		Iban: account.iban ?? Nil,
		Name: account.name ?? Nil,
		Nbic: account.nbic ?? Nil,
		Number: account.number ?? Nil,
		ReferenceNumber: account.referenceNumber ?? Nil,
	};
}

/** Checks a new bank book. */
export function checkBankBookInput(input: BankBookInput): void {
	checkCode(input.code);

	if (input.name === '') {
		throw new TypeError('Bank book name must not be empty.');
	}
}
