import { UnexpectedResponseError } from '../errors.js';
import type { CodeNameSummary } from '../finder/code-name-summary.js';
import type { CompanyReference, Organisation } from '../organisation.js';
import type { XmlReader } from '../process-xml/xml-reader.js';
import { element, elementWithAttributes, type XmlFragment } from '../soap/envelope.js';
import { checkCode } from '../values.js';

/** Status of an asset method. Twinfield hides an asset method instead of deleting it when it is in use. */
export type AssetMethodStatus = 'active' | 'deleted' | 'hidden';

/**
 * How assets with this method are depreciated: `linear` the same amount every period over a number of periods,
 * `linearPercentage` the same amount every period as a percentage of the purchase value per year,
 * `reducingBalance` a percentage of the remaining book value per year, `none` no depreciation.
 */
export type CalculationMethod = 'none' | 'linear' | 'linearPercentage' | 'reducingBalance';

/**
 * From when assets with this method are depreciated: `fromReconciliation` as of the revaluation date,
 * `fromPurchaseDate` in retrospect, back to the purchase date.
 */
export type DepreciationStart = 'fromReconciliation' | 'fromPurchaseDate';

/** Type of a free text field on fixed assets. */
export type FreeTextType = 'text' | 'amount';

/** Free text field 1 to 5. */
export type FreeTextId = 1 | 2 | 3 | 4 | 5;

/** A general ledger account or dimension group of an asset method, with the name Twinfield returns. */
export interface AssetMethodAccount {
	/** Account code, e.g. `0501`, or the dimension group code. */
	readonly code: string;
	readonly name: string;
	/** `null` when not set. */
	readonly shortName: string | null;
	/** Dimension type, e.g. `BAS` or `PNL`; `null` for a dimension group. */
	readonly dimensionType: string | null;
}

/** Balance sheet accounts of an asset method. Each is `null` when not set, which is valid in Twinfield. */
export interface AssetMethodBalanceAccounts {
	/** Dimension group of the purchase value accounts. */
	readonly purchaseValueGroup: AssetMethodAccount | null;
	readonly purchaseValue: AssetMethodAccount | null;
	/** Dimension group of the depreciation accounts. */
	readonly depreciationGroup: AssetMethodAccount | null;
	/** Cumulative depreciation. */
	readonly depreciation: AssetMethodAccount | null;
	readonly assetsToActivate: AssetMethodAccount | null;
	/** Revaluation of the purchase value. */
	readonly reconciliation: AssetMethodAccount | null;
	/** Disposal value to be invoiced. */
	readonly toBeInvoiced: AssetMethodAccount | null;
}

/** Profit and loss accounts of an asset method. Each is `null` when not set, which is valid in Twinfield. */
export interface AssetMethodProfitLossAccounts {
	/** Depreciation costs. */
	readonly depreciation: AssetMethodAccount | null;
	/** Disposal result. */
	readonly sales: AssetMethodAccount | null;
	/** Revaluation reserve. */
	readonly reconciliation: AssetMethodAccount | null;
}

/**
 * One of the five free text fields of the fixed assets with this method, e.g. field 1 labelled "Serial number".
 * The asset method sets the label and type; the value is on the asset.
 */
export interface FreeTextField {
	readonly id: FreeTextId;
	readonly type: FreeTextType;
	/** `null` when the field is not used. */
	readonly label: string | null;
}

/**
 * An asset method of the classic fixed assets module: how fixed assets are depreciated and on which accounts.
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/asset-methods/
 */
export interface AssetMethod {
	/** Company (office) with its organisation; `company.code` is the office code. */
	readonly company: CompanyReference;
	readonly code: string;
	readonly name: string;
	/** `null` when not set. */
	readonly shortName: string | null;
	readonly status: AssetMethodStatus;
	/** `true` when fixed assets use this method. Deleting it then hides it. */
	readonly inUse: boolean;
	/** `yyyy-mm-ddThh:mm:ss` in the local time of Twinfield. */
	readonly created: string;
	/** `yyyy-mm-ddThh:mm:ss` in the local time of Twinfield. */
	readonly modified: string;
	/** Number of times the settings were changed. */
	readonly touched: number;
	/** Code of the user who changed the method last. */
	readonly modifiedBy: string;
	readonly calculationMethod: CalculationMethod;
	/** Number of periods over which assets are depreciated; `0` for methods with a percentage. */
	readonly periods: number;
	/** Depreciation percentage per year, e.g. `'20'` or `'12.5'`; `null` when not set (e.g. linear). */
	readonly percentage: string | null;
	readonly depreciationStart: DepreciationStart;
	readonly balanceAccounts: AssetMethodBalanceAccounts;
	readonly profitLossAccounts: AssetMethodProfitLossAccounts;
	/** The five free text fields, 1 to 5 in order. */
	readonly freeTexts: readonly FreeTextField[];
}

