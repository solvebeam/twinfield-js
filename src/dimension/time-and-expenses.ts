import { toXmlDate } from '../dates.js';
import type { Organisation } from '../organisation.js';
import type { XmlReader } from '../process-xml/xml-reader.js';
import { element, elementWithAttributes, type XmlFragment } from '../soap/envelope.js';
import { checkCode, checkMaxLength, checkVatCode, emptyToNull } from '../values.js';
import { clearable, type DimensionBase, dimensionBaseFromXml } from './dimension.js';

/**
 * Whether a user may change a time & expenses setting (authoriser, customer, billable, rate) when entering a
 * timesheet, or whether it is inherited from another level: an activity inherits from its project or the user, a
 * project from the activity or the user.
 *
 * In the XML this is the pair of `locked` and `inherit` attributes: `allow` is locked="false" inherit="false",
 * `disallow` locked="true" inherit="false", `inherit` locked="true" inherit="true".
 */
export type ChangeMode = 'allow' | 'disallow' | 'inherit';

/** A time & expenses setting with a code: the customer, rate or authoriser of an activity or project. */
export interface CodeSetting {
	/** `null` when no code is set, e.g. when the setting is inherited. */
	readonly code: string | null;
	readonly change: ChangeMode;
}

/** Whether hours on an activity or project are billable, and whether they count for the productivity ratio. */
export interface BillableSetting {
	/** `null` when not set: Twinfield leaves the value empty when the setting is inherited. */
	readonly billable: boolean | null;
	readonly change: ChangeMode;
	readonly forRatio: boolean;
}

/** An extra quantity a user can enter on a timesheet line, such as kilometres. */
export interface Quantity {
	/** At most 36 characters. */
	readonly label: string;
	/** Rate code; `null` when the quantity has no rate. */
	readonly rate: string | null;
	readonly billable: boolean;
	/** `true` when users may not change `billable` in a timesheet. */
	readonly billableLocked: boolean;
	readonly mandatory: boolean;
}

/**
 * The time & expenses settings of an activity or project (the `projects` element). By default every setting is
 * inherited and the activity or project is valid on every date.
 */
export interface TimeAndExpensesSettings {
	/** First date users can book hours, `yyyy-mm-dd`; `null` for no limit. */
	readonly validFrom: string | null;
	/** Last date users can book hours, `yyyy-mm-dd`; `null` for no limit. */
	readonly validTill: string | null;
	/** Longer description for the invoice template, at most 128 characters. */
	readonly invoiceDescription: string | null;
	/** User who authorises the hours. */
	readonly authoriser: CodeSetting;
	/** Customer to invoice the hours to. */
	readonly customer: CodeSetting;
	readonly billable: BillableSetting;
	/** Rate code for the hours. */
	readonly rate: CodeSetting;
	readonly quantities: readonly Quantity[];
}

/**
 * A setting with a code: `'1010'` (fixed, may be changed in a timesheet), `{ code: 'T001', change: 'disallow' }`
 * (fixed, may not be changed), or `null` to inherit it from another level.
 */
export type CodeSettingInput =
	| string
	| null
	| { readonly code?: string | null | undefined; readonly change?: ChangeMode | undefined };

/**
 * Whether hours are billable: `true`, `false`, `{ billable: true, change: 'disallow', forRatio: true }`, or `null`
 * to inherit it.
 */
export type BillableSettingInput =
	| boolean
	| null
	| {
			readonly billable?: boolean | null | undefined;
			readonly change?: ChangeMode | undefined;
			/** Whether the hours count for the productivity ratio. */
			readonly forRatio?: boolean | undefined;
	  };

/** An extra quantity, e.g. `{ label: 'KM', rate: 'KM', billable: true, billableLocked: true }`. */
export interface QuantityInput {
	/** At most 36 characters. */
	readonly label: string;
	readonly rate?: string | null | undefined;
	readonly billable?: boolean | undefined;
	/** `true` when users may not change `billable` in a timesheet. */
	readonly billableLocked?: boolean | undefined;
	readonly mandatory?: boolean | undefined;
}

/** Time & expenses settings to set; a setting you leave out is inherited (create) or kept (update). */
export interface TimeAndExpensesInput {
	/** `yyyy-mm-dd`; `null` for no limit. */
	readonly validFrom?: string | null | undefined;
	/** `yyyy-mm-dd`; `null` for no limit. */
	readonly validTill?: string | null | undefined;
	/** At most 128 characters; `null` removes it. */
	readonly invoiceDescription?: string | null | undefined;
	readonly authoriser?: CodeSettingInput | undefined;
	readonly customer?: CodeSettingInput | undefined;
	readonly billable?: BillableSettingInput | undefined;
	readonly rate?: CodeSettingInput | undefined;
	/** All quantities: one you leave out is removed. `[]` removes them all. */
	readonly quantities?: readonly QuantityInput[] | undefined;
}

