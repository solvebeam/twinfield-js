import type { CodeNameSummary } from '../finder/code-name-summary.js';
import type { CompanyReference, Organisation } from '../organisation.js';
import type { XmlReader } from '../process-xml/xml-reader.js';
import { element, type XmlFragment } from '../soap/envelope.js';
import { checkMaxLength } from '../values.js';

/**
 * The standard dimension types of Twinfield. Every method accepts any code as a string as well.
 *
 * - `BAS` balance sheet and `PNL` profit and loss accounts (general ledger), financial level 1
 * - `CRD` suppliers, `DEB` customers and `KPL` cost centers, financial level 2
 * - `AST` fixed assets and `PRJ` projects, financial level 3
 * - `ACT` activities, financial level 4
 */
export type StandardDimensionType = 'BAS' | 'PNL' | 'CRD' | 'DEB' | 'KPL' | 'AST' | 'PRJ' | 'ACT';

/** A dimension type code: one of the standard types, or another code. */
export type DimensionTypeCode = StandardDimensionType | (string & {});

/**
 * Levels of a dimension type (read-only). A transaction line has a dimension per level, e.g. a sales line: general
 * ledger account (level 1), customer (2) and project (3). 0 means the type is not used at that level.
 */
export interface DimensionTypeLevels {
	/** Financial level: 1 general ledger (BAS, PNL), 2 e.g. DEB, CRD, KPL, 3 AST, PRJ, 4 ACT. */
	readonly financial: number;
	/** Level in time & expenses, e.g. 1 for projects and 2 for activities. */
	readonly time: number;
	/** Level in fixed assets, e.g. 1 for assets (AST). */
	readonly fixedAssets: number;
	/** Level in invoices; not in use according to Twinfield. */
	readonly invoices: number;
}

/**
 * Labels of the free address fields `field1`–`field6` of the dimensions of a type, e.g. of `Address.field2` of
 * customers. `null` when a field has no label: Twinfield then does not show it. By default customers and suppliers
 * have: 1 attention of, 2 address, 3 postal address, 4 VAT number and 5 chamber of commerce number.
 */
export interface AddressLabels {
	readonly field1: string | null;
	readonly field2: string | null;
	readonly field3: string | null;
	readonly field4: string | null;
	readonly field5: string | null;
	readonly field6: string | null;
}

/**
 * A dimension type of the company with its settings, as Twinfield returns it.
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/dimension-types/
 */
export interface DimensionType {
	/** Company (office) with its organisation; `company.code` is the office code. */
	readonly company: CompanyReference;
	/** Dimension type code, e.g. `DEB`. */
	readonly code: string;
	readonly name: string;
	/** Short name (read-only); `null` when it is not set, as for AST in a new company. */
	readonly shortName: string | null;
	/**
	 * Mask that the codes of the dimensions must match, e.g. `1[0-9][0-9][0-9]` or `*` for any code. Check a code
	 * with `matchesCodeMask()`.
	 */
	readonly mask: string;
	readonly levels: DimensionTypeLevels;
	readonly addressLabels: AddressLabels;
	/** Number of times the dimension type was changed. */
	readonly touched: number;
}

/** A dimension type in search results: code and name. Use `get()` for the mask, levels and address labels. */
export type DimensionTypeSummary = CodeNameSummary;

/**
 * Changes to a dimension type for `update()`. Twinfield can only change the name, the mask and the address labels;
 * dimension types cannot be created or deleted.
 */
export interface DimensionTypeChanges {
	/** At most 40 characters. */
	readonly name?: string | undefined;
	/** Mask that new codes must match, e.g. `1[0-9][0-9][0-9]` or `*` for any code. At most 80 characters. */
	readonly mask?: string | undefined;
	/**
	 * Labels of the address fields to change, at most 20 characters each; `null` or `''` removes a label. A field
	 * you leave out keeps its label.
	 */
	readonly addressLabels?: { readonly [K in keyof AddressLabels]?: string | null | undefined } | undefined;
}

const LABEL_FIELDS = ['field1', 'field2', 'field3', 'field4', 'field5', 'field6'] as const;

/**
 * From a `<dimensiontype>` element of a response.
 *
 * @internal
 */
export function dimensionTypeFromXml(type: XmlReader, organisation: Organisation): DimensionType {
	const levels = type.child('levels');
	const address = type.child('address');

	return {
		company: { organisation, code: type.string('office') },
		code: type.string('code'),
		name: type.string('name'),
		shortName: type.nullableString('shortname'),
		mask: type.string('mask'),
		levels: {
			financial: level(levels, 'financials'),
			time: level(levels, 'time'),
			fixedAssets: level(levels, 'fixedassets'),
			invoices: level(levels, 'invoices'),
		},
		// An empty label is valid: the field is not used.
		addressLabels: {
			field1: address.nullableString('label1'),
			field2: address.nullableString('label2'),
			field3: address.nullableString('label3'),
			field4: address.nullableString('label4'),
			field5: address.nullableString('label5'),
			field6: address.nullableString('label6'),
		},
		touched: level(type, 'touched'),
	};
}

/** An integer of 0 or more. */
function level(reader: XmlReader, name: string): number {
	const value = reader.int(name);

	if (value < 0) {
		throw reader.child(name).invalid('0 or more');
	}

	return value;
}

/**
 * The `<dimensiontype>` request with all values of the type and the changes. The short name and levels are
 * read-only, so they are not sent.
 *
 * @throws TypeError When the name or mask is empty, or a value is too long.
 * @internal
 */
export function dimensionTypeXml(current: DimensionType, changes: DimensionTypeChanges, company: string): XmlFragment {
	const name = changes.name ?? current.name;
	const mask = changes.mask ?? current.mask;

	if (name === '') {
		throw new TypeError('Dimension type name must not be empty.');
	}

	checkMaxLength('Dimension type name', name, 40);

	if (mask === '') {
		throw new TypeError('Code mask must not be empty; use * for any code.');
	}

	checkMaxLength('Code mask', mask, 80);

	const labels = LABEL_FIELDS.map((field, index) => {
		const change = changes.addressLabels?.[field];
		const label = change === undefined ? current.addressLabels[field] : change || null;

		if (label !== null) {
			checkMaxLength(`Address label ${index + 1}`, label, 20);
		}

		return element(`label${index + 1}`, label ?? '');
	});

	return element(
		'dimensiontype',
		element('office', company),
		element('code', current.code),
		element('name', name),
		element('mask', mask),
		element('address', ...labels),
	);
}