/** An asset method in search results: code and name. Use `get()` for all settings. */
export type AssetMethodSummary = CodeNameSummary;

/** How assets are depreciated, with the number of periods or the percentage the method needs. */
export type AssetMethodCalculation =
	| { readonly method: 'none' }
	/** E.g. `{ method: 'linear', periods: 60 }`. */
	| { readonly method: 'linear'; readonly periods: number }
	/** A percentage above 0 and at most 100, e.g. `'20'` or `'12.5'`. */
	| { readonly method: 'linearPercentage' | 'reducingBalance'; readonly percentage: string };

/** Account codes for `balanceAccounts`; `null` removes an account. */
export type AssetMethodBalanceAccountsInput = {
	readonly [K in keyof AssetMethodBalanceAccounts]?: string | null | undefined;
};

/** Account codes for `profitLossAccounts`; `null` removes an account. */
export type AssetMethodProfitLossAccountsInput = {
	readonly [K in keyof AssetMethodProfitLossAccounts]?: string | null | undefined;
};

/** Label and type of a free text field; a `null` label clears the field. */
export interface FreeTextFieldInput {
	readonly id: FreeTextId;
	readonly label: string | null;
	/** Default `text`. */
	readonly type?: FreeTextType | undefined;
}

/**
 * An asset method to create or save. Accounts and free text fields you leave out are sent empty, so they are not
 * set. Without `calculation` and `depreciationStart`, Twinfield uses its defaults.
 */
export interface AssetMethodInput {
	/** E.g. `MACHINE`. */
	readonly code: string;
	readonly name: string;
	readonly shortName?: string | null | undefined;
	readonly calculation?: AssetMethodCalculation | undefined;
	readonly depreciationStart?: DepreciationStart | undefined;
	readonly balanceAccounts?: AssetMethodBalanceAccountsInput | undefined;
	readonly profitLossAccounts?: AssetMethodProfitLossAccountsInput | undefined;
	readonly freeTexts?: readonly FreeTextFieldInput[] | undefined;
}

/**
 * Changes to an asset method for `update()`. A value you leave out keeps its current value; accounts and free text
 * fields merge per account and field.
 */
export type AssetMethodChanges = { readonly [K in Exclude<keyof AssetMethodInput, 'code'>]?: AssetMethodInput[K] };

const WIRE_METHODS = ['none', 'linear', 'linearpercentage', 'reducebalance'] as const;

const CALCULATION_METHODS: Readonly<Record<(typeof WIRE_METHODS)[number], CalculationMethod>> = {
	none: 'none',
	linear: 'linear',
	linearpercentage: 'linearPercentage',
	reducebalance: 'reducingBalance',
};

const WIRE_CALCULATION_METHODS: Readonly<Record<CalculationMethod, string>> = {
	none: 'none',
	linear: 'linear',
	linearPercentage: 'linearpercentage',
	reducingBalance: 'reducebalance',
};

const DEPRECIATION_STARTS: Readonly<Record<DepreciationStart, string>> = {
	fromReconciliation: 'from_reconciliation',
	fromPurchaseDate: 'from_purchase_date',
};

/** Account elements in the order of the documentation. */
const BALANCE_ACCOUNTS = [
	['purchaseValueGroup', 'purchasevaluegroup'],
	['purchaseValue', 'purchasevalue'],
	['depreciationGroup', 'depreciationgroup'],
	['depreciation', 'depreciation'],
	['assetsToActivate', 'assetstoactivate'],
	['reconciliation', 'reconciliation'],
	['toBeInvoiced', 'tobeinvoiced'],
] as const satisfies readonly (readonly [keyof AssetMethodBalanceAccounts, string])[];

const PROFIT_LOSS_ACCOUNTS = [
	['depreciation', 'depreciation'],
	['sales', 'sales'],
	['reconciliation', 'reconciliation'],
] as const satisfies readonly (readonly [keyof AssetMethodProfitLossAccounts, string])[];

const FREE_TEXT_IDS: readonly FreeTextId[] = [1, 2, 3, 4, 5];

