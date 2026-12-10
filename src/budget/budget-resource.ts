import { requireCompanyCode } from '../company-error.js';
import { orUndefined } from '../errors.js';
import { CodeNameSearch } from '../finder/code-name-search.js';
import { codeNameSummaryMapper } from '../finder/code-name-summary.js';
import { FinderType } from '../finder/finder-type.js';
import { toGuid } from '../guid.js';
import { jsonNumber } from '../rest/json-body.js';
import { idFromLocation } from '../rest/rest-client.js';
import { NotFoundError } from '../rest/rest-errors.js';
import { FILE_CONTENT_TYPES, type FileType, type RestFile, restFileFromResponse } from '../rest/rest-file.js';
import { CommandQueryFaultError } from '../soap/errors.js';
import type { Twinfield } from '../twinfield.js';
import { checkInteger } from '../values.js';
import {
	type BudgetServiceFaultCode,
	type BudgetSummary,
	type BudgetTotal,
	type BudgetTotalsGrouping,
	type BudgetTotalsOptions,
	budgetTotalFromResult,
	type CodeRange,
} from './budget.js';
import { BudgetNotFoundError } from './budget-not-found-error.js';
import {
	type AnnualBudget,
	AnnualBudgetSearch,
	accountPath,
	type Budget,
	type BudgetAccount,
	type BudgetChanges,
	type BudgetImportResult,
	type BudgetInput,
	type BudgetLine,
	type BudgetLineKey,
	BudgetLineSearch,
	type BudgetPeriod,
	BudgetSearch,
	budgetFromJson,
	budgetLineFromJson,
	budgetPeriodFromJson,
	linePath,
	type SpreadFor,
} from './budget-rest.js';

const PATH = '/organisations/{organisationId}/companies/{companyId}/budgeting';

/** The highest period number Twinfield uses: 55 is "preceding journal entries". */
const LAST_PERIOD = 55;

const QUERY_TYPES: Record<BudgetTotalsGrouping, string> = {
	profitAndLoss: 'GetBudgetByProfitAndLoss',
	costCenter: 'GetBudgetByCostCenter',
	project: 'GetBudgetByProject',
};

/**
 * The budgets of the company: search them with the Finder, and read budgeted versus actual amounts through the
 * BudgetService (a Command & Query web service).
 *
 * ```ts
 * const budgets = twinfield.company('1000').budgets;
 *
 * for await (const { code, name } of budgets.search()) console.log(code, name);
 *
 * const totals = await budgets.totals('001', 2025, { periods: { from: 1, to: 6 }, transactions: 'final' });
 * for (const total of totals) console.log(total.period, total.generalLedgerAccount, total.budget.total, total.actual.total);
 * ```
 *
 * On the REST API (scopes `readBudgets` and `readBudgetScenarios` to read, `writeBudgets` and
 * `writeBudgetScenarios` to change) the budgets have a GUID and lines, which can be copied, spread, imported and
 * exported:
 *
 * ```ts
 * const budget = await budgets.create({ code: '2027', name: 'Budget 2027' });
 * await budgets.createLine(budget.id, { period: '2027/01', unitOfMeasure: 'monetary', generalLedgerAccountId }, '1000.00');
 * ```
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/budget/
 * @see https://api.accounting.twinfield.com/Api/swagger/ui/index#!/Budgets
 */
export class BudgetResource {
	readonly #twinfield: Twinfield;

	constructor(twinfield: Twinfield) {
		this.#twinfield = twinfield;
	}

	/** Budgets by code and name (Finder type `BDS`), e.g. `search('2025*').limit(10).get()`. */
	search(pattern = '*'): CodeNameSearch<BudgetSummary> {
		const query = this.#twinfield.finder(FinderType.Budgets).pattern(pattern);

		return CodeNameSearch.forCompany(query, codeNameSummaryMapper('budget'));
	}

