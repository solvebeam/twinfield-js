import { type DeleteResult, DimensionRequests } from '../dimension/dimension.js';
import { DimensionAlreadyExistsError, DimensionNotFoundError } from '../dimension/dimension-errors.js';
import type { CodeNameSearch } from '../finder/code-name-search.js';
import type { Twinfield } from '../twinfield.js';
import {
	type GeneralLedgerAccount,
	type GeneralLedgerAccountChanges,
	type GeneralLedgerAccountInput,
	type GeneralLedgerAccountSummary,
	type GeneralLedgerAccountType,
	generalLedgerAccountFromXml,
	generalLedgerAccountSummaryFromFinderRow,
	generalLedgerAccountXml,
	mergeGeneralLedgerAccount,
} from './general-ledger-account.js';

/**
 * The general ledger accounts of one type in the company: balance sheet accounts (`BAS`,
 * `twinfield.balanceSheetAccounts`) or profit and loss accounts (`PNL`, `twinfield.profitAndLossAccounts`), the
 * first dimension (`dim1`) of transaction lines.
 *
 * ```ts
 * const accounts = twinfield.company('1000').profitAndLossAccounts;
 *
 * for await (const summary of accounts.search('8*').inCode()) console.log(summary.code, summary.name);
 *
 * const account = await accounts.get('8000');
 * await accounts.create({
 * 	code: '8010',
 * 	name: 'Revenue services',
 * 	vatCode: 'VH',
 * 	subAnalysis: 'required',
 * 	childValidations: [dimensionTypeValidation('KPL')],
 * });
 * await accounts.update('8010', { name: 'Revenue products' });
 * await accounts.delete('8010');
 * ```
 *
 * Twinfield refusals are thrown as `ProcessXmlError`, with the messages per element.
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/general-ledger-accounts/
 */
export class GeneralLedgerAccountResource {
	readonly #requests: DimensionRequests;
	/** `BAS` or `PNL`. */
	readonly type: GeneralLedgerAccountType;

	constructor(twinfield: Twinfield, type: GeneralLedgerAccountType) {
		const label = type === 'BAS' ? 'Balance sheet account' : 'Profit and loss account';

		this.type = type;
		this.#requests = new DimensionRequests(twinfield, type, label, `${label}s`);
	}

	/**
	 * Accounts by code and name, e.g. `search('8*').inCode().get()`, or by dimension group:
	 * `search().group('REVENUE')`. With `includeHidden()` also hidden accounts. `*` matches anything, `?` one
	 * character.
	 */
	search(pattern = '*'): CodeNameSearch<GeneralLedgerAccountSummary> {
		return this.#requests.search(pattern, generalLedgerAccountSummaryFromFinderRow);
	}

	/** @throws DimensionNotFoundError When there is no account of this type with this code. */
	async get(code: string, signal?: AbortSignal): Promise<GeneralLedgerAccount> {
		const dimension = await this.#requests.read(code, signal);

		return generalLedgerAccountFromXml(dimension, await this.#requests.organisation(signal), this.type);
	}

	/** The account, or `undefined` when there is no account of this type with this code. */
	async find(code: string, signal?: AbortSignal): Promise<GeneralLedgerAccount | undefined> {
		try {
			return await this.get(code, signal);
		} catch (error) {
			if (error instanceof DimensionNotFoundError) {
				return undefined;
			}

			throw error;
		}
	}

	/**
	 * Creates an account. Only what you set is sent: anything else gets the default of the dimension type. Reads
	 * first, so an existing account is never overwritten.
	 *
	 * @throws DimensionAlreadyExistsError When the code is already in use.
	 */
	async create(account: GeneralLedgerAccountInput, signal?: AbortSignal): Promise<GeneralLedgerAccount> {
		generalLedgerAccountXml(this.type, account, this.#requests.companyCode());

		if ((await this.find(account.code, signal)) !== undefined) {
			throw new DimensionAlreadyExistsError(this.type, account.code);
		}

		return this.save(account, signal);
	}

	/**
	 * Changes an account. Reads first and sends every current value with the changes, so a value you leave out
	 * keeps its current value and `null` clears it. Child validations and groups are replaced as a whole when you
	 * pass them.
	 *
	 * @throws DimensionNotFoundError When there is no account of this type with this code.
	 */
	async update(
		code: string,
		changes: GeneralLedgerAccountChanges,
		signal?: AbortSignal,
	): Promise<GeneralLedgerAccount> {
		const current = await this.get(code, signal);

		return this.save(mergeGeneralLedgerAccount(current, changes), signal);
	}

	/**
	 * Creates the account, or changes it when the code exists (one request, no check). Only what you set is sent;
	 * on an existing account the rest stays as it is.
	 */
	async save(account: GeneralLedgerAccountInput, signal?: AbortSignal): Promise<GeneralLedgerAccount> {
		const request = generalLedgerAccountXml(this.type, account, this.#requests.companyCode());
		const dimension = await this.#requests.save(request, signal);

		return generalLedgerAccountFromXml(dimension, await this.#requests.organisation(signal), this.type);
	}

	/**
	 * Deletes the account. When it is in use (a transaction, VAT code or article), Twinfield hides it instead.
	 *
	 * @throws DimensionNotFoundError When there is no account of this type with this code.
	 */
	delete(code: string, signal?: AbortSignal): Promise<DeleteResult> {
		return this.#requests.delete(code, signal);
	}

	/**
	 * Makes a deleted or hidden account active again.
	 *
	 * @throws DimensionNotFoundError When there is no account of this type with this code.
	 */
	activate(code: string, signal?: AbortSignal): Promise<void> {
		return this.#requests.activate(code, signal);
	}
}
