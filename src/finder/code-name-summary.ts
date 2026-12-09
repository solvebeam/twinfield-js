import { UnexpectedResponseError } from '../errors.js';
import type { CompanyReference } from '../organisation.js';
import type { RowMapper } from './code-name-search.js';

/** Something of a company in search results: its code and name, e.g. a bank book. */
export interface CodeNameSummary {
	/** The company the Finder searched in, with its organisation. */
	readonly company: CompanyReference;
	readonly code: string;
	readonly name: string;
}

/** Maps a Finder row with the columns code and name; `what` names the rows in errors, e.g. `bank book`. */
export function codeNameSummaryMapper(what: string): RowMapper<CodeNameSummary, CompanyReference> {
	return (row, index, company) => {
		const [code = '', name = ''] = row;

		if (code === '' || name === '') {
			throw new UnexpectedResponseError(`Finder ${what} row ${index} has no code or name: ${JSON.stringify(row)}.`);
		}

		return { company, code, name };
	};
}
