import { toMoment } from '../dates.js';
import { toGuid } from '../guid.js';
import type { CompanyReference } from '../organisation.js';
import { type Period, type PeriodInput, periodOf, toPeriod } from '../period/period.js';
import type { JsonReader } from '../rest/json-reader.js';
import { RestSearch } from '../rest/rest-search.js';

/** A budget (budget scenario) of the REST API, with its GUID. `search()` finds the same budgets with the Finder. */
export interface Budget {
	readonly company: CompanyReference;
	/** The GUID of the budget. */
	readonly id: string;
	/** E.g. `001`. */
	readonly code: string;
	readonly name: string;
	readonly description: string | null;
	/** Whether the budget also has lines for the system periods (0 and 55 and up). */
	readonly useSystemPeriods: boolean;
	/** UTC, e.g. `2023-03-16T22:08:32.9085419Z`. */
	readonly createdAt: string;
	readonly lastModifiedAt: string;
}

/** A new budget. */
export interface BudgetInput {
	readonly code: string;
	readonly name: string;
	readonly description?: string | null | undefined;
	/** Also budget the system periods (0 and 55 and up). Default `false`. */
	readonly useSystemPeriods?: boolean | undefined;
}

/** Changes to a budget; the code cannot change. Leave a field out to keep it; `null` removes the description. */
export interface BudgetChanges {
	readonly name?: string | undefined;
	readonly description?: string | null | undefined;
	readonly useSystemPeriods?: boolean | undefined;
}

/** A budget with the balance of one year. */
export interface AnnualBudget {
	readonly budget: Budget;
	readonly year: number;
	/** The balance of all monetary lines of the year (debit minus credit), as an exact decimal string. */
	readonly balance: string;
}

/** A period a budget can have lines for. */
export interface BudgetPeriod {
	readonly period: Period;
	/** Whether it is a system period such as 0 (opening balance) or 55 and up (closing). */
	readonly isSystem: boolean;
}

/** What a budget line holds: money or one of the two quantities. */
export type UnitOfMeasure = 'monetary' | 'qty1' | 'qty2';

const UNITS_OF_MEASURE: readonly UnitOfMeasure[] = ['monetary', 'qty1', 'qty2'];

/** The account of budget lines: general ledger account and optionally cost center and project, all by GUID. */
export interface BudgetAccount {
	readonly unitOfMeasure: UnitOfMeasure;
	readonly generalLedgerAccountId: string;
	readonly costCenterId?: string | null | undefined;
	/** Needs a cost center as well: the REST API has the project after the cost center in the path. */
	readonly projectId?: string | null | undefined;
}

/** What identifies a budget line: a period and an account. */
export interface BudgetLineKey extends BudgetAccount {
	/** E.g. `'2027/03'` or `periodOf(2027, 3)`. */
	readonly period: PeriodInput;
}

/** A line of a budget: the budgeted debit and credit of an account in a period. */
export interface BudgetLine {
	/** The GUID of the budget. */
	readonly budgetId: string;
	readonly period: Period;
	readonly unitOfMeasure: UnitOfMeasure;
	readonly generalLedgerAccountId: string;
	readonly costCenterId: string | null;
	readonly projectId: string | null;
	/** An amount for `monetary`, else a quantity; exact decimal strings. */
	readonly debit: string;
	readonly credit: string;
	readonly createdAt: string;
	readonly lastModifiedAt: string;
}

/** Filter of `BudgetLineSearch.type()`: money, quantities or both. */
export type BudgetLineType = 'all' | 'monetary' | 'quantity';

/** The result of `budgets.import()`. */
export interface BudgetImportResult {
	readonly success: boolean;
	/** Why the import failed; `null` when it succeeded. */
	readonly error: string | null;
	readonly location: string | null;
	/** The details as Twinfield returns them. */
	readonly data: Readonly<Record<string, unknown>>;
}

/** The side of the budget lines an amount is spread over. */
export type SpreadFor = 'debit' | 'credit';

export function budgetFromJson(json: JsonReader, company: CompanyReference): Budget {
	return {
		company,
		id: json.uuid('id'),
		code: json.string('code'),
		name: json.string('name'),
		description: json.nullableString('description'),
		useSystemPeriods: json.bool('useSystemPeriods'),
		createdAt: json.timestamp('createdAt'),
		lastModifiedAt: json.timestamp('lastModifiedAt'),
	};
}