/**
 * From an `<assetmethod>` element of a read response.
 *
 * @internal
 */
export function assetMethodFromXml(method: XmlReader, organisation: Organisation): AssetMethod {
	const freeTexts = method.child('freetexts').list('freetext').map(freeTextFromXml);
	const ids = freeTexts.map((field) => field.id);

	// Twinfield always returns all five fields, also the unused ones.
	if (ids.join() !== FREE_TEXT_IDS.join()) {
		throw new UnexpectedResponseError(
			`${method.path}/freetexts has the fields ${ids.join(', ') || 'none'}, expected 1 to 5.`,
		);
	}

	const percentage = method.nullableString('percentage');

	if (percentage !== null && !/^\d+(\.\d+)?$/.test(percentage)) {
		throw method.child('percentage').invalid('a percentage');
	}

	const calculationMethod = CALCULATION_METHODS[method.enum('calcmethod', WIRE_METHODS)];
	const start = method.enum('depreciatereconciliation', Object.values(DEPRECIATION_STARTS));
	const status = method.enumAttribute('status', ['active', 'deleted', 'hide']);
	const balance = method.child('balanceaccounts');
	const profitLoss = method.child('profitlossaccounts');

	return {
		company: { organisation, code: method.string('office') },
		code: method.string('code'),
		name: method.string('name'),
		shortName: method.nullableString('shortname'),
		status: status === 'hide' ? 'hidden' : status,
		inUse: method.boolAttribute('inuse'),
		created: method.dateTime('created'),
		modified: method.dateTime('modified'),
		touched: notNegative(method, 'touched'),
		modifiedBy: method.string('user'),
		calculationMethod,
		periods: notNegative(method, 'nrofperiods'),
		percentage,
		depreciationStart: start === 'from_purchase_date' ? 'fromPurchaseDate' : 'fromReconciliation',
		balanceAccounts: {
			purchaseValueGroup: accountFromXml(balance.child('purchasevaluegroup'), true),
			purchaseValue: accountFromXml(balance.child('purchasevalue'), false),
			depreciationGroup: accountFromXml(balance.child('depreciationgroup'), true),
			depreciation: accountFromXml(balance.child('depreciation'), false),
			assetsToActivate: accountFromXml(balance.child('assetstoactivate'), false),
			reconciliation: accountFromXml(balance.child('reconciliation'), false),
			toBeInvoiced: accountFromXml(balance.child('tobeinvoiced'), false),
		},
		profitLossAccounts: {
			depreciation: accountFromXml(profitLoss.child('depreciation'), false),
			sales: accountFromXml(profitLoss.child('sales'), false),
			reconciliation: accountFromXml(profitLoss.child('reconciliation'), false),
		},
		freeTexts,
	};
}

function notNegative(reader: XmlReader, name: string): number {
	const value = reader.int(name);

	if (value < 0) {
		throw reader.child(name).invalid('0 or more');
	}

	return value;
}

/**
 * `<purchasevalue name="Purchase value" shortname="" dimensiontype="BAS">0501</purchasevalue>`, or a group without
 * dimension type. `null` for an empty element: the account is not set.
 */
function accountFromXml(account: XmlReader, group: boolean): AssetMethodAccount | null {
	if (account.text() === '') {
		return null;
	}

	const name = account.attribute('name');
	const dimensionType = group ? null : account.attribute('dimensiontype');

	if (name === '') {
		throw new UnexpectedResponseError(`${account.path}/@name is empty.`);
	}

	if (dimensionType === '') {
		throw new UnexpectedResponseError(`${account.path}/@dimensiontype is empty.`);
	}

	const shortName = account.attribute('shortname');

	return { code: account.text(), name, shortName: shortName === '' ? null : shortName, dimensionType };
}

/** `<freetext id="1" type="text">Serial number</freetext>`; an empty element when the field is not used. */
function freeTextFromXml(freeText: XmlReader): FreeTextField {
	const id = freeText.attribute('id');

	if (!/^[1-5]$/.test(id)) {
		throw new UnexpectedResponseError(`${freeText.path}/@id is "${id}", expected 1 to 5.`);
	}

	return {
		id: Number(id) as FreeTextId,
		type: freeText.enumAttribute('type', ['text', 'amount']),
		label: freeText.text() === '' ? null : freeText.text(),
	};
}

/**
 * The input with all current values of the asset method and the changes.
 *
 * @internal
 */
