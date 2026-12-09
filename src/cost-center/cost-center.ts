import { type DimensionBase, dimensionBaseFromXml } from '../dimension/dimension.js';
import type { CodeNameSummary } from '../finder/code-name-summary.js';
import type { Organisation } from '../organisation.js';
import type { XmlReader } from '../process-xml/xml-reader.js';
import { element, type XmlFragment } from '../soap/envelope.js';
import { checkCode, checkMaxLength } from '../values.js';

/**
 * A cost center (dimension type `KPL`) as Twinfield returns it. The name is at most 80 characters.
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/cost-centers/
 */
export type CostCenter = DimensionBase;

/** A cost center in search results: code and name. Use `get()` for all fields. */
export type CostCenterSummary = CodeNameSummary;

/**
 * A cost center to create. Only the name can be set: Twinfield documents the other dimension fields (short name,
 * periods, website, chamber of commerce and VAT number) as "not in use" for cost centers.
 */
export interface CostCenterInput {
	/** Code in the format of the KPL dimension type of the company, e.g. `100`. */
	readonly code: string;
	/** At most 80 characters. */
	readonly name: string;
}

/** Changes to a cost center for `update()`. */
export interface CostCenterChanges {
	readonly name?: string | undefined;
}

/** @internal */
export function costCenterFromXml(dimension: XmlReader, organisation: Organisation): CostCenter {
	return dimensionBaseFromXml(dimension, organisation, 'KPL');
}

/**
 * The `<dimension>` request to save a cost center in a company.
 *
 * @throws TypeError When the code is not a code, or the name is empty or too long.
 * @internal
 */
export function costCenterXml(costCenter: CostCenterInput, company: string): XmlFragment {
	checkCode(costCenter.code);

	if (costCenter.name === '') {
		throw new TypeError('Cost center name must not be empty.');
	}

	checkMaxLength('Cost center name', costCenter.name, 80);

	return element(
		'dimension',
		element('office', company),
		element('type', 'KPL'),
		element('code', costCenter.code),
		element('name', costCenter.name),
	);
}