export function budgetLineFromJson(json: JsonReader): BudgetLine {
	return {
		budgetId: json.uuid('budget'),
		period: periodOf(json.int('year'), json.int('period')),
		unitOfMeasure: json.enum('unitOfMeasure', UNITS_OF_MEASURE),
		generalLedgerAccountId: json.uuid('generalLedgerAccount'),
		costCenterId: json.nullableUuid('costCenter'),
		projectId: json.nullableUuid('project'),
		debit: json.decimal('debit'),
		credit: json.decimal('credit'),
		createdAt: json.timestamp('createdAt'),
		lastModifiedAt: json.timestamp('lastModifiedAt'),
	};
}

export function budgetPeriodFromJson(json: JsonReader): BudgetPeriod {
	return { period: periodOf(json.int('year'), json.int('periodNumber')), isSystem: json.bool('isSystem') };
}

/** `{unitOfMeasure}/{generalLedgerId}[/{costCenterId}[/{projectId}]]`; an empty GUID would give "not found". */
export function accountPath(account: BudgetAccount): string {
	if (!UNITS_OF_MEASURE.includes(account.unitOfMeasure)) {
		throw new TypeError(`Unit of measure must be one of ${UNITS_OF_MEASURE.join(', ')}.`);
	}

	const costCenter = account.costCenterId ?? null;
	const project = account.projectId ?? null;

	if (project !== null && costCenter === null) {
		throw new TypeError('A budget line with a project needs a cost center as well.');
	}

	return [
		account.unitOfMeasure,
		toGuid(account.generalLedgerAccountId, 'General ledger account ID'),
		costCenter === null ? null : toGuid(costCenter, 'Cost center ID'),
		project === null ? null : toGuid(project, 'Project ID'),
	]
		.filter((segment) => segment !== null)
		.join('/');
}

/** `{year}/{period}/{account path}`. */
export function linePath(key: BudgetLineKey): string {
	const period = toPeriod(key.period);

	return `${period.year}/${period.number}/${accountPath(key)}`;
}

/** Searches the budgets of the REST API; created by `budgets.list()`. */
export class BudgetSearch extends RestSearch<Budget> {
	/** `*` matches anything, `?` one character. */
	pattern(pattern: string): this {
		return this.with('searchPattern', pattern);
	}

	/** A `Date`, or `yyyy-mm-ddThh:mm:ss` with `Z` or an offset. @throws TypeError For anything else. */
	modifiedSince(since: Date | string): this {
		return this.with('modifiedSince', toMoment(since, 'Modified since'));
	}

	/** Sort by a field, e.g. `code` or `name`. */
	orderBy(field: string, ascending = true): this {
		return this.sort(field, ascending);
	}
}

/** The budgets with their balance per year; created by `budgets.annual()`. */
export class AnnualBudgetSearch extends RestSearch<AnnualBudget> {
	pattern(pattern: string): this {
		return this.with('searchPattern', pattern);
	}

	modifiedSince(since: Date | string): this {
		return this.with('modifiedSince', toMoment(since, 'Modified since'));
	}

	orderBy(field: string, ascending = true): this {
		return this.sort(field, ascending);
	}
}

/** The lines of a budget in a year; created by `budgets.lines()`. */
export class BudgetLineSearch extends RestSearch<BudgetLine> {
	period(period: number): this {
		return this.with('period', period);
	}

	type(type: BudgetLineType): this {
		return this.with('type', type);
	}

	generalLedgerAccount(id: string): this {
		return this.with('generalLedgerId', toGuid(id, 'General ledger account ID'));
	}

	costCenter(id: string): this {
		return this.with('costCenterId', toGuid(id, 'Cost center ID'));
	}

	project(id: string): this {
		return this.with('projectId', toGuid(id, 'Project ID'));
	}

	modifiedSince(since: Date | string): this {
		return this.with('modifiedSince', toMoment(since, 'Modified since'));
	}

	orderBy(field: string, ascending = true): this {
		return this.sort(field, ascending);
	}
}
