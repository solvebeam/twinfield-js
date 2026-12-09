import type { CommandQueryFields } from '../command-query/command-query.js';
import { Nil } from '../command-query/command-query.js';
import { CodeNameSearch } from '../finder/code-name-search.js';
import { codeNameSummaryMapper } from '../finder/code-name-summary.js';
import { FinderType } from '../finder/finder-type.js';
import { CommandQueryFaultError } from '../soap/errors.js';
import type { Twinfield } from '../twinfield.js';
import { emptyToNull } from '../values.js';
import {
	type BankAccountInput,
	type BankBook,
	type BankBookChanges,
	type BankBookInput,
	BankBookServiceFaultCode,
	type BankBookSummary,
	bankAccountFields,
	bankBookFromResult,
	checkBankBookInput,
	isEmptyBankAccount,
	mergeBankAccount,
	sameBankAccount,
} from './bank-book.js';
import { BankBookAlreadyExistsError, BankBookNotFoundError } from './bank-book-errors.js';

const SERVICE = 'BankBookService';

/**
 * The bank books of the company, through the BankBookService (a Command & Query web service).
 *
 * ```ts
 * const bankBooks = twinfield.company('1000').bankBooks;
 *
 * for await (const summary of bankBooks.search()) console.log(summary.code, summary.name);
 *
 * const bankBook = await bankBooks.get('ING');
 * await bankBooks.create({ code: 'ABN', name: 'ABN AMRO', generalLedgerAccount: '1120' });
 * await bankBooks.update('ING', { name: 'ING zakelijk', bankAccount: { bic: 'INGBNL2A' } });
 * ```
 *
 * Twinfield has no command to delete a bank book. Cash books are not bank books: `get()` throws
 * `BankBookNotFoundError` for them, and `search()` leaves them out. Other errors are thrown as
 * `CommandQueryFaultError`, with an `errorCode` from {@link BankBookServiceFaultCode}.
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/bank-book/
 */
export class BankBookResource {
	readonly #twinfield: Twinfield;

	constructor(twinfield: Twinfield) {
		this.#twinfield = twinfield;
	}

	/** Bank books by code and name (Finder type `BNK` without cash books), e.g. `search('ING*').limit(10).get()`. */
	search(pattern = '*'): CodeNameSearch<BankBookSummary> {
		// banktype 0: bank books only; -1 adds cash books, 1 gives only cash books.
		const query = this.#twinfield.finder(FinderType.CashbooksAndBanks).option('banktype', '0').pattern(pattern);

		return CodeNameSearch.forCompany(query, codeNameSummaryMapper('bank book'));
	}

	/** @throws BankBookNotFoundError When there is no bank book with this code. */
	async get(code: string, signal?: AbortSignal): Promise<BankBook> {
		const result = await this.#twinfield
			.query(SERVICE, { type: 'GetBankBook', fields: { Code: code } }, 'GetBankBookResult', signal)
			.catch((error: unknown) => {
				throw mapFault(error, code);
			});

		return bankBookFromResult(result, await this.#twinfield.companyReference(signal), code);
	}

	/** The bank book, or `undefined` when there is no bank book with this code. */
	async find(code: string, signal?: AbortSignal): Promise<BankBook | undefined> {
		try {
			return await this.get(code, signal);
		} catch (error) {
			if (error instanceof BankBookNotFoundError) {
				return undefined;
			}

			throw error;
		}
	}

	/**
	 * Creates a bank book with one command, then reads it.
	 *
	 * @throws BankBookAlreadyExistsError When the code is already in use.
	 */
	async create(bankBook: BankBookInput, signal?: AbortSignal): Promise<BankBook> {
		checkBankBookInput(bankBook);
		const account = mergeBankAccount(undefined, bankBook.bankAccount);

		// Field order follows the WSDL. Empty optional fields are left out.
		await this.#process(
			'CreateBankBook',
			bankBook.code,
			{
				Code: bankBook.code,
				BankAccount: isEmptyBankAccount(account) ? null : bankAccountFields(account),
				GeneralLedgerAccount: emptyToNull(bankBook.generalLedgerAccount),
				Name: bankBook.name,
				ShortName: emptyToNull(bankBook.shortName),
			},
			signal,
		);

		return this.get(bankBook.code, signal);
	}

