import { CompanyError } from '../company-error.js';
import { UnexpectedResponseError } from '../errors.js';
import type { CompanyReference } from '../organisation.js';
import { ProcessXmlResult } from '../process-xml/process-xml.js';
import { processXmlString } from '../process-xml/process-xml-string.js';
import { localName, parseXmlDocument, type XmlNode } from '../process-xml/xml-node.js';
import { XmlReader } from '../process-xml/xml-reader.js';
import { element } from '../soap/envelope.js';
import type { Twinfield } from '../twinfield.js';
import type { BrowseCode } from './browse-code.js';
import { BROWSE_OPERATORS, type BrowseOperator } from './browse-query.js';

/**
 * A browse definition: the fields of a browse code, and which of them can be a criterion. Labels and names are in
 * the language of the user.
 *
 * ```ts
 * const definition = await twinfield.company('1000').browseDefinitions.get('030_3');
 * const criteria = definition.columns.filter((column) => column.ask);
 * ```
 *
 * @see https://developers.twinfield.com/documentation/api/request-data/browse-data/#read-the-browse-definition
 */
export interface BrowseDefinition {
	readonly company: CompanyReference;
	/** E.g. `030_3`. */
	readonly code: string;
	/** In the language of the user, e.g. `Grootboek (details) (v3)`. */
	readonly name: string;
	readonly shortName: string;
	readonly visible: boolean;
	readonly columns: readonly BrowseDefinitionColumn[];
}

/** A column of a browse definition: a field, and whether it can be a selection criterion. */
export interface BrowseDefinitionColumn {
	/** Position in the definition, from 1. */
	readonly id: number;
	/** E.g. `fin.trs.head.yearperiod`. */
	readonly field: string;
	/** Column header in the language of the user, e.g. `Periode`. Can be empty. */
	readonly label: string;
	/**
	 * Whether Twinfield shows the field as column. When `false`, use it as criterion only: asking for it as column
	 * can give a server error (e.g. `fin.trs.head.yearperiod` in 030_3, while `fin.trs.head.modified` works).
	 */
	readonly visible: boolean;
	/** Whether the field can be a selection criterion. */
	readonly ask: boolean;
	/** The operator Twinfield proposes for the criterion; `none` when `ask` is `false`. */
	readonly operator: BrowseOperator;
	/**
	 * The proposed `from` value, e.g. `normal` for the status, or `$DEFAULT$` for a value Twinfield fills in (e.g.
	 * the current period). Twinfield does not apply it to a query.
	 */
	readonly from: string | null;
	/** The proposed `to` value. */
	readonly to: string | null;
}

/** The `datatype` of a browse field; `special` has a fixed list of values, `value` is an amount. */
export type BrowseFieldDataType = 'string' | 'special' | 'value' | 'long' | 'decimal' | 'date' | 'datetime';

const DATA_TYPES: readonly BrowseFieldDataType[] = [
	'string',
	'special',
	'value',
	'long',
	'decimal',
	'date',
	'datetime',
];

/**
 * A browse field (`<list><type>browsefields</type></list>`): its data type and, for fields with a fixed list of
 * values, the values to use in a criterion.
 */
export interface BrowseField {
	/** E.g. `fin.trs.head.status`. */
	readonly code: string;
	readonly dataType: BrowseFieldDataType;
	/** The Finder type Twinfield uses to look up values, e.g. `TRS` for day books; `null` for none. */
	readonly finder: string | null;
	/** The values of a field with a fixed list (`special`); empty for other fields. */
	readonly options: readonly BrowseFieldOption[];
}

/** A value of a browse field with a fixed list of values, e.g. `final` of `fin.trs.head.status`. */
export interface BrowseFieldOption {
	/** The value to use in a criterion, e.g. `final`. */
	readonly value: string;
	/** The name in the language of the user, e.g. `Definitief`; `null` when Twinfield gives none. */
	readonly name: string | null;
}

/**
 * Browse definitions and browse fields: what you need to design a browse query.
 *
 * ```ts
 * const definitions = twinfield.company('1000').browseDefinitions;
 * const definition = await definitions.get(BrowseCode.GeneralLedgerDetailsV3);
 * const fields = await definitions.fields();
 * ```
 *
 * @see https://developers.twinfield.com/documentation/api/request-data/browse-data/
 */
