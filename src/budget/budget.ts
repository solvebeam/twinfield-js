import type { ResultReader } from '../command-query/result-reader.js';
import { UnexpectedResponseError } from '../errors.js';
import type { CodeNameSummary } from '../finder/code-name-summary.js';
import type { CompanyReference } from '../organisation.js';

/** A budget in search results: code and name. */
export type BudgetSummary = CodeNameSummary;

/**
 * Reporting regime, for companies that report under more than one regime (e.g. fiscal and commercial). Without
 * one, Twinfield uses the default of the company.
 */
export type Regime = 'Generic' | 'Fiscal' | 'Commercial' | 'Economic';

/** How `totals()` groups the amounts. */
export type BudgetTotalsGrouping = 'profitAndLoss' | 'costCenter' | 'project';

/** A range of codes, both included, or one code. */
export type CodeRange = string | { readonly from: string; readonly to: string };

/** Filters and grouping for `BudgetResource.totals()`. Without them: all periods, accounts and dimensions. */
export interface BudgetTotalsOptions {
	/**
	 * `profitAndLoss` (default): per general ledger account and period; `costCenter`: also per dimension 2;
	 * `project`: also per dimension 3.
	 */
	readonly by?: BudgetTotalsGrouping | undefined;
	/** One period, or a range, e.g. `{ from: 1, to: 6 }`. 0 is the opening balance, 55 the last. */
	readonly periods?: number | { readonly from: number; readonly to: number } | undefined;
	/** General ledger accounts (dimension 1), e.g. `{ from: '8000', to: '8999' }`. */
	readonly generalLedgerAccounts?: CodeRange | undefined;
	/** Dimension 2: cost centers on profit and loss, customers or suppliers on balance sheet accounts. */
	readonly dimension2?: CodeRange | undefined;
	/** Dimension 3: projects or fixed assets. */
	readonly dimension3?: CodeRange | undefined;
	/** Which transactions count for the actual amounts. Default `all`. */
	readonly transactions?: 'final' | 'provisional' | 'all' | undefined;
	readonly regime?: Regime | undefined;
}

/**
 * Budgeted and actual amounts of one general ledger account in one period (`GetBudgetTotalResult`), optionally per
 * dimension 2 (cost center) or 3 (project).
 */
export interface BudgetTotal {
	/** The company (office) with its organisation. */
	readonly company: CompanyReference;
	readonly year: number;
	/** The period number, including special periods such as 0 (opening balance). */
	readonly period: number;
	/** The general ledger account code (dimension 1). */
	readonly generalLedgerAccount: string;
	/**
	 * The group codes of the general ledger account, from the highest level down, e.g. `['3', 'RES80', 'OMZ800']`.
	 * Empty when the account is in no group.
	 */
	readonly groups: readonly string[];
	/** Only with `by: 'costCenter'` or `'project'`; `null` when the amounts are not on a dimension 2. */
	readonly dimension2: string | null;
	/** Only with `by: 'project'`; `null` when the amounts are not on a dimension 3. */
	readonly dimension3: string | null;
	readonly budget: BudgetAmounts;
	readonly actual: BudgetAmounts;
}

/**
 * Debit, credit and total, as exact decimal strings as Twinfield sends them, e.g. `474.3600`, `-70.0100` or `0`.
 * Budgets can have more than two decimals, so they are not rounded to amounts.
 */
export interface BudgetAmounts {
	readonly debit: string;
	/** Positive; corrections can make it negative. */
	readonly credit: string;
	/** Debit minus credit: positive for debit, negative for credit. */
	readonly total: string;
}

/**
 * Error codes of the BudgetService, in `CommandQueryFaultError.errorCode` (type `BudgetServiceFault`). Not in the
 * documentation or the WSDL: seen in live responses. `totals()` prevents all but `NotFound`, which is thrown as
 * `BudgetNotFoundError`.
 */
export const BudgetServiceFaultCode = {
	NotFound: 'BudgetNotFound',
	CodeMandatory: 'CodeMandatory',
	YearMandatory: 'YearMandatory',
	ChooseAtLeastOneTransactionStatus: 'ChooseAtLeastOneTransactionStatus',
} as const;

export type BudgetServiceFaultCode = (typeof BudgetServiceFaultCode)[keyof typeof BudgetServiceFaultCode];

/** From a `GetBudgetTotalResult` element. */
export function budgetTotalFromResult(result: ResultReader, company: CompanyReference): BudgetTotal {
	return {
		company,
		year: result.int('Year'),
		period: result.int('Period'),
		generalLedgerAccount: result.string('Dim1'),
		groups: groups(result),
		// An empty element when a line has no dimension 2 or 3.
		dimension2: result.nullableString('Dim2'),
		dimension3: result.nullableString('Dim3'),
		budget: {
			debit: result.decimal('BudgetDebit'),
			credit: result.decimal('BudgetCredit'),
			total: result.decimal('BudgetTotal'),
		},
		actual: {
			debit: result.decimal('ActualDebit'),
			credit: result.decimal('ActualCredit'),
			total: result.decimal('ActualTotal'),
		},
	};
}

/** Group1–Group3, which are empty for accounts without (that level of) groups. */
function groups(result: ResultReader): string[] {
	const found: string[] = [];

	for (const name of ['Group1', 'Group2', 'Group3']) {
		const group = result.nullableString(name);

		if (group === null) {
			continue;
		}

		if (found.length !== Number(name.slice(-1)) - 1) {
			throw new UnexpectedResponseError(`GetBudgetTotalResult ${name} has a value, but a higher group level is empty.`);
		}

		found.push(group);
	}

	return found;
}