	/**
	 * Changes a bank book. Reads it first and sends a change command only for each value that differs, so an
	 * unchanged account number or ledger account never triggers a "may not be changed" error. Nothing changed means
	 * no command. The commands are separate requests: when one fails, the earlier ones are already done.
	 *
	 * @throws BankBookNotFoundError When there is no bank book with this code.
	 */
	async update(code: string, changes: BankBookChanges, signal?: AbortSignal): Promise<BankBook> {
		if (changes.name === '') {
			throw new TypeError('Bank book name must not be empty.');
		}

		const current = await this.get(code, signal);
		const account = mergeBankAccount(current.bankAccount, changes.bankAccount);
		let changed = false;

		if (changes.name !== undefined && changes.name !== current.name) {
			await this.rename(code, changes.name, signal);
			changed = true;
		}

		if (changes.shortName !== undefined && emptyToNull(changes.shortName) !== current.shortName) {
			await this.changeShortName(code, changes.shortName, signal);
			changed = true;
		}

		if (!sameBankAccount(account, current.bankAccount)) {
			await this.#changeBankAccount(code, account, signal);
			changed = true;
		}

		if (
			changes.generalLedgerAccount !== undefined &&
			emptyToNull(changes.generalLedgerAccount) !== current.generalLedgerAccount
		) {
			await this.changeGeneralLedgerAccount(code, changes.generalLedgerAccount, signal);
			changed = true;
		}

		return changed ? this.get(code, signal) : current;
	}

	/** Changes the name (`ChangeBankBookName`). */
	async rename(code: string, name: string, signal?: AbortSignal): Promise<void> {
		if (name === '') {
			throw new TypeError('Bank book name must not be empty.');
		}

		await this.#process('ChangeBankBookName', code, { Code: code, Name: name }, signal);
	}

	/** Changes the short name (`ChangeBankBookShortName`); `null` removes it. */
	async changeShortName(code: string, shortName: string | null, signal?: AbortSignal): Promise<void> {
		await this.#process(
			'ChangeBankBookShortName',
			code,
			{ Code: code, ShortName: emptyToNull(shortName) ?? Nil },
			signal,
		);
	}

	/**
	 * Replaces the bank account with all fields of the input (`ChangeBankBookBankAccount`): fields left out are
	 * removed. Use `update()` to change some fields. Twinfield refuses a new account number once the bank book is
	 * used.
	 */
	async changeBankAccount(code: string, bankAccount: BankAccountInput, signal?: AbortSignal): Promise<void> {
		await this.#changeBankAccount(code, mergeBankAccount(undefined, bankAccount), signal);
	}

	/**
	 * Changes the general ledger account (`ChangeBankBookGeneralLedgerAccount`); `null` removes it. Twinfield refuses
	 * this once the bank book is used.
	 */
	async changeGeneralLedgerAccount(code: string, account: string | null, signal?: AbortSignal): Promise<void> {
		await this.#process(
			'ChangeBankBookGeneralLedgerAccount',
			code,
			{ Code: code, GeneralLedgerAccount: emptyToNull(account) ?? Nil },
			signal,
		);
	}

	async #changeBankAccount(
		code: string,
		account: ReturnType<typeof mergeBankAccount>,
		signal: AbortSignal | undefined,
	): Promise<void> {
		await this.#process(
			'ChangeBankBookBankAccount',
			code,
			{ Code: code, BankAccount: bankAccountFields(account) },
			signal,
		);
	}

	async #process(
		type: string,
		code: string,
		fields: CommandQueryFields,
		signal: AbortSignal | undefined,
	): Promise<void> {
		await this.#twinfield.process(SERVICE, { type, fields }, signal).catch((error: unknown) => {
			throw mapFault(error, code);
		});
	}
}

/** Not found and already exists get their own error; other faults are thrown as they are. */
function mapFault(error: unknown, code: string): unknown {
	if (!(error instanceof CommandQueryFaultError) || error.type !== 'BankBookServiceFault') {
		return error;
	}

	switch (error.errorCode) {
		case BankBookServiceFaultCode.NotFound:
			return new BankBookNotFoundError(code, error.errorMessage, { cause: error });
		case BankBookServiceFaultCode.AlreadyExists:
			return new BankBookAlreadyExistsError(code, error.errorMessage, { cause: error });
		default:
			return error;
	}
}
