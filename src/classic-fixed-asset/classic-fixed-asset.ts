import { toXmlDate } from '../dates.js';
import { type DimensionBase, dimensionBaseFromXml } from '../dimension/dimension.js';
import { TwinfieldError, UnexpectedResponseError } from '../errors.js';
import type { CodeNameSummary } from '../finder/code-name-summary.js';
import type { DimensionReference } from '../office/office.js';
import type { Organisation } from '../organisation.js';
import { formatPeriod, type Period, type PeriodInput, parsePeriod, toPeriod } from '../period/period.js';
import type { XmlReader } from '../process-xml/xml-reader.js';
import { element, type XmlFragment } from '../soap/envelope.js';
import { checkCode, checkMaxLength, checkVatCode, toAmount } from '../values.js';
import type { FreeTextId } from './asset-method.js';

/**
 * Where a fixed asset is in its life. Twinfield sets it: it is always locked.
 *
 * - `toBeActivated`: created, but not depreciated yet: no purchase transaction is linked
 * - `active`: depreciated every period
 * - `inactive`: not depreciated anymore
 * - `sold`: sold or disposed of; see the sell date
 */
export type ClassicFixedAssetStatus = 'toBeActivated' | 'active' | 'inactive' | 'sold';

/** A setting of a fixed asset that Twinfield can lock, e.g. `depreciateFrom` once the asset is active. */
export type ClassicFixedAssetField =
	| 'status'
	| 'residualValue'
	| 'stopValue'
	| 'method'
	| 'depreciateFrom'
	| 'purchaseDate'
	| 'sellDate'
	| 'freeText1'
	| 'freeText2'
	| 'freeText3'
	| 'freeText4'
	| 'freeText5'
	| 'transactionLines'
	| 'periods'
	| 'percentage'
	| 'lastDepreciation';

/** The element of each field in `<fixedassets>`. */
const FIELD_ELEMENTS: Readonly<Record<ClassicFixedAssetField, string>> = {
	status: 'status',
	residualValue: 'residualvalue',
	stopValue: 'stopvalue',
	method: 'method',
	depreciateFrom: 'beginperiod',
	purchaseDate: 'purchasedate',
	sellDate: 'selldate',
	freeText1: 'freetext1',
	freeText2: 'freetext2',
	freeText3: 'freetext3',
	freeText4: 'freetext4',
	freeText5: 'freetext5',
	transactionLines: 'translines',
	periods: 'nrofperiods',
	percentage: 'percentage',
	lastDepreciation: 'lastdepreciation',
};

/** The asset method of a fixed asset, with the name Twinfield adds. */
export interface AssetMethodReference {
	/** E.g. `5YLIN`. */
	readonly code: string;
	readonly name: string;
	/** `null` when not set. */
	readonly shortName: string | null;
}

/**
 * A transaction line of a fixed asset: the purchase, and later for example a sale, on the investment account with
 * the asset as dimension 3. Twinfield links these lines itself when you book a transaction with the asset code as
 * dimension 3; they cannot be sent with the asset.
 */
export interface ClassicFixedAssetTransactionLine {
	/** Transaction type (journal) code, e.g. `MEMO` or `INK`. */
	readonly transactionType: string;
	/** E.g. `Memorial`; `null` when Twinfield gives none. */
	readonly transactionTypeName: string | null;
	/** E.g. `202600012`. */
	readonly number: number;
	/** Line number in the transaction. */
	readonly line: number;
	/** Negative for credit. */
	readonly amount: string;
	readonly period: Period;
	/** Dimension 1 to 6 by position, e.g. `dimensions[1]` the investment account; positions without one are left out. */
	readonly dimensions: Readonly<Partial<Record<1 | 2 | 3 | 4 | 5 | 6, DimensionReference>>>;
	/** As Twinfield returns it in `@inuse`. */
	readonly inUse: boolean;
	/** As Twinfield returns it in `@checked`. */
	readonly checked: boolean;
	/** `true` when the line cannot be changed. */
	readonly locked: boolean;
}

