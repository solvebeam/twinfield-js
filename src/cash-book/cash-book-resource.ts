import type { CommandQueryFields } from '../command-query/command-query.js';
import { Nil } from '../command-query/command-query.js';
import { CodeNameSearch } from '../finder/code-name-search.js';
import { codeNameSummaryMapper } from '../finder/code-name-summary.js';
import { FinderType } from '../finder/finder-type.js';
import { CommandQueryFaultError } from '../soap/errors.js';
import type { Twinfield } from '../twinfield.js';
import { emptyToNull } from '../values.js';
import {
	type CashBook,
	type CashBookChanges,
	type CashBookInput,
	CashBookServiceFaultCode,
	type CashBookSummary,
	cashBookFromResult,
	checkCashBookInput,
} from './cash-book.js';
import { CashBookAlreadyExistsError, CashBookNotFoundError } from './cash-book-errors.js';

const SERVICE = 'CashBookService';

/**
 * The cash books of the company, through the CashBookService (a Command & Query web service).
 *
 * ```ts
 * const cashBooks = twinfield.company('1000').cashBooks;
 *
 * const cashBook = await cashBooks.get('KAS');
 * await cashBooks.create({ code: 'KAS2', name: 'Kas winkel', generalLedgerAccount: '1010' });
 * await cashBooks.update('KAS', { shortName: null });
 * ```
 *
 * Twinfield has no command to delete a cash book. Bank books are not cash books: `get()` throws
 * `CashBookNotFoundError` for them, and `search()` leaves them out. Other errors are thrown as
 * `CommandQueryFaultError`, with an `errorCode` from {@link CashBookServiceFaultCode}.
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/cash-book/
 */
export class CashBookResource {
	readonly #twinfield: Twinfield;

	constructor(twinfield: Twinfield) {
		this.#twinfield = twinfield;
	}

	/** Cash books by code and name (Finder type `BNK` without bank books), e.g. `search('KAS*').get()`. */
	search(pattern = '*'): CodeNameSearch<CashBookSummary> {
		// banktype 1: cash books only; 0 gives only bank books, -1 both.
		const query = this.#twinfield.finder(FinderType.CashbooksAndBanks).option('banktype', '1').pattern(pattern);

		return CodeNameSearch.forCompany(query, codeNameSummaryMapper('cash book'));
	}

	/** @throws CashBookNotFoundError When there is no cash book with this code. */
	async get(code: string, signal?: AbortSignal): Promise<CashBook> {
		const result = await this.#twinfield
			.query(SERVICE, { type: 'GetCashBook', fields: { Code: code } }, 'GetCashBookResult', signal)
			.catch((error: unknown) => {
				throw mapFault(error, code);
			});

		return cashBookFromResult(result, await this.#twinfield.companyReference(signal), code);
	}

	/** The cash book, or `undefined` when there is no cash book with this code. */
	async find(code: string, signal?: AbortSignal): Promise<CashBook | undefined> {
		try {
			return await this.get(code, signal);
		} catch (error) {
			if (error instanceof CashBookNotFoundError) {
				return undefined;
			}

			throw error;
		}
	}

	/**
	 * Creates a cash book with one command, then reads it.
	 *
	 * @throws CashBookAlreadyExistsError When the code is already in use.
	 */
	async create(cashBook: CashBookInput, signal?: AbortSignal): Promise<CashBook> {
		checkCashBookInput(cashBook);

		// Field order follows the WSDL. Empty optional fields are left out.
		await this.#process(
			'CreateCashBook',
			cashBook.code,
			{
				Code: cashBook.code,
				GeneralLedgerAccount: emptyToNull(cashBook.generalLedgerAccount),
				Name: cashBook.name,
				ShortName: emptyToNull(cashBook.shortName),
			},
			signal,
		);

		return this.get(cashBook.code, signal);
	}

	/**
	 * Changes a cash book. Reads it first and sends a change command only for each value that differs, so an
	 * unchanged ledger account never triggers a "may not be changed" error. Nothing changed means no command. The
	 * commands are separate requests: when one fails, the earlier ones are already done.
	 *
	 * @throws CashBookNotFoundError When there is no cash book with this code.
	 */
	async update(code: string, changes: CashBookChanges, signal?: AbortSignal): Promise<CashBook> {
		if (changes.name === '') {
			throw new TypeError('Cash book name must not be empty.');
		}

		const current = await this.get(code, signal);
		let changed = false;

		if (changes.name !== undefined && changes.name !== current.name) {
			await this.rename(code, changes.name, signal);
			changed = true;
		}

		if (changes.shortName !== undefined && emptyToNull(changes.shortName) !== current.shortName) {
			await this.changeShortName(code, changes.shortName, signal);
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

	/** Changes the name (`ChangeCashBookName`). */
	async rename(code: string, name: string, signal?: AbortSignal): Promise<void> {
		if (name === '') {
			throw new TypeError('Cash book name must not be empty.');
		}

		await this.#process('ChangeCashBookName', code, { Code: code, Name: name }, signal);
	}

	/** Changes the short name (`ChangeCashBookShortName`); `null` removes it. */
	async changeShortName(code: string, shortName: string | null, signal?: AbortSignal): Promise<void> {
		await this.#process(
			'ChangeCashBookShortName',
			code,
			{ Code: code, ShortName: emptyToNull(shortName) ?? Nil },
			signal,
		);
	}

	/**
	 * Changes the general ledger account (`ChangeCashBookGeneralLedgerAccount`); `null` removes it. Twinfield refuses
	 * this once the cash book is used.
	 */
	async changeGeneralLedgerAccount(code: string, account: string | null, signal?: AbortSignal): Promise<void> {
		await this.#process(
			'ChangeCashBookGeneralLedgerAccount',
			code,
			{ Code: code, GeneralLedgerAccount: emptyToNull(account) ?? Nil },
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
	if (!(error instanceof CommandQueryFaultError) || error.type !== 'CashBookServiceFault') {
		return error;
	}

	switch (error.errorCode) {
		case CashBookServiceFaultCode.NotFound:
			return new CashBookNotFoundError(code, error.errorMessage, { cause: error });
		case CashBookServiceFaultCode.AlreadyExists:
			return new CashBookAlreadyExistsError(code, error.errorMessage, { cause: error });
		default:
			return error;
	}
}
