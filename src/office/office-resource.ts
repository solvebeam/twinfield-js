import { CodeNameSearch } from '../finder/code-name-search.js';
import { FinderQuery, type FinderTransport } from '../finder/finder.js';
import { FinderType } from '../finder/finder-type.js';
import { type OfficeSummary, officeSummaryFromFinderRow } from './office-summary.js';

/** The offices (companies, administrations) the user has access to. */
export class OfficeResource {
	readonly #transport: FinderTransport;

	constructor(transport: FinderTransport) {
		this.#transport = transport;
	}

	/** All offices the user has access to. */
	async list(signal?: AbortSignal): Promise<OfficeSummary[]> {
		return this.search().toArray(signal);
	}

	/**
	 * Offices matching a pattern (`*` and `?` wildcards) in code or name. Narrow it with `inCode()` or `inName()`.
	 */
	search(pattern = '*'): CodeNameSearch<OfficeSummary> {
		// With includeid the columns are always the same: code, name, ID, country, VAT period, quarter.
		const query = new FinderQuery(this.#transport, FinderType.Offices).pattern(pattern).option('includeid', '1');

		return new CodeNameSearch(query, officeSummaryFromFinderRow);
	}
}
