import { CompanyError } from '../company-error.js';
import { CodeNameSearch } from '../finder/code-name-search.js';
import { codeNameSummaryMapper } from '../finder/code-name-summary.js';
import { FinderType } from '../finder/finder-type.js';
import { CommandQueryFaultError } from '../soap/errors.js';
import type { Twinfield } from '../twinfield.js';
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
 * Creating and changing budgets and their lines is only possible on the REST API, which this SDK does not cover yet.
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/budget/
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

		if (!Number.isInteger(year) || year < 1000 || year > 9999) {
			throw new TypeError(`Year must have 4 digits, ${year} given.`);
		}

		const periods = periodRange(options.periods);
		const accounts = codeRange(options.generalLedgerAccounts);
		const dimension2 = codeRange(options.dimension2);
		const dimension3 = codeRange(options.dimension3);
		const transactions = options.transactions ?? 'all';

		if (this.#twinfield.companyCode === undefined) {
			throw new CompanyError("Budgets belong to a company: use company('1000') first.");
		}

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
}

function periodRange(periods: BudgetTotalsOptions['periods']): { from: number; to: number } {
	const range =
		periods === undefined
			? { from: 0, to: LAST_PERIOD }
			: typeof periods === 'number'
				? { from: periods, to: periods }
				: periods;

	for (const period of [range.from, range.to]) {
		if (!Number.isInteger(period) || period < 0 || period > LAST_PERIOD) {
			throw new TypeError(`Period must be from 0 to ${LAST_PERIOD}, ${period} given.`);
		}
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
