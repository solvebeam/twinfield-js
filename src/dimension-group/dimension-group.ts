import { UnexpectedResponseError } from '../errors.js';
import type { CodeNameSummary } from '../finder/code-name-summary.js';
import type { CompanyReference, Organisation } from '../organisation.js';
import { localName } from '../process-xml/xml-node.js';
import type { XmlReader } from '../process-xml/xml-reader.js';
import { element, elementWithAttributes, type XmlFragment } from '../soap/envelope.js';
import { checkCode, checkMaxLength } from '../values.js';

/** Status of a dimension group (`dimensiongroup/@status`). */
export type DimensionGroupStatus = 'active' | 'deleted';

/** A dimension by type and code, e.g. customer `{ type: 'DEB', code: '1000' }`. */
export interface DimensionGroupDimensionInput {
	/** Dimension type, e.g. `DEB`, `CRD`, `KPL` or `PNL`. */
	readonly type: string;
	readonly code: string;
}

/** A dimension in a dimension group, as Twinfield returns it. */
export interface DimensionGroupDimension extends DimensionGroupDimensionInput {
	/** Name of the dimension, e.g. the customer name; `null` when Twinfield gives none. */
	readonly name: string | null;
}

/**
 * A dimension group of the company with its dimensions, as Twinfield returns it.
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/dimension-groups/
 */
export interface DimensionGroup {
	/** Company (office) with its organisation; `company.code` is the office code. */
	readonly company: CompanyReference;
	/** Dimension group code, e.g. `NL-CUSTOMERS`. */
	readonly code: string;
	/** At most 40 characters. */
	readonly name: string;
	/** At most 20 characters; `null` when it is not set. */
	readonly shortName: string | null;
	readonly status: DimensionGroupStatus;
	/** Number of times Twinfield processed the group. Every read counts as well. */
	readonly touched: number;
	/** Dimensions in the group, of one or more dimension types, in the order of Twinfield; each one once. */
	readonly dimensions: readonly DimensionGroupDimension[];
}

/** A dimension group in search results: code and name. Use `get()` for the dimensions. */
export type DimensionGroupSummary = CodeNameSummary;

/**
 * A dimension group to create or save. It is the complete group: saving it replaces the name, the short name and
 * all dimensions of the group.
 */
export interface DimensionGroupInput {
	/** 1-16 times A-Z, 0-9, `_`, `-` or `+`, e.g. `NL-CUSTOMERS`. */
	readonly code: string;
	/** At most 40 characters. */
	readonly name: string;
	/** At most 20 characters. `null`, `''` or left out: no short name. */
	readonly shortName?: string | null | undefined;
	/** Existing dimensions, of one or more types. A dimension that is in the list twice is sent once. */
	readonly dimensions?: readonly DimensionGroupDimensionInput[] | undefined;
}

/**
 * Changes to a dimension group for `update()`. A value you leave out keeps its current value.
 *
 * The dimensions are `dimensions` (or the current ones when left out), without `remove`, with `add`.
 */
export interface DimensionGroupChanges {
	readonly name?: string | undefined;
	/** `null` or `''` clears it. */
	readonly shortName?: string | null | undefined;
	/** All dimensions of the group: replaces the current ones. */
	readonly dimensions?: readonly DimensionGroupDimensionInput[] | undefined;
	/** Dimensions to add; dimensions already in the group stay where they are. */
	readonly add?: readonly DimensionGroupDimensionInput[] | undefined;
	/** Dimensions to remove; dimensions that are not in the group are ignored. */
	readonly remove?: readonly DimensionGroupDimensionInput[] | undefined;
}

/**
 * From a `<dimensiongroup>` element of a response.
 *
 * @throws UnexpectedResponseError When it is no dimension group, a field is missing or invalid, or a dimension is in
 *   it twice.
 * @internal
 */
export function dimensionGroupFromXml(group: XmlReader, organisation: Organisation): DimensionGroup {
	if (localName(group.node) !== 'dimensiongroup') {
		throw new UnexpectedResponseError(`Expected <dimensiongroup>, got <${localName(group.node)}>.`);
	}

	const touched = group.int('touched');

	if (touched < 0) {
		throw group.child('touched').invalid('0 or more');
	}

	// A group without dimensions has an empty <dimensions />, or (right after a delete) none.
	const dimensions = (group.nullableChild('dimensions')?.list('dimension') ?? []).map(dimensionFromXml);
	const keys = dimensions.map(key);
	const duplicates = keys.filter((item, index) => keys.indexOf(item) !== index);

	if (duplicates.length > 0) {
		throw new UnexpectedResponseError(
			`Dimension group ${group.string('code')} has ${[...new Set(duplicates)].join(', ')} more than once.`,
		);
	}

	return {
		company: { organisation, code: group.string('office') },
		code: group.string('code'),
		name: group.string('name'),
		shortName: group.nullableString('shortname'),
		status: group.enumAttribute('status', ['active', 'deleted']),
		touched,
		dimensions,
	};
}

/** `<dimension><type name="Debiteuren">DEB</type><code name="Example B.V.">1000</code></dimension>`. */
function dimensionFromXml(dimension: XmlReader): DimensionGroupDimension {
	const code = dimension.child('code');
	// Twinfield adds the name as attribute; it may be empty or left out.
	const name = code.hasAttribute('name') ? code.attribute('name') : '';

	return { type: dimension.string('type'), code: dimension.string('code'), name: name === '' ? null : name };
}

function key(dimension: DimensionGroupDimensionInput): string {
	return `${dimension.type} ${dimension.code}`;
}

/**
 * The dimensions of the group after the changes: `dimensions` (or the current ones), without `remove`, with `add`.
 *
 * @internal
 */
export function changedDimensions(
	current: readonly DimensionGroupDimensionInput[],
	changes: DimensionGroupChanges,
): DimensionGroupDimensionInput[] {
	const removed = new Set((changes.remove ?? []).map(key));

	return [...(changes.dimensions ?? current), ...(changes.add ?? [])]
		.filter((dimension) => !removed.has(key(dimension)))
		.map(({ type, code }) => ({ type, code }));
}

/**
 * The `<dimensiongroup>` request to save a group in a company.
 *
 * Always `status="active"`: without it, saving a deleted group keeps it deleted. The short name and `<dimensions>`
 * are always sent, so they replace the current ones (an empty `<dimensions/>` removes all dimensions).
 *
 * @throws TypeError When a code is not a code, or the name is empty or a value too long.
 * @internal
 */
export function dimensionGroupXml(group: DimensionGroupInput, company: string): XmlFragment {
	checkCode(group.code);

	if (group.name === '') {
		throw new TypeError('Dimension group name must not be empty.');
	}

	checkMaxLength('Dimension group name', group.name, 40);

	if (group.shortName) {
		checkMaxLength('Dimension group short name', group.shortName, 20);
	}

	const dimensions = new Map<string, DimensionGroupDimensionInput>();

	for (const dimension of group.dimensions ?? []) {
		checkCode(dimension.type);
		checkCode(dimension.code);

		if (!dimensions.has(key(dimension))) {
			dimensions.set(key(dimension), dimension);
		}
	}

	return elementWithAttributes(
		'dimensiongroup',
		{ status: 'active' },
		element('office', company),
		element('code', group.code),
		element('name', group.name),
		element('shortname', group.shortName ?? ''),
		element(
			'dimensions',
			...[...dimensions.values()].map((dimension) =>
				element('dimension', element('type', dimension.type), element('code', dimension.code)),
			),
		),
	);
}