/** An activity or project as Twinfield returns it. */
export interface TimeAndExpensesDimension extends DimensionBase, TimeAndExpensesSettings {
	/** At most 20 characters; `null` when not set. */
	readonly shortName: string | null;
	/** VAT code; `null` when not set. An activity's own VAT code goes before the one of its project. */
	readonly vatCode: string | null;
}

/** An activity or project to create. */
export interface TimeAndExpensesDimensionInput extends TimeAndExpensesInput {
	/** Code in the format of the dimension type of the company, e.g. `A001` or `P0001`. */
	readonly code: string;
	readonly name: string;
	/** At most 20 characters; `null` removes it. */
	readonly shortName?: string | null | undefined;
	/** `null` removes it. */
	readonly vatCode?: string | null | undefined;
}

/** Changes for `update()`: a value you leave out keeps its current value, `null` clears it. */
export type TimeAndExpensesDimensionChanges = Omit<TimeAndExpensesDimensionInput, 'code' | 'name'> & {
	readonly name?: string | undefined;
};

const INHERIT: CodeSetting = { code: null, change: 'inherit' };

/** Every setting inherited, valid on every date. */
const DEFAULT_SETTINGS: TimeAndExpensesSettings = {
	validFrom: null,
	validTill: null,
	invoiceDescription: null,
	authoriser: INHERIT,
	customer: INHERIT,
	billable: { billable: null, change: 'inherit', forRatio: false },
	rate: INHERIT,
	quantities: [],
};

/**
 * An activity or project from a `<dimension>` element of a read or save response.
 *
 * @internal
 */
export function timeAndExpensesDimensionFromXml(
	dimension: XmlReader,
	organisation: Organisation,
	type: string,
): TimeAndExpensesDimension {
	const projects = dimension.child('projects');

	return {
		...dimensionBaseFromXml(dimension, organisation, type),
		// Optional in Twinfield: empty when no short name is set.
		shortName: dimension.nullableString('shortname'),
		// Optional in Twinfield: an empty <vatcode/> when no VAT code is set.
		vatCode: dimension.child('financials').nullableString('vatcode'),
		validFrom: projects.nullableDate('validfrom'),
		validTill: projects.nullableDate('validtill'),
		// Optional in Twinfield: empty when no invoice description is set.
		invoiceDescription: projects.nullableString('invoicedescription'),
		authoriser: codeSettingFromXml(projects.child('authoriser')),
		customer: codeSettingFromXml(projects.child('customer')),
		billable: billableSettingFromXml(projects.child('billable')),
		rate: codeSettingFromXml(projects.child('rate')),
		quantities: projects.child('quantities').list('quantity').map(quantityFromXml),
	};
}

function codeSettingFromXml(setting: XmlReader): CodeSetting {
	// Empty when no code is set, e.g. when the setting is inherited.
	return { code: setting.text() === '' ? null : setting.text(), change: changeModeFromXml(setting) };
}

function billableSettingFromXml(setting: XmlReader): BillableSetting {
	let billable: boolean | null;

	switch (setting.text()) {
		// Empty when the setting is inherited.
		case '':
			billable = null;
			break;
		case 'true':
			billable = true;
			break;
		case 'false':
			billable = false;
			break;
		default:
			throw setting.invalid('a boolean (true or false) or empty');
	}

	return { billable, change: changeModeFromXml(setting), forRatio: setting.boolAttribute('forratio') };
}

function quantityFromXml(quantity: XmlReader): Quantity {
	return {
		label: quantity.string('label'),
		// Optional in Twinfield: a quantity without rate.
		rate: quantity.nullableString('rate'),
		billable: quantity.bool('billable'),
		billableLocked: quantity.child('billable').boolAttribute('locked'),
		mandatory: quantity.bool('mandatory'),
	};
}

function changeModeFromXml(setting: XmlReader): ChangeMode {
	const locked = setting.boolAttribute('locked');
	const inherit = setting.boolAttribute('inherit');

	if (inherit && !locked) {
		throw setting.invalid('a valid change mode, not inherit="true" with locked="false"');
	}

	return inherit ? 'inherit' : locked ? 'disallow' : 'allow';
}

/**
 * The input with every current value of the activity or project and the changes applied, for `update()`.
 *
 * @internal
 */
export function mergeTimeAndExpensesDimension(
	current: TimeAndExpensesDimension,
	changes: TimeAndExpensesDimensionChanges,
): TimeAndExpensesDimensionInput {
	return {
		...current,
		...definedOnly(changes),
		code: current.code,
		name: changes.name ?? current.name,
	};
}

