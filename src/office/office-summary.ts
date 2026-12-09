import { UnexpectedResponseError } from '../errors.js';
import type { CompanyReference, Organisation } from '../organisation.js';

/** An office (company, administration) as listed by the Finder, type `OFF` with `includeid=1`. */
export interface OfficeSummary {
	readonly organisation: Organisation;
	/** E.g. `1000`. */
	readonly code: string;
	readonly name: string;
	/** GUID, lower case. */
	readonly companyId: string;
	/** ISO 3166-1 alpha-2, e.g. `NL`. */
	readonly country: string;
	/** VAT period (`vatmanagement/decltimeframe`). */
	readonly vatPeriod: number;
	readonly startingQuarter: number;
}

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Maps a Finder row: `[code, name, companyId, country, vatPeriod, startingQuarter]`. */
export function officeSummaryFromFinderRow(row: string[], index: number, organisation: Organisation): OfficeSummary {
	if (row.length !== 6) {
		throw invalidRow(index, row, `has ${row.length} columns, expected 6`);
	}

	const [code = '', name = '', companyId = '', country = '', vatPeriod = '', startingQuarter = ''] = row;

	if (code === '' || name === '' || companyId === '' || country === '') {
		throw invalidRow(index, row, 'has no code, name, company ID or country');
	}

	if (!GUID.test(companyId)) {
		throw invalidRow(index, row, 'has a company ID that is not a GUID');
	}

	if (!/^\d+$/.test(vatPeriod) || !/^\d+$/.test(startingQuarter)) {
		throw invalidRow(index, row, 'has a VAT period or starting quarter that is not a number');
	}

	return {
		organisation,
		code,
		name,
		companyId: companyId.toLowerCase(),
		country,
		vatPeriod: Number(vatPeriod),
		startingQuarter: Number(startingQuarter),
	};
}

/** The organisation and code of an office (summary). */
export function officeReference(office: CompanyReference): CompanyReference {
	return { organisation: office.organisation, code: office.code };
}

function invalidRow(index: number, row: string[], problem: string): UnexpectedResponseError {
	return new UnexpectedResponseError(`Finder office row ${index} ${problem}: ${JSON.stringify(row)}.`);
}
