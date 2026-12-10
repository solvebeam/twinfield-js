import { toDateTime } from '../dates.js';
import { UnexpectedResponseError } from '../errors.js';
import type { CodeNameSummary } from '../finder/code-name-summary.js';
import type { CompanyReference } from '../organisation.js';
import type { XmlReader } from '../process-xml/xml-reader.js';
import { element, elementWithAttributes, type XmlFragment } from '../soap/envelope.js';
import { checkCode, checkMaxLength, toUnitPrice } from '../values.js';

/** What a rate is for (`projectrate/type`): hours in a timesheet, or quantities such as kilometres. */
export type RateType = 'time' | 'quantity';

/** Status of a rate or of one of its prices. Twinfield hides a rate instead of deleting it when it is in use. */
export type RateStatus = 'active' | 'deleted' | 'hidden';

const RATE_TYPES: readonly RateType[] = ['time', 'quantity'];

/** End date Twinfield uses for a price without end date. */
const OPEN_END = '29991231';

/** The prices of a rate in a date range (a `<ratechange>` line). */
export interface RatePrice {
	/** Line ID, unique within the rate: saving it changes this line instead of adding one. */
	readonly id: number;
	readonly status: RateStatus;
	/** First day the price applies, `yyyy-mm-dd`. */
	readonly from: string;
	/** Last day the price applies; `null` without end (Twinfield: 2999-12-31). */
	readonly until: string | null;
	/** Internal rate: the cost price per unit, with four decimals, e.g. `'55.0000'`. */
	readonly internal: string;
	/** External rate: the selling price per unit, with four decimals. */
	readonly external: string;
}

/**
 * A rate of Twinfield Time & Expenses: the price of an hour or of a quantity such as a kilometre, per date range.
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/rates/
 */
export interface Rate {
	readonly company: CompanyReference;
	readonly code: string;
	readonly name: string;
	/** `null` when not set. */
	readonly shortName: string | null;
	readonly status: RateStatus;
	/** Whether activities, projects or timesheets use the rate. Deleting it then hides it. */
	readonly inUse: boolean;
	readonly type: RateType;
	/** Number of units the price is for, e.g. `1` for a price per hour or kilometre. */
	readonly unit: number;
	/** E.g. `EUR`. */
	readonly currency: string;
	/** `yyyy-mm-ddThh:mm:ss` in the local time of Twinfield. */
	readonly created: string;
	readonly modified: string;
	/** Number of times the rate was changed. */
	readonly touched: number;
	/** Code of the user who changed the rate last. */
	readonly modifiedBy: string;
	/** Oldest first, without overlapping dates; at least one. */
	readonly prices: readonly RatePrice[];
}

/** A rate in search results: code and name. `get()` gives the type, unit and prices. */
export type RateSummary = CodeNameSummary;

/** Prices of a rate to save, or with `status: 'deleted'` and the line ID to delete. */
export interface RatePriceInput {
	/** Line ID of a saved price; leave out for a new price. */
	readonly id?: number | undefined;
	/** `yyyy-mm-dd`; a time is ignored. */
	readonly from: string;
	/** Last day; leave out or `null` for no end date. */
	readonly until?: string | null | undefined;
	/** Cost price per unit, at most four decimals, e.g. `'55'`. */
	readonly internal: string;
	/** Selling price per unit, at most four decimals. */
	readonly external: string;
	readonly status?: 'deleted' | undefined;
}

/**
 * A rate to create or save. A later price with the same start date replaces an earlier one. For an existing rate,
 * start from `rateInput(rate)`: it has all current prices with their line ID, so saving changes those lines
 * instead of adding them again.
 */
export interface RateInput {
	/** A-Z, 0-9, `_`, `-` or `+`, e.g. `CONSULT`. */
	readonly code: string;
	/** At most 40 characters. */
	readonly name: string;
	readonly type: RateType;
	/** At most 20 characters; `null` or `''` clears it. */
	readonly shortName?: string | null | undefined;
	/** Number of units the prices are for: `1` (default) per hour or kilometre, `8` per 8 hours. */
	readonly unit?: number | undefined;
	/** Currency code, e.g. `EUR`; not sent when left out. */
	readonly currency?: string | null | undefined;
	/** At least one that is not deleted, without overlapping dates. */
	readonly prices: readonly RatePriceInput[];
}

/** New prices from a date on: the usual way to change a rate. */
export interface NewRatePrice {
	/** `yyyy-mm-dd`. */
	readonly from: string;
	readonly internal: string;
	readonly external: string;
}

/** Changes to a rate: leave a field out to keep it. The prices you leave out are kept. */
export interface RateChanges {
	readonly name?: string | undefined;
	readonly shortName?: string | null | undefined;
	readonly type?: RateType | undefined;
	readonly unit?: number | undefined;
	readonly currency?: string | undefined;
	/** Prices to add, or to replace the price with the same start date (keeping its line ID). */
	readonly prices?: readonly Omit<RatePriceInput, 'id' | 'status'>[] | undefined;
	/** New prices from a date on; the price without end date ends the day before. See `newRatePriceFrom()`. */
	readonly newPrice?: NewRatePrice | undefined;
	/** Start dates of the prices to delete. */
	readonly removePrices?: readonly string[] | undefined;
}