/** Leaves out the properties that are `undefined`, so a spread does not overwrite a current value with them. */
function definedOnly<T extends object>(changes: T): Partial<T> {
	return Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined)) as Partial<T>;
}

/**
 * The `<dimension>` request to save an activity or project in a company. The complete `projects` element is sent,
 * so an update also clears values that were removed; settings that are not set are inherited.
 *
 * @throws TypeError For an invalid code, name, short name, VAT code, date or setting.
 * @internal
 */
export function timeAndExpensesDimensionXml(
	type: string,
	what: string,
	maxNameLength: number,
	input: TimeAndExpensesDimensionInput,
	company: string,
): XmlFragment {
	checkCode(input.code);

	if (input.name === '') {
		throw new TypeError(`${what} name must not be empty.`);
	}

	checkMaxLength(`${what} name`, input.name, maxNameLength);

	const shortName = emptyToNull(input.shortName);

	if (shortName !== null) {
		checkMaxLength(`${what} short name`, shortName, 20);
	}

	const vatCode = emptyToNull(input.vatCode);

	if (vatCode !== null) {
		checkVatCode(vatCode);
	}

	return element(
		'dimension',
		element('office', company),
		element('type', type),
		element('code', input.code),
		element('name', input.name),
		clearable('shortname', shortName),
		element('financials', clearable('vatcode', vatCode)),
		projectsXml(input),
	);
}

function projectsXml(input: TimeAndExpensesInput): XmlFragment {
	const invoiceDescription = emptyToNull(input.invoiceDescription);

	if (invoiceDescription !== null) {
		checkMaxLength('Invoice description', invoiceDescription, 128);
	}

	const billable = toBillableSetting(input.billable);

	return element(
		'projects',
		clearable(
			'validfrom',
			input.validFrom === undefined || input.validFrom === null ? null : toXmlDate(input.validFrom, 'Valid from'),
		),
		clearable(
			'validtill',
			input.validTill === undefined || input.validTill === null ? null : toXmlDate(input.validTill, 'Valid till'),
		),
		clearable('invoicedescription', invoiceDescription),
		codeSettingXml('authoriser', toCodeSetting(input.authoriser, DEFAULT_SETTINGS.authoriser)),
		codeSettingXml('customer', toCodeSetting(input.customer, DEFAULT_SETTINGS.customer)),
		elementWithAttributes(
			'billable',
			{ ...changeAttributes(billable.change), forratio: String(billable.forRatio) },
			billable.billable === null ? '' : String(billable.billable),
		),
		codeSettingXml('rate', toCodeSetting(input.rate, DEFAULT_SETTINGS.rate)),
		element(
			'quantities',
			(input.quantities ?? []).map((quantity) => quantityXml(quantity)),
		),
	);
}

function codeSettingXml(name: string, setting: CodeSetting): XmlFragment {
	return elementWithAttributes(name, changeAttributes(setting.change), setting.code ?? '');
}

function changeAttributes(change: ChangeMode): { locked: string; inherit: string } {
	return { locked: String(change !== 'allow'), inherit: String(change === 'inherit') };
}

function quantityXml(quantity: QuantityInput): XmlFragment {
	if (quantity.label === '') {
		throw new TypeError('Quantity label must not be empty.');
	}

	checkMaxLength('Quantity label', quantity.label, 36);

	const rate = emptyToNull(quantity.rate);

	if (rate !== null) {
		checkCode(rate);
	}

	return element(
		'quantity',
		element('label', quantity.label),
		element('rate', rate ?? ''),
		elementWithAttributes(
			'billable',
			{ locked: String(quantity.billableLocked ?? false) },
			String(quantity.billable ?? false),
		),
		element('mandatory', String(quantity.mandatory ?? false)),
	);
}

/** @throws TypeError When the code is not a code. */
function toCodeSetting(input: CodeSettingInput | CodeSetting | undefined, fallback: CodeSetting): CodeSetting {
	if (input === undefined) {
		return fallback;
	}

	const setting: CodeSetting =
		input === null
			? INHERIT
			: typeof input === 'string'
				? { code: input, change: 'allow' }
				: { code: emptyToNull(input.code), change: input.change ?? 'allow' };

	if (setting.code !== null) {
		checkCode(setting.code);
	}

	return setting;
}

function toBillableSetting(input: BillableSettingInput | BillableSetting | undefined): BillableSetting {
	if (input === undefined || input === null) {
		return DEFAULT_SETTINGS.billable;
	}

	if (typeof input === 'boolean') {
		return { billable: input, change: 'allow', forRatio: false };
	}

	return { billable: input.billable ?? null, change: input.change ?? 'allow', forRatio: input.forRatio ?? false };
}