/**
 * A fixed asset of the classic module (dimension type `AST`) as Twinfield returns it. `status` is the status of the
 * dimension; `assetStatus` where the asset is in its life.
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/fixed-assets/
 */
export interface ClassicFixedAsset extends DimensionBase {
	/** Cost center (dimension 2) of the asset, e.g. `00000`. */
	readonly costCenter: DimensionReference;
	/** Default VAT code; `null` when not set. */
	readonly vatCode: string | null;
	/** Dimension group codes. */
	readonly groups: readonly string[];
	readonly assetStatus: ClassicFixedAssetStatus;
	/** `null` when no asset method is set. */
	readonly method: AssetMethodReference | null;
	/** Number of periods over which the asset is depreciated; `null` when empty. */
	readonly periods: number | null;
	/** `true` when the number of periods comes from the asset method. */
	readonly periodsInherited: boolean;
	/** Depreciation percentage per year, e.g. `'12.5'`; `null` when not set (e.g. linear). */
	readonly percentage: string | null;
	/** Value at the end of the depreciation. */
	readonly residualValue: string;
	/** Book value at which depreciation stops. */
	readonly stopValue: string;
	/** First period of depreciation (`beginperiod`); `null` when not set yet. */
	readonly depreciateFrom: Period | null;
	/** Period of the last depreciation; `null` when the asset was not depreciated yet. */
	readonly lastDepreciation: Period | null;
	/** `yyyy-mm-dd`; `null` when not set. */
	readonly purchaseDate: string | null;
	/** `yyyy-mm-dd`; `null` when the asset is not sold. */
	readonly sellDate: string | null;
	/** Free text fields 1 to 5; `null` when empty. The asset method has the label of each field. */
	readonly freeTexts: readonly [string | null, string | null, string | null, string | null, string | null];
	/** The purchase and later transactions on the asset; empty until one is booked. */
	readonly transactionLines: readonly ClassicFixedAssetTransactionLine[];
	/** Settings Twinfield does not allow to change now, e.g. `depreciateFrom` of an active asset. */
	readonly lockedFields: readonly ClassicFixedAssetField[];
}

/** A fixed asset in search results: code and name. Use `get()` for all fields. */
export type ClassicFixedAssetSummary = CodeNameSummary;

/**
 * A fixed asset to create or save. Only what you set is sent: anything else gets the default (of the asset method)
 * when creating, and stays as it is when saving an existing asset. `null` sends a value empty.
 *
 * The status, sell date and transaction lines cannot be set: Twinfield always locks the status and sell date, and
 * links transaction lines when you book a transaction with the asset as dimension 3.
 */
export interface ClassicFixedAssetInput {
	/** In the format of the AST dimension type, e.g. `60010`. Left out: Twinfield gives the next free code. */
	readonly code?: string | undefined;
	/** At most 80 characters. */
	readonly name: string;
	/** Cost center (dimension 2), e.g. `00000`. */
	readonly costCenter?: string | undefined;
	/** Default VAT code, e.g. `IH`; `null` for none. */
	readonly vatCode?: string | null | undefined;
	/** Asset method code, e.g. `5YLIN`: how and on which accounts the asset is depreciated. */
	readonly method?: string | undefined;
	/** E.g. `'2500.00'`; not negative. */
	readonly residualValue?: string | undefined;
	/** E.g. `'0.00'`; not negative. */
	readonly stopValue?: string | undefined;
	/** First period of depreciation, e.g. `'2026/04'`. */
	readonly depreciateFrom?: PeriodInput | null | undefined;
	/** `yyyy-mm-dd`. */
	readonly purchaseDate?: string | null | undefined;
	/** Free text fields by id, e.g. `{ 1: 'VIN WDB9066331S123456' }`; `null` or `''` clears one. */
	readonly freeTexts?: Readonly<Partial<Record<FreeTextId, string | null>>> | undefined;
	/** Number of periods over which the asset is depreciated, e.g. `60`. */
	readonly periods?: number | null | undefined;
	/** Depreciation percentage per year, from 0 to 100, e.g. `'12.5'`. */
	readonly percentage?: string | null | undefined;
	/** Period of the last depreciation, e.g. for an asset depreciated before it was added to Twinfield. */
	readonly lastDepreciation?: PeriodInput | null | undefined;
	/** Dimension group codes: replaces all groups; `[]` removes them. Left out: the groups are not sent. */
	readonly groups?: readonly string[] | undefined;
}