/** The price that applies on a date (`yyyy-mm-dd`, a time is ignored), or `undefined` when none covers it. */
export function ratePriceOn(rate: Rate, date: string): RatePrice | undefined {
	const day = toDay(date, 'Date');

	return rate.prices.find((price) => price.from <= day && (price.until === null || day <= price.until));
}

/** The price with the latest start date. */
export function latestRatePrice(rate: Rate): RatePrice {
	return rate.prices[rate.prices.length - 1] as RatePrice;
}

/** The input with all values and prices of a rate, with their line IDs, to change and `save()` (PHP's `edit()`). */
export function rateInput(rate: Rate): RateInput {
	return {
		code: rate.code,
		name: rate.name,
		type: rate.type,
		shortName: rate.shortName,
		unit: rate.unit,
		currency: rate.currency,
		prices: rate.prices.map((price) => ({
			id: price.id,
			from: price.from,
			until: price.until,
			internal: price.internal,
			external: price.external,
		})),
	};
}

/**
 * The input with new prices from a date on: the price without end date ends the day before, and the new prices
 * apply from the date without end date. On the start date of the price without end date, the new prices replace it.
 *
 * @throws TypeError When the price without end date starts after the date: add an earlier price to `prices`.
 */
export function newRatePriceFrom(rate: RateInput, price: NewRatePrice): RateInput {
	const day = toDay(price.from, 'Price start date');
	const prices = rate.prices.map((current): RatePriceInput => {
		const from = toDay(current.from, 'Price start date');

		if (current.status === 'deleted' || isSet(current.until) || from === day) {
			return current;
		}

		if (from > day) {
			throw new TypeError(`The current price starts on ${from}, after ${day}: add an earlier price to prices instead.`);
		}

		return { ...current, until: dayBefore(day) };
	});

	return { ...rate, prices: [...prices, { from: day, internal: price.internal, external: price.external }] };
}

/** @internal The rate with the changes: prices, then the new price, then the removed prices. */
export function mergeRate(current: Rate, changes: RateChanges): RateInput {
	const { prices: changed = [], newPrice, removePrices = [], ...header } = changes;
	const base = rateInput(current);
	let input: RateInput = {
		...base,
		...Object.fromEntries(Object.entries(header).filter(([, value]) => value !== undefined)),
		prices: [...base.prices, ...changed],
	};

	if (newPrice !== undefined) {
		input = newRatePriceFrom(input, newPrice);
	}

	const lines = priceLines(input);

	for (const removed of removePrices) {
		const day = toDay(removed, 'Price start date');
		const line = lines.get(day);

		if (line === undefined || line.status === 'deleted') {
			throw new TypeError(`Rate ${current.code} has no price from ${day}.`);
		}

		// A price that is not saved yet has no ID: leaving it out is enough.
		if (line.id === undefined) {
			lines.delete(day);
		} else {
			lines.set(day, { ...line, status: 'deleted' });
		}
	}

	return { ...input, prices: [...lines.values()] };
}

/**
 * @internal The `<projectrate>` request to save a rate in a company: the prices oldest first, then the deleted
 * prices.
 *
 * @throws TypeError For an invalid value, no price, overlapping prices or a price that ends before it starts.
 */
export function rateXml(rate: RateInput, company: string): XmlFragment {
	checkCode(rate.code);

	if (rate.name === '') {
		throw new TypeError('Rate name must not be empty.');
	}

	checkMaxLength('Rate name', rate.name, 40);

	if (isSet(rate.shortName)) {
		checkMaxLength('Rate short name', rate.shortName, 20);
	}

	const unit = rate.unit ?? 1;

	if (!Number.isSafeInteger(unit) || unit < 1) {
		throw new RangeError(`Rate unit must be 1 or more, ${unit} given.`);
	}

	if (isSet(rate.currency)) {
		checkCode(rate.currency);
	}

	const lines = [...priceLines(rate).values()].sort((a, b) => a.from.localeCompare(b.from));
	const active = lines.filter((line) => line.status !== 'deleted');
	const deleted = lines.filter((line) => line.status === 'deleted');

	if (active.length === 0) {
		throw new TypeError(`Rate ${rate.code} needs at least one price.`);
	}

	for (const [index, line] of active.entries()) {
		if (isSet(line.until) && line.until < line.from) {
			throw new TypeError(
				`Rate ${rate.code}: a price from ${line.from} cannot end on ${line.until}, before it starts.`,
			);
		}

		const previous = active[index - 1];

		if (previous !== undefined && (!isSet(previous.until) || previous.until >= line.from)) {
			throw new TypeError(
				`Rate ${rate.code}: the price from ${line.from} overlaps the price from ${previous.from}` +
					`${isSet(previous.until) ? '' : ' (without end date; use newPrice)'}.`,
			);
		}
	}

	for (const line of deleted) {
		if (line.id === undefined) {
			throw new TypeError(`Rate ${rate.code}: the deleted price from ${line.from} needs its line ID.`);
		}
	}

	return element(
		'projectrate',
		element('office', company),
		element('code', rate.code),
		element('name', rate.name),
		element('shortname', rate.shortName ?? ''),
		element('type', rate.type),
		element('unit', String(unit)),
		isSet(rate.currency) ? element('currency', rate.currency) : undefined,
		element('ratechanges', ...[...active, ...deleted].map(priceXml)),
	);
}

