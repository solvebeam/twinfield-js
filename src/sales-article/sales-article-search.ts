import { toGuid } from '../guid.js';
import { RestSearch } from '../rest/rest-search.js';
import { toUnitPrice } from '../values.js';
import type { SalesArticle, SearchScope } from './sales-article.js';

/** A search on the sales articles, from `salesArticles.search()`. */
export class SalesArticleSearch extends RestSearch<SalesArticle> {
	/** Search pattern on code and name, e.g. `Bike*`. */
	pattern(pattern: string): this {
		return this.with('searchPattern', pattern);
	}

	/** Which names the pattern matches. */
	scope(scope: SearchScope): this {
		return this.with('searchScope', scope);
	}

	/** Match and sort on the names in this culture, e.g. `nl-NL`. */
	inCulture(culture: string): this {
		return this.with('customerCultureCode', culture);
	}

	/** Only articles with one of these VAT codes (GUIDs); none removes the filter. */
	vatCodes(...vatCodeIds: string[]): this {
		const ids = vatCodeIds.map((id) => toGuid(id, 'VAT code ID'));

		return this.with('vats', ids.length === 0 ? null : ids);
	}

	/** Gross price from and to, at most four decimals; `null` for an open end. */
	grossPriceBetween(from: string | null, to: string | null): this {
		return this.with('grossPriceFrom', from === null ? null : toUnitPrice(from)).with(
			'grossPriceTo',
			to === null ? null : toUnitPrice(to),
		);
	}

	/** Sort by a field, e.g. `name`, `code` or `netPrice`. */
	orderBy(field: string, ascending = true): this {
		return this.sort(field, ascending);
	}
}