export class BrowseDefinitionResource {
	readonly #twinfield: Twinfield;

	constructor(twinfield: Twinfield) {
		this.#twinfield = twinfield;
	}

	/**
	 * The definition of a browse code in the company of the client.
	 *
	 * @throws CompanyError When the client has no company.
	 * @throws ProcessXmlError For an unknown browse code (`Opvraagcode 999 bestaat niet.`).
	 */
	async get(code: BrowseCode | string, signal?: AbortSignal): Promise<BrowseDefinition> {
		if (code === '') {
			throw new TypeError('Browse code must not be empty.');
		}

		if (this.#twinfield.companyCode === undefined) {
			throw new CompanyError("Browse definitions belong to a company: use company('1000') first.");
		}

		const company = await this.#twinfield.companyReference(signal);
		const request = element('read', element('type', 'browse'), element('office', company.code), element('code', code));
		const definition = browseDefinitionFromXml((await this.#twinfield.processXml(request, signal)).reader(), company);

		if (definition.code !== code) {
			throw new UnexpectedResponseError(`Asked for browse definition ${code}, got ${definition.code}.`);
		}

		return definition;
	}

	/**
	 * All browse fields with their data type and, for fields with a fixed list of values, the values. Which fields a
	 * browse code has is in its definition.
	 */
	async fields(signal?: AbortSignal): Promise<BrowseField[]> {
		const request = element('list', element('type', 'browsefields'));
		const response = await processXmlString(this.#twinfield, request, signal);

		return browseFieldsFromXml(response).list('browsefield').map(browseFieldFromXml);
	}
}

/** @internal */
export function browseDefinitionFromXml(browse: XmlReader, company: CompanyReference): BrowseDefinition {
	if (localName(browse.node) !== 'browse') {
		throw new UnexpectedResponseError(`Expected a <browse> response, got <${localName(browse.node)}>.`);
	}

	const office = browse.string('office');

	if (office !== company.code) {
		throw new UnexpectedResponseError(`Asked for a browse definition of company ${company.code}, got ${office}.`);
	}

	const code = browse.string('code');
	const columns = browse.child('columns');

	if (columns.attribute('code') !== code) {
		throw new UnexpectedResponseError(`${columns.path}/@code is ${columns.attribute('code')}, expected ${code}.`);
	}

	return {
		company,
		code,
		name: browse.string('name'),
		shortName: browse.string('shortname'),
		visible: browse.bool('visible'),
		columns: columns.list('column').map(
			(column): BrowseDefinitionColumn => ({
				id: column.intAttribute('id'),
				field: column.string('field'),
				label: column.child('label').text(),
				visible: column.bool('visible'),
				ask: column.bool('ask'),
				operator: column.enum('operator', BROWSE_OPERATORS),
				from: column.nullableString('from'),
				to: column.nullableString('to'),
			}),
		),
	};
}

/** @internal */
export function browseFieldFromXml(field: XmlReader): BrowseField {
	return {
		code: field.string('code'),
		dataType: field.enum('datatype', DATA_TYPES),
		finder: field.nullableString('finder'),
		options: field
			.child('dropdown')
			.list('option')
			.map((option) => {
				const name = option.hasAttribute('name') ? option.attribute('name') : '';

				return { value: option.text(), name: name === '' ? null : name };
			}),
	};
}

/**
 * Unlike other ProcessXml responses, `<browsefields>` has no `result` attribute. An error response has one, so read
 * that as a regular result.
 */
function browseFieldsFromXml(response: string): XmlReader {
	let root: XmlNode;

	try {
		root = parseXmlDocument(response);
	} catch (error) {
		throw new UnexpectedResponseError('ProcessXmlStringResult does not contain valid XML.', { cause: error });
	}

	if (Object.hasOwn(root.attributes, 'result')) {
		ProcessXmlResult.fromXml(response).throwIfFailed();
	}

	if (localName(root) !== 'browsefields') {
		throw new UnexpectedResponseError(`Expected a <browsefields> response, got <${localName(root)}>.`);
	}

	return new XmlReader(root);
}