/** Changes to a fixed asset for `update()`: only these are sent, so anything else stays as it is. */
export type ClassicFixedAssetChanges = {
	readonly [K in Exclude<keyof ClassicFixedAssetInput, 'code'>]?: ClassicFixedAssetInput[K];
};

/** `update()` would change a setting that Twinfield has locked, e.g. the begin period of an active asset. */
export class ClassicFixedAssetLockedError extends TwinfieldError {
	override name = 'ClassicFixedAssetLockedError';

	readonly fixedAssetCode: string;
	readonly field: ClassicFixedAssetField;

	constructor(fixedAssetCode: string, field: ClassicFixedAssetField, options?: ErrorOptions) {
		super(
			`The ${field} of fixed asset ${fixedAssetCode} is locked: Twinfield does not allow changing it, e.g. because the asset is active.`,
			options,
		);
		this.fixedAssetCode = fixedAssetCode;
		this.field = field;
	}
}

const WIRE_STATUSES = ['tobeactivated', 'active', 'inactive', 'sold'] as const;

/** Twinfield writes the status in lower case. */
const ASSET_STATUSES: Readonly<Record<(typeof WIRE_STATUSES)[number], ClassicFixedAssetStatus>> = {
	tobeactivated: 'toBeActivated',
	active: 'active',
	inactive: 'inactive',
	sold: 'sold',
};

const FREE_TEXT_IDS: readonly FreeTextId[] = [1, 2, 3, 4, 5];

/**
 * From a `<dimension>` element of a read or save response.
 *
 * @internal
 */
export function classicFixedAssetFromXml(dimension: XmlReader, organisation: Organisation): ClassicFixedAsset {
	const base = dimensionBaseFromXml(dimension, organisation, 'AST');
	const financials = dimension.child('financials');
	const fixedAssets = dimension.child('fixedassets');
	const lockedFields = (Object.keys(FIELD_ELEMENTS) as ClassicFixedAssetField[]).filter((field) => {
		const item = fixedAssets.child(FIELD_ELEMENTS[field]);

		// Read responses have @locked on every element. The save response leaves it out on the elements of the
		// request, which are not locked then.
		return item.hasAttribute('locked') && item.boolAttribute('locked');
	});
	const percentage = fixedAssets.nullableString('percentage');

	if (percentage !== null && !/^\d+(\.\d+)?$/.test(percentage)) {
		throw fixedAssets.child('percentage').invalid('a percentage');
	}

	const status = fixedAssets.enum('status', WIRE_STATUSES);
	const periods = fixedAssets.child('nrofperiods');

	return {
		...base,
		costCenter: costCenterFromXml(financials),
		// <vatcode fixed="false"/> when not set.
		vatCode: financials.nullableString('vatcode'),
		// Twinfield leaves out <groups> when the asset is in no group.
		groups: (dimension.nullableChild('groups')?.list('group') ?? []).map((group) => {
			if (group.text() === '') {
				throw group.invalid('a group code');
			}

			return group.text();
		}),
		assetStatus: ASSET_STATUSES[status],
		method: methodFromXml(fixedAssets.child('method')),
		periods: periods.text() === '' ? null : positive(fixedAssets, 'nrofperiods'),
		periodsInherited: periods.boolAttribute('inherited'),
		percentage,
		residualValue: fixedAssets.amount('residualvalue'),
		stopValue: fixedAssets.amount('stopvalue'),
		// The periods and dates below are empty until they are set or happen.
		depreciateFrom: nullablePeriod(fixedAssets, 'beginperiod'),
		lastDepreciation: nullablePeriod(fixedAssets, 'lastdepreciation'),
		purchaseDate: fixedAssets.nullableDate('purchasedate'),
		sellDate: fixedAssets.nullableDate('selldate'),
		freeTexts: [
			fixedAssets.nullableString('freetext1'),
			fixedAssets.nullableString('freetext2'),
			fixedAssets.nullableString('freetext3'),
			fixedAssets.nullableString('freetext4'),
			fixedAssets.nullableString('freetext5'),
		],
		transactionLines: fixedAssets.child('translines').list('transline').map(transactionLineFromXml),
		lockedFields,
	};
}