	/**
	 * The budgeted and actual amounts of a budget in a year, in the order of Twinfield. Twinfield only returns lines
	 * with a budget or actual amount.
	 *
	 * @throws BudgetNotFoundError When there is no budget with this code.
	 * @throws TypeError For an empty code, a year without 4 digits, or invalid filters.
	 */
	async totals(
		code: string,
		year: number,
		options: BudgetTotalsOptions = {},
		signal?: AbortSignal,
	): Promise<BudgetTotal[]> {
		if (code === '') {
			throw new TypeError('Budget code must not be empty.');
		}

		checkInteger(year, 'Year', 1000, 9999);

		const periods = periodRange(options.periods);
		const accounts = codeRange(options.generalLedgerAccounts);
		const dimension2 = codeRange(options.dimension2);
		const dimension3 = codeRange(options.dimension3);
		const transactions = options.transactions ?? 'all';

		requireCompanyCode(this.#twinfield, 'Budgets belong to a company');

		// Field order follows the WSDL; ranges that are not set are left out.
		const fields = {
			Code: code,
			Dim1From: accounts?.from,
			Dim1To: accounts?.to,
			Dim2From: dimension2?.from,
			Dim2To: dimension2?.to,
			Dim3From: dimension3?.from,
			Dim3To: dimension3?.to,
			IncludeFinal: transactions !== 'provisional',
			IncludeProvisional: transactions !== 'final',
			PeriodFrom: periods.from,
			PeriodTo: periods.to,
			Regime: options.regime,
			Year: year,
		};
		const type = QUERY_TYPES[options.by ?? 'profitAndLoss'];
		const result = await this.#twinfield
			.query('BudgetService', { type, fields }, 'GetBudgetTotalsResult', signal)
			.catch((error: unknown) => {
				if (
					error instanceof CommandQueryFaultError &&
					error.type === 'BudgetServiceFault' &&
					error.errorCode === ('BudgetNotFound' satisfies BudgetServiceFaultCode)
				) {
					throw new BudgetNotFoundError(code, error.errorMessage, { cause: error });
				}

				throw error;
			});
		const company = await this.#twinfield.companyReference(signal);

		return result.list('BudgetTotals', 'GetBudgetTotalResult').map((total) => budgetTotalFromResult(total, company));
	}

	/** The budgets on the REST API, with their GUIDs. */
	list(pattern = '*'): BudgetSearch {
		const search = new BudgetSearch(this.#twinfield, `${PATH}/budgets`, budgetFromJson);

		return pattern === '*' ? search : search.pattern(pattern);
	}

	/**
	 * @param id GUID of the budget.
	 * @throws NotFoundError When the company has no budget with this GUID.
	 */
	async get(id: string, signal?: AbortSignal): Promise<Budget> {
		const response = await this.#twinfield.rest('GET', budgetPath(id), { signal });

		return budgetFromJson(response.json(), await this.#twinfield.companyReference(signal));
	}

	/** The budget, or `undefined` when the company has no budget with this GUID. */
	async find(id: string, signal?: AbortSignal): Promise<Budget | undefined> {
		return orUndefined(this.get(id, signal), NotFoundError);
	}

	/** @deprecated Use {@link get}, which is the same. */
	getById(id: string, signal?: AbortSignal): Promise<Budget> {
		return this.get(id, signal);
	}

	/**
	 * Creates a budget, then reads it.
	 *
	 * @throws ValidationError When Twinfield refuses the budget, e.g. a code in use.
	 */
	async create(budget: BudgetInput, signal?: AbortSignal): Promise<Budget> {
		checkName(budget.code, 'code');
		checkName(budget.name, 'name');

		const response = await this.#twinfield.rest('POST', `${PATH}/budgets`, {
			body: {
				code: budget.code,
				name: budget.name,
				description: budget.description ?? '',
				useSystemPeriods: budget.useSystemPeriods ?? false,
			},
			signal,
		});

		return this.get(idFromLocation(response, 'budget'), signal);
	}

	/**
	 * Changes the name, description or system periods. The REST API replaces all three, so the budget is read first
	 * to keep what is left out.
	 */
	async update(id: string, changes: BudgetChanges, signal?: AbortSignal): Promise<Budget> {
		if (changes.name !== undefined) {
			checkName(changes.name, 'name');
		}

		const current = await this.get(id, signal);

		await this.#twinfield.rest('PUT', budgetPath(id), {
			body: {
				name: changes.name ?? current.name,
				description: (changes.description === undefined ? current.description : changes.description) ?? '',
				useSystemPeriods: changes.useSystemPeriods ?? current.useSystemPeriods,
			},
			signal,
		});