export function mergeAssetMethod(current: AssetMethod, changes: AssetMethodChanges): AssetMethodInput {
	const freeTexts = new Map<FreeTextId, FreeTextFieldInput>(current.freeTexts.map((field) => [field.id, field]));

	for (const field of changes.freeTexts ?? []) {
		freeTexts.set(field.id, field);
	}

	return {
		code: current.code,
		name: changes.name ?? current.name,
		shortName: changes.shortName === undefined ? current.shortName : changes.shortName,
		calculation: changes.calculation ?? currentCalculation(current),
		depreciationStart: changes.depreciationStart ?? current.depreciationStart,
		balanceAccounts: mergeAccounts(current.balanceAccounts, changes.balanceAccounts),
		profitLossAccounts: mergeAccounts(current.profitLossAccounts, changes.profitLossAccounts),
		freeTexts: [...freeTexts.values()],
	};
}

function currentCalculation(method: AssetMethod): AssetMethodCalculation {
	switch (method.calculationMethod) {
		case 'none':
			return { method: 'none' };
		case 'linear':
			return { method: 'linear', periods: method.periods };
		default:
			if (method.percentage === null) {
				throw new UnexpectedResponseError(
					`Asset method ${method.code} calculates ${method.calculationMethod} without percentage.`,
				);
			}

			return { method: method.calculationMethod, percentage: method.percentage };
	}
}

function mergeAccounts<K extends string>(
	current: Readonly<Record<K, AssetMethodAccount | null>>,
	changes: { readonly [P in K]?: string | null | undefined } | undefined,
): Record<K, string | null> {
	const merged = {} as Record<K, string | null>;

	for (const key of Object.keys(current) as K[]) {
		const change = changes?.[key];

		merged[key] = change === undefined ? (current[key]?.code ?? null) : change;
	}

	return merged;
}

/**
 * The `<assetmethod>` request to save an asset method in a company. Accounts and free texts are always sent, so
 * unset ones are cleared; the calculation and depreciation start only when set.
 *
 * @throws TypeError When a code is not a code, the name is empty, or the periods or percentage are invalid.
 * @internal
 */
export function assetMethodXml(method: AssetMethodInput, company: string): XmlFragment {
	checkCode(method.code);

	if (method.name === '') {
		throw new TypeError('Asset method name must not be empty.');
	}

	const balance = method.balanceAccounts ?? {};
	const profitLoss = method.profitLossAccounts ?? {};
	const freeTexts = new Map((method.freeTexts ?? []).map((field) => [field.id, field]));

	return element(
		'assetmethod',
		element('office', company),
		element('code', method.code),
		element('name', method.name),
		element('shortname', method.shortName ?? ''),
		...calculationXml(method.calculation),
		method.depreciationStart === undefined
			? undefined
			: element('depreciatereconciliation', DEPRECIATION_STARTS[method.depreciationStart]),
		element('balanceaccounts', ...BALANCE_ACCOUNTS.map(([key, name]) => element(name, accountCode(balance[key])))),
		element(
			'profitlossaccounts',
			...PROFIT_LOSS_ACCOUNTS.map(([key, name]) => element(name, accountCode(profitLoss[key]))),
		),
		element(
			'freetexts',
			...FREE_TEXT_IDS.map((id) => {
				// A field that is not set is sent as an unused text field.
				const field = freeTexts.get(id);

				return elementWithAttributes('freetext', { id: String(id), type: field?.type ?? 'text' }, field?.label ?? '');
			}),
		),
	);
}

function accountCode(code: string | null | undefined): string {
	return code === undefined || code === null || code === '' ? '' : checkCode(code);
}

function calculationXml(calculation: AssetMethodCalculation | undefined): XmlFragment[] {
	if (calculation === undefined) {
		return [];
	}

	const method = element('calcmethod', WIRE_CALCULATION_METHODS[calculation.method]);

	switch (calculation.method) {
		case 'none':
			return [method];
		case 'linear':
			if (!Number.isSafeInteger(calculation.periods) || calculation.periods < 1) {
				throw new TypeError(`Number of periods must be 1 or more, ${calculation.periods} given.`);
			}

			return [method, element('nrofperiods', String(calculation.periods))];
		default: {
			const { percentage } = calculation;

			if (!/^\d{1,3}(\.\d+)?$/.test(percentage) || Number(percentage) <= 0 || Number(percentage) > 100) {
				throw new TypeError(
					`Percentage must be a number above 0 and at most 100 with a dot as decimal separator, "${percentage}" given.`,
				);
			}

			return [method, element('percentage', percentage)];
		}
	}
}