/** `<substitutionlevel>2</substitutionlevel><substitutewith name="General" dimensiontype="KPL">00000</substitutewith>`. */
function costCenterFromXml(financials: XmlReader): DimensionReference {
	if (financials.int('substitutionlevel') !== 2) {
		throw financials.child('substitutionlevel').invalid('2 (the cost center level)');
	}

	const substitute = financials.child('substitutewith');

	return {
		code: financials.string('substitutewith'),
		// Live responses have both attributes; the documented response has no dimensiontype.
		type: optionalAttribute(substitute, 'dimensiontype'),
		name: optionalAttribute(substitute, 'name'),
	};
}

/** `<method name="5 years linear" shortname="5YLIN">5YLIN</method>`; empty when no method is set. */
function methodFromXml(method: XmlReader): AssetMethodReference | null {
	if (method.text() === '') {
		return null;
	}

	const name = method.attribute('name');

	if (name === '') {
		throw new UnexpectedResponseError(`${method.path}/@name is empty.`);
	}

	return { code: method.text(), name, shortName: optionalAttribute(method, 'shortname') };
}

function transactionLineFromXml(line: XmlReader): ClassicFixedAssetTransactionLine {
	const dimensions: Partial<Record<1 | 2 | 3 | 4 | 5 | 6, DimensionReference>> = {};

	for (const position of [1, 2, 3, 4, 5, 6] as const) {
		const dimension = line.child(`dim${position}`);

		// Positions without a dimension are empty elements, e.g. <dim4 name="" dimensiontype=""/>.
		if (dimension.text() !== '') {
			dimensions[position] = {
				code: dimension.text(),
				type: optionalAttribute(dimension, 'dimensiontype'),
				name: optionalAttribute(dimension, 'name'),
			};
		}
	}

	return {
		transactionType: line.string('code'),
		transactionTypeName: optionalAttribute(line.child('code'), 'name'),
		number: positive(line, 'number'),
		line: positive(line, 'line'),
		amount: line.amount('amount'),
		period: period(line, 'period'),
		dimensions,
		inUse: line.boolAttribute('inuse'),
		checked: line.boolAttribute('checked'),
		locked: line.boolAttribute('locked'),
	};
}

function optionalAttribute(reader: XmlReader, name: string): string | null {
	return reader.hasAttribute(name) && reader.attribute(name) !== '' ? reader.attribute(name) : null;
}

function positive(reader: XmlReader, name: string): number {
	const value = reader.int(name);

	if (value < 1) {
		throw reader.child(name).invalid('1 or more');
	}

	return value;
}

/** `2026/04`. */
function period(reader: XmlReader, name: string): Period {
	try {
		return parsePeriod(reader.string(name));
	} catch (error) {
		if (error instanceof RangeError) {
			throw reader.child(name).invalid('a period yyyy/pp');
		}

		throw error;
	}
}

function nullablePeriod(reader: XmlReader, name: string): Period | null {
	return reader.child(name).text() === '' ? null : period(reader, name);
}

/**
 * The fields of the input that are locked on the current asset.
 *
 * @internal
 */
