import { toGuid } from '../guid.js';
import { NotFoundError } from '../rest/rest-errors.js';
import type { Twinfield } from '../twinfield.js';
import { type LedgerAccount, LedgerAccountSearch, ledgerAccountFromJson } from './ledger-account.js';

const PATH = '/organisations/{organisationId}/companies/{companyId}/bookkeeping/accounts';

/**
 * Ledger accounts of the company on the REST API (Bookkeeping Ledger Accounts): general ledger accounts and the other
 * dimensions, with their GUIDs. Read-only.
 *
 * ```ts
 * const accounts = twinfield.company('1000').ledgerAccounts;
 *
 * for await (const account of accounts.search().types('profitAndLoss')) console.log(account.code, account.name);
 *
 * const account = await accounts.get('71106920-53fc-46d6-9e7f-f6d388454455');
 * ```
 *
 * Use it to turn the GUIDs of the REST API (e.g. the account of a VAT code or a budget line) into codes. Needs one of
 * the scopes `readBookkeeping`, `readBudgets`, `readCustomers`, `readFixedAssets`, `readSuppliers`, `readVat` or
 * `readVatGroup`. For everything else about general ledger accounts use `balanceSheetAccounts` and
 * `profitAndLossAccounts`.
 *
 * @see https://api.accounting.twinfield.com/Api/swagger/ui/index#!/Bookkeeping32Ledger32Accounts
 */
export class LedgerAccountResource {
	readonly #twinfield: Twinfield;

	constructor(twinfield: Twinfield) {
		this.#twinfield = twinfield;
	}

	/** Ledger accounts, with filters, e.g. `search('80*').types('profitAndLoss').orderByCode().get()`. */
	search(pattern = '*'): LedgerAccountSearch {
		const search = new LedgerAccountSearch(this.#twinfield, PATH, ledgerAccountFromJson);

		return pattern === '*' ? search : search.pattern(pattern);
	}

	/**
	 * @param id GUID of the account.
	 * @throws NotFoundError When the company has no account with this GUID.
	 */
	async get(id: string, signal?: AbortSignal): Promise<LedgerAccount> {
		const response = await this.#twinfield.rest('GET', `${PATH}/${toGuid(id, 'Ledger account ID')}`, { signal });

		return ledgerAccountFromJson(response.json(), await this.#twinfield.companyReference(signal));
	}

	/** The account, or `undefined` when the company has no account with this GUID. */
	async find(id: string, signal?: AbortSignal): Promise<LedgerAccount | undefined> {
		try {
			return await this.get(id, signal);
		} catch (error) {
			if (error instanceof NotFoundError) {
				return undefined;
			}

			throw error;
		}
	}
}