		return this.get(id, signal);
	}

	/** Deletes the budget with all its lines. */
	async delete(id: string, signal?: AbortSignal): Promise<void> {
		await this.#twinfield.rest('DELETE', budgetPath(id), { signal });
	}

	/** The budgets with their balance per year. */
	annual(pattern = '*'): AnnualBudgetSearch {
		const search = new AnnualBudgetSearch(
			this.#twinfield,
			`${PATH}/budgets/annual`,
			(item, company): AnnualBudget => ({
				budget: budgetFromJson(item, company),
				year: item.int('year'),
				balance: item.decimal('balance'),
			}),
		);

		return pattern === '*' ? search : search.pattern(pattern);
	}

	/**
	 * The periods of a year budgets can have lines for.
	 *
	 * @throws NotFoundError When the company has no periods in the year.
	 */
	async periods(
		year: number,
		options: { readonly includeSystemPeriods?: boolean | undefined } = {},
		signal?: AbortSignal,
	): Promise<BudgetPeriod[]> {
		const response = await this.#twinfield.rest('GET', `${PATH}/periods/${year}`, {
			query: { includeSystemPeriods: options.includeSystemPeriods === true ? true : undefined },
			signal,
		});

		return response.json().list('items').map(budgetPeriodFromJson);
	}

	/** The lines of a budget in a year, e.g. `lines(id, 2027).type('monetary').period(1).get()`. */
	lines(budgetId: string, year: number): BudgetLineSearch {
		return new BudgetLineSearch(this.#twinfield, `${budgetPath(budgetId)}/lines/${year}`, budgetLineFromJson);
	}

	/** The lines of one account (and cost center and project) in a year, all periods. */
	accountLines(budgetId: string, year: number, account: BudgetAccount): BudgetLineSearch {
		return new BudgetLineSearch(
			this.#twinfield,
			`${budgetPath(budgetId)}/lines/${year}/${accountPath(account)}`,
			budgetLineFromJson,
		);
	}

	/** @throws NotFoundError When the budget has no such line. */
	async line(budgetId: string, key: BudgetLineKey, signal?: AbortSignal): Promise<BudgetLine> {
		const response = await this.#twinfield.rest('GET', `${budgetPath(budgetId)}/lines/${linePath(key)}`, { signal });

		return budgetLineFromJson(response.json());
	}

	/**
	 * Adds a line. Debit and credit are decimal strings: an amount, or a quantity for `qty1` and `qty2`.
	 *
	 * @throws ValidationError When the line exists already.
	 */
	async createLine(
		budgetId: string,
		key: BudgetLineKey,
		debit: string,
		credit = '0',
		signal?: AbortSignal,
	): Promise<void> {
		await this.#writeLine('POST', budgetId, key, debit, credit, signal);
	}

	/** @throws NotFoundError When the budget has no such line. */
	async updateLine(
		budgetId: string,
		key: BudgetLineKey,
		debit: string,
		credit = '0',
		signal?: AbortSignal,
	): Promise<void> {
		await this.#writeLine('PUT', budgetId, key, debit, credit, signal);
	}

	async deleteLine(budgetId: string, key: BudgetLineKey, signal?: AbortSignal): Promise<void> {
		await this.#twinfield.rest('DELETE', `${budgetPath(budgetId)}/lines/${linePath(key)}`, { signal });
	}

	/** Deletes all lines of the budget in a year. */
	async deleteLines(budgetId: string, year: number, signal?: AbortSignal): Promise<void> {
		await this.#twinfield.rest('DELETE', `${budgetPath(budgetId)}/lines/${year}`, { signal });
	}

	/** Deletes the lines of one account (and cost center and project) in a year, all periods. */
	async deleteAccountLines(
		budgetId: string,
		year: number,
		account: BudgetAccount,
		signal?: AbortSignal,
	): Promise<void> {
		await this.#twinfield.rest('DELETE', `${budgetPath(budgetId)}/lines/${year}/${accountPath(account)}`, {
			signal,
		});
	}

	/** Copies all lines of a year to another year, multiplied, e.g. `copyLines(id, 2026, 2027, '1.03')` for 3% more. */
	async copyLines(
		budgetId: string,
		year: number,
		targetYear: number,
		multiplier = '1',
		signal?: AbortSignal,
	): Promise<void> {
		await this.#twinfield.rest('POST', `${budgetPath(budgetId)}/lines/${year}/copy`, {
			body: { targetYear, multiplier: jsonNumber(multiplier) },
			signal,
		});
	}

	/**
	 * Spreads an amount of a year over the periods of an account: evenly, or with the spreading template of this
	 * code.
	 */
	async spread(
		budgetId: string,
		year: number,
		account: BudgetAccount,
		amount: string,
		options: { readonly spreadFor?: SpreadFor | undefined; readonly spreadingTemplate?: string | undefined } = {},
		signal?: AbortSignal,
	): Promise<void> {
		await this.#twinfield.rest('POST', `${budgetPath(budgetId)}/spread/${year}/${accountPath(account)}`, {
			body: {
				amount: jsonNumber(amount),
				spreadFor: options.spreadFor ?? 'debit',
				spreadTemplate: options.spreadingTemplate ?? null,
			},
			signal,
		});
	}

	/** The import file with only the column headers. */
	async importTemplate(fileType: FileType = 'csv', signal?: AbortSignal): Promise<RestFile> {
		const response = await this.#twinfield.rest('GET', `${PATH}/budgets/import`, { query: { fileType }, signal });

		return restFileFromResponse(response, `Budgets.${fileType}`);
	}

	/**
	 * Imports budget lines from a CSV or XLSX file with the columns of `importTemplate()`: budget code, general
	 * ledger, cost center, project, year, period, debit, credit and the quantities.
	 *
	 * @throws ValidationError When Twinfield refuses the file; the body has the reason.
	 */
	async import(
		contents: string | Uint8Array,
		fileType: FileType = 'csv',
		signal?: AbortSignal,
	): Promise<BudgetImportResult> {
		const form = new FormData();

		form.append(
			'file',
			new Blob([contents as BlobPart], { type: FILE_CONTENT_TYPES[fileType] }),
			`Budgets.${fileType}`,
		);

		const json = (await this.#twinfield.rest('POST', `${PATH}/budgets/import`, { body: form, signal })).json();

		return {
			success: json.bool('success'),
			error: json.nullableString('error'),
			location: json.nullableString('location'),
			data: json.nullableObject('data')?.toJSON() ?? {},
		};
	}

	/** The lines of a budget in a year as CSV or XLSX, in the format of `import()`. */
	async export(budgetId: string, year: number, fileType: FileType = 'csv', signal?: AbortSignal): Promise<RestFile> {
		const response = await this.#twinfield.rest('GET', `${budgetPath(budgetId)}/export/${year}`, {
			query: { fileType },
			signal,
		});

		return restFileFromResponse(response, `Budget.${fileType}`);
	}

	async #writeLine(
		method: 'POST' | 'PUT',
		budgetId: string,
		key: BudgetLineKey,
		debit: string,
		credit: string,
		signal: AbortSignal | undefined,
	): Promise<void> {
		await this.#twinfield.rest(method, `${budgetPath(budgetId)}/lines/${linePath(key)}`, {
			body: { debit: jsonNumber(debit), credit: jsonNumber(credit) },
			signal,
		});
	}
}

function budgetPath(id: string): string {
	return `${PATH}/budgets/${toGuid(id, 'Budget ID')}`;
}

function checkName(value: string, field: string): void {
	if (value === '') {
		throw new TypeError(`Budget ${field} must not be empty.`);
	}
}

function periodRange(periods: BudgetTotalsOptions['periods']): { from: number; to: number } {
	const range =
		periods === undefined
			? { from: 0, to: LAST_PERIOD }
			: typeof periods === 'number'
				? { from: periods, to: periods }
				: periods;

	for (const period of [range.from, range.to]) {
		checkInteger(period, 'Period', 0, LAST_PERIOD);
	}

	if (range.from > range.to) {
		throw new TypeError(`First period ${range.from} is after last period ${range.to}.`);
	}

	return range;
}

function codeRange(range: CodeRange | undefined): { from: string; to: string } | undefined {
	if (range === undefined) {
		return undefined;
	}

	const { from, to } = typeof range === 'string' ? { from: range, to: range } : range;

	if (from === '' || to === '') {
		throw new TypeError('Code of a range must not be empty.');
	}

	return { from, to };
}