export function lockedChanges(current: ClassicFixedAsset, changes: ClassicFixedAssetChanges): ClassicFixedAssetField[] {
	const changed: ClassicFixedAssetField[] = [];
	const direct = [
		'residualValue',
		'stopValue',
		'method',
		'depreciateFrom',
		'purchaseDate',
		'periods',
		'percentage',
		'lastDepreciation',
	] as const;

	for (const field of direct) {
		if (changes[field] !== undefined) {
			changed.push(field);
		}
	}

	for (const id of FREE_TEXT_IDS) {
		if (changes.freeTexts?.[id] !== undefined) {
			changed.push(`freeText${id}`);
		}
	}

	return changed.filter((field) => current.lockedFields.includes(field));
}

/**
 * The `<dimension>` request to save a fixed asset in a company: only the values that are set.
 *
 * @throws TypeError When a code, value, date or period is invalid, or the name is empty or too long.
 * @internal
 */
export function classicFixedAssetXml(asset: ClassicFixedAssetInput, company: string): XmlFragment {
	if (asset.code !== undefined) {
		checkCode(asset.code);
	}

	if (asset.name === '') {
		throw new TypeError('Fixed asset name must not be empty.');
	}

	checkMaxLength('Fixed asset name', asset.name, 80);

	const financials = [
		asset.costCenter === undefined ? undefined : element('substitutionlevel', '2'),
		asset.costCenter === undefined ? undefined : element('substitutewith', checkCode(asset.costCenter)),
		asset.vatCode === undefined ? undefined : element('vatcode', asset.vatCode ? checkVatCode(asset.vatCode) : ''),
	].filter((item) => item !== undefined);
	const fixedAssets = [
		value('residualvalue', asset.residualValue, (amount) => notNegative('Residual value', amount)),
		value('stopvalue', asset.stopValue, (amount) => notNegative('Stop value', amount)),
		value('method', asset.method, checkCode),
		value('beginperiod', asset.depreciateFrom, (input) => formatPeriod(toPeriod(input))),
		value('purchasedate', asset.purchaseDate, (date) => toXmlDate(date, 'Purchase date')),
		...FREE_TEXT_IDS.map((id) => value(`freetext${id}`, asset.freeTexts?.[id], (text) => text)),
		value('nrofperiods', asset.periods, (periods) => {
			if (!Number.isSafeInteger(periods) || periods < 1) {
				throw new TypeError(`Number of periods must be 1 or more, ${periods} given.`);
			}

			return String(periods);
		}),
		value('percentage', asset.percentage, (percentage) => {
			if (!/^\d+(\.\d+)?$/.test(percentage) || Number(percentage) > 100) {
				throw new TypeError(
					`Percentage must be a number from 0 to 100 with a dot, e.g. "12.5", "${percentage}" given.`,
				);
			}

			return percentage;
		}),
		value('lastdepreciation', asset.lastDepreciation, (input) => formatPeriod(toPeriod(input))),
	].filter((item) => item !== undefined);

	return element(
		'dimension',
		element('office', company),
		element('type', 'AST'),
		asset.code === undefined ? undefined : element('code', asset.code),
		element('name', asset.name),
		financials.length === 0 ? undefined : element('financials', ...financials),
		fixedAssets.length === 0 ? undefined : element('fixedassets', ...fixedAssets),
		asset.groups === undefined
			? undefined
			: element('groups', ...asset.groups.map((group) => element('group', checkCode(group)))),
	);
}

/** `undefined` leaves the element out, `null` (or `''`) sends it empty. */
function value<T>(name: string, input: T | null | undefined, format: (value: T) => string): XmlFragment | undefined {
	if (input === undefined) {
		return undefined;
	}

	return element(name, input === null || input === '' ? '' : format(input));
}

function notNegative(what: string, amount: string): string {
	const value = toAmount(amount);

	if (value.startsWith('-')) {
		throw new TypeError(`${what} must not be negative, ${value} given.`);
	}

	return value;
}