/** @internal From the `<projectrate>` of a read response. */
export function rateFromXml(rate: XmlReader, company: CompanyReference): Rate {
	const code = rate.string('code');
	const prices = rate
		.child('ratechanges')
		.list('ratechange')
		.map(ratePriceFromXml)
		.sort((a, b) => a.from.localeCompare(b.from));
	const unit = rate.int('unit');
	const touched = rate.int('touched');

	// Twinfield requires at least one price.
	if (prices.length === 0) {
		throw new UnexpectedResponseError(`${rate.path}/ratechanges has no <ratechange>.`);
	}

	if (unit < 1 || touched < 0) {
		throw new UnexpectedResponseError(
			`${rate.path}: Rate ${code} must have a unit of 1 or more and touched of 0 or more, got ${unit} and ${touched}.`,
		);
	}

	for (const [index, price] of prices.entries()) {
		const previous = prices[index - 1];

		if (previous !== undefined && (previous.until === null || previous.until >= price.from)) {
			throw new UnexpectedResponseError(
				`${rate.path}: Rate ${code} has overlapping prices from ${previous.from} and ${price.from}.`,
			);
		}
	}

	return {
		company: { organisation: company.organisation, code: rate.string('office') },
		code,
		name: rate.string('name'),
		shortName: rate.nullableString('shortname'),
		status: rateStatusFromXml(rate),
		inUse: rate.boolAttribute('inuse'),
		type: rate.enum('type', RATE_TYPES),
		unit,
		currency: rate.string('currency'),
		created: rate.dateTime('created'),
		modified: rate.dateTime('modified'),
		touched,
		modifiedBy: rate.string('user'),
		prices,
	};
}

/** @internal The status of a `<projectrate>` or `<ratechange>`. */
export function rateStatusFromXml(element: XmlReader): RateStatus {
	const status = element.enumAttribute('status', ['active', 'deleted', 'hide']);

	return status === 'hide' ? 'hidden' : status;
}

/** `@lastused` is obsolete and not read. */
function ratePriceFromXml(line: XmlReader): RatePrice {
	const id = line.intAttribute('id');
	const status = rateStatusFromXml(line);
	const from = date(line, 'begindate');
	const until = line.string('enddate') === OPEN_END ? null : date(line, 'enddate');

	if (until !== null && until < from) {
		throw new UnexpectedResponseError(`${line.path}: Rate price ${id} ends on ${until}, before it starts on ${from}.`);
	}

	return { id, status, from, until, internal: price(line, 'internalrate'), external: price(line, 'externalrate') };
}

function date(line: XmlReader, name: string): string {
	const value = line.nullableDate(name);

	if (value === null) {
		throw line.child(name).invalid('a date yyyymmdd');
	}

	return value;
}

function price(line: XmlReader, name: string): string {
	try {
		return toUnitPrice(line.string(name));
	} catch (error) {
		if (error instanceof TypeError) {
			throw line.child(name).invalid('a price of 0 or more with at most 4 decimals, e.g. 0.1500');
		}

		throw error;
	}
}

/** The prices by start date; a later price replaces an earlier one with the same start date and keeps its ID. */
function priceLines(rate: RateInput): Map<string, RatePriceInput & { readonly from: string }> {
	const lines = new Map<string, RatePriceInput>();

	for (const price of rate.prices) {
		const from = toDay(price.from, 'Price start date');
		const id = price.id ?? lines.get(from)?.id;

		lines.set(from, {
			...price,
			id,
			from,
			until: isSet(price.until) ? toDay(price.until, 'Price end date') : null,
			internal: toUnitPrice(price.internal),
			external: toUnitPrice(price.external),
		});
	}

	return lines;
}

function priceXml(price: RatePriceInput): XmlFragment {
	return elementWithAttributes(
		'ratechange',
		{ id: price.id === undefined ? undefined : String(price.id), status: price.status },
		element('begindate', price.from.replaceAll('-', '')),
		element('enddate', isSet(price.until) ? price.until.replaceAll('-', '') : OPEN_END),
		element('internalrate', price.internal),
		element('externalrate', price.external),
	);
}

function toDay(value: string, what: string): string {
	return toDateTime(value, what).slice(0, 10);
}

function dayBefore(day: string): string {
	const date = new Date(`${day}T00:00:00Z`);

	date.setUTCDate(date.getUTCDate() - 1);

	return date.toISOString().slice(0, 10);
}

function isSet(value: string | null | undefined): value is string {
	return value !== undefined && value !== null && value !== '';
}
