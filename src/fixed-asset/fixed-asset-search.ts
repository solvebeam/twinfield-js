import { parseIsoDate } from '../dates.js';
import { toGuid } from '../guid.js';
import { type PeriodInput, toPeriod } from '../period/period.js';
import { RestSearch } from '../rest/rest-search.js';
import { toAmount } from '../values.js';
import type {
	FixedAssetClassSummary,
	FixedAssetGroupSummary,
	FixedAssetRegime,
	FixedAssetStatus,
	FixedAssetSummary,
} from './fixed-asset.js';

/** Searches the fixed assets; created by `fixedAssets.search()`. */
export class FixedAssetSearch extends RestSearch<FixedAssetSummary> {
	/** On code and description, e.g. `60*`. */
	pattern(pattern: string): this {
		return this.with('searchPattern', pattern);
	}

	/** Only assets with this status; `inactiveAnyReason` for all inactive ones. */
	status(status: FixedAssetStatus): this {
		return this.with('status', status);
	}

	/** The values (book value, …) in this regime. */
	regime(regime: FixedAssetRegime): this {
		return this.with('regime', regime);
	}

	inClass(classId: string): this {
		return this.with('classId', toGuid(classId, 'Class ID'));
	}

	inGroup(groupId: string): this {
		return this.with('groupId', toGuid(groupId, 'Group ID'));
	}

	atLocation(locationId: string): this {
		return this.with('locationId', toGuid(locationId, 'Location ID'));
	}

	ofType(typeId: string): this {
		return this.with('typeId', toGuid(typeId, 'Type ID'));
	}

	taxReason(taxReason: string): this {
		return this.with('taxReason', taxReason);
	}

	/** Class, group and location as they were in this period (time-related filters), e.g. `asOf('2026/06')`. */
	asOf(period: PeriodInput): this {
		const { year, number } = toPeriod(period);

		return this.with('timeRelatedFiltersYear', year).with('timeRelatedFiltersPeriodNumber', number);
	}

	/** First used from and to these dates (`yyyy-mm-dd`, both inclusive); `null` for no limit. */
	firstUsedBetween(from: string | null, to: string | null): this {
		return this.with('firstUseFrom', date(from, 'From')).with('firstUseTo', date(to, 'To'));
	}

	/** Invested from and to these dates (`yyyy-mm-dd`, both inclusive); `null` for no limit. */
	investedBetween(from: string | null, to: string | null): this {
		return this.with('investmentFrom', date(from, 'From')).with('investmentTo', date(to, 'To'));
	}

	/** Amounts such as `'1000.00'`; `null` for no limit. */
	amountBetween(from: string | null, to: string | null): this {
		return this.with('amountFrom', from === null ? null : toAmount(from)).with(
			'amountTo',
			to === null ? null : toAmount(to),
		);
	}

	/** Sort by a field of the summary, e.g. `code` or `description`. */
	orderBy(field: string, ascending = true): this {
		return this.sort(field, ascending);
	}
}

/** Searches the fixed asset classes; created by `fixedAssets.classes()`. */
export class FixedAssetClassSearch extends RestSearch<FixedAssetClassSummary> {
	pattern(pattern: string): this {
		return this.with('searchPattern', pattern);
	}

	orderBy(field: string, ascending = true): this {
		return this.sort(field, ascending);
	}
}

/** The fixed asset groups; created by `fixedAssets.groups()`. */
export class FixedAssetGroupSearch extends RestSearch<FixedAssetGroupSummary> {}

function date(value: string | null, what: string): string | null {
	if (value !== null && parseIsoDate(value) === undefined) {
		throw new TypeError(`${what} must be a date yyyy-mm-dd, "${value}" given.`);
	}

	return value;
}
