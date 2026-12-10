import { toDateTime } from '../dates.js';
import { UnexpectedResponseError } from '../errors.js';
import type { CodeNameSummary } from '../finder/code-name-summary.js';
import type { CompanyReference, Organisation } from '../organisation.js';
import type { XmlReader } from '../process-xml/xml-reader.js';
import { element, elementWithAttributes, type XmlFragment } from '../soap/envelope.js';
import { checkCode } from '../values.js';

/** Status of a currency (`currency/@status`). */
export type CurrencyStatus = 'active' | 'deleted';

const CURRENCY_STATUSES: readonly CurrencyStatus[] = ['active', 'deleted'];

/** The exchange rate of a currency from a start date on, until the start date of the next rate. */
export interface CurrencyRate {
	/** First day the rate applies, `yyyy-mm-dd`. */
	readonly startDate: string;
	/** Without leading or trailing zeros, e.g. `'1.085'`: equal rates have equal strings. */
	readonly rate: string;
}

/**
 * A currency of the company with its exchange rates.
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/currencies/
 */
export interface Currency {
	readonly company: CompanyReference;
	/** E.g. `USD`. */
	readonly code: string;
	readonly name: string;
	/** E.g. `$`; `null` when not set. */
	readonly shortName: string | null;
	readonly status: CurrencyStatus;
	/** Oldest first; at most one per start date. */
	readonly rates: readonly CurrencyRate[];
}

/** A currency in search results: code and name. `get()` gives the short name and rates. */
export type CurrencySummary = CodeNameSummary;

/** A rate to save, or with `status: 'deleted'` to delete. */
export interface CurrencyRateInput {
	/** `yyyy-mm-dd`; a time is ignored. */
	readonly startDate: string;
	/** Positive, with a dot, e.g. `'1.0850'`. Needed unless the rate is deleted. */
	readonly rate?: string | undefined;
	readonly status?: 'deleted' | undefined;
}

/**
 * A currency to create or save. A later rate with the same start date replaces an earlier one. For an existing
 * currency, start from `currencyInput(currency)`: it has all current rates, so the save sends them again.
 */
export interface CurrencyInput {
	/** A-Z, 0-9, `_`, `-` or `+`, e.g. `USD`. */
	readonly code: string;
	readonly name: string;
	/** `null` or `''` clears it. */
	readonly shortName?: string | null | undefined;
	readonly rates?: readonly CurrencyRateInput[] | undefined;
}

/** Changes to a currency: leave a field out to keep it. The rates you leave out are kept. */
export interface CurrencyChanges {
	readonly name?: string | undefined;
	/** `null` or `''` clears it. */
	readonly shortName?: string | null | undefined;
	/** Rates to add, or to replace the rate with the same start date. */
	readonly rates?: readonly { readonly startDate: string; readonly rate: string }[] | undefined;
	/** Start dates of the rates to delete. */
	readonly removeRates?: readonly string[] | undefined;
}

/**
 * An exchange rate without leading or trailing zeros: `'1.0850'` → `'1.085'`, `'12.000'` → `'12'`.
 *
 * @throws TypeError For anything but a positive decimal with a dot, such as `'1,08'`, `'1e3'`, `'0'` or `'-1'`.
 */
export function toExchangeRate(rate: string): string {
	const match = /^(\d+)(?:\.(\d+))?$/.exec(rate);

	if (match === null) {
		throw new TypeError(`"${rate}" is not an exchange rate: use a positive string with a dot, e.g. "1.0850".`);
	}

	const whole = match[1]?.replace(/^0+/, '') || '0';
	const fraction = match[2]?.replace(/0+$/, '') ?? '';
	const value = fraction === '' ? whole : `${whole}.${fraction}`;

	if (value === '0') {
		throw new TypeError(`Exchange rate must be more than 0, "${rate}" given.`);
	}

	return value;
}

/**
 * The rate that applies on a date (`yyyy-mm-dd`, a time is ignored): the one with the latest start date on or
 * before it. `undefined` before the first rate or without rates.
 */
export function currencyRateOn(currency: Currency, date: string): CurrencyRate | undefined {
	const day = startDate(date, 'Date');

	let found: CurrencyRate | undefined;

	for (const rate of currency.rates) {
		if (rate.startDate > day) {
			break;
		}

		found = rate;
	}

	return found;
}

/** The rate with the latest start date, or `undefined` without rates. */
export function latestCurrencyRate(currency: Currency): CurrencyRate | undefined {
	return currency.rates.at(-1);
}

/** The input with all values and rates of a currency, to change and `save()` (PHP's `edit()`). */
export function currencyInput(currency: Currency): CurrencyInput {
	return {
		code: currency.code,
		name: currency.name,
		shortName: currency.shortName,
		rates: currency.rates.map((rate) => ({ startDate: rate.startDate, rate: rate.rate })),
	};
}

/** @internal The currency with the changes; a removed rate is sent with its current value. */
export function mergeCurrency(current: Currency, changes: CurrencyChanges): CurrencyInput {
	const rates = new Map<string, CurrencyRateInput>(current.rates.map((rate) => [rate.startDate, rate]));

	for (const rate of changes.rates ?? []) {
		const date = startDate(rate.startDate, 'Rate start date');

		rates.set(date, { startDate: date, rate: rate.rate });
	}

	for (const removed of changes.removeRates ?? []) {
		const date = startDate(removed, 'Rate start date');

		rates.set(date, { startDate: date, rate: rates.get(date)?.rate, status: 'deleted' });
	}

	return {
		code: current.code,
		name: changes.name ?? current.name,
		shortName: changes.shortName === undefined ? current.shortName : changes.shortName,
		rates: [...rates.values()],
	};
}

/**
 * @internal The `<currency>` request to save a currency in a company: the rates oldest first, then the deleted
 * rates oldest first.
 *
 * @throws TypeError For an invalid code, an empty name, an invalid date or rate.
 */
export function currencyXml(currency: CurrencyInput, company: string): XmlFragment {
	checkCode(currency.code);

	if (currency.name === '') {
		throw new TypeError('Currency name must not be empty.');
	}

	const rates = new Map<string, CurrencyRateInput>();

	for (const rate of currency.rates ?? []) {
		const date = startDate(rate.startDate, 'Rate start date');

		if (rate.status !== 'deleted' && rate.rate === undefined) {
			throw new TypeError(`Rate of currency ${currency.code} on ${date} needs a rate.`);
		}

		rates.set(date, { ...rate, startDate: date });
	}

	const sorted = [...rates.values()].sort((a, b) => a.startDate.localeCompare(b.startDate));
	const rateXml = (rate: CurrencyRateInput): XmlFragment =>
		elementWithAttributes(
			'rate',
			{ status: rate.status },
			element('startdate', rate.startDate.replaceAll('-', '')),
			rate.rate === undefined ? undefined : element('rate', toExchangeRate(rate.rate)),
		);

	return element(
		'currency',
		element('office', company),
		element('code', currency.code),
		element('name', currency.name),
		element('shortname', currency.shortName ?? ''),
		sorted.length === 0
			? undefined
			: element(
					'rates',
					...sorted.filter((rate) => rate.status !== 'deleted').map(rateXml),
					...sorted.filter((rate) => rate.status === 'deleted').map(rateXml),
				),
	);
}

/** @internal The `<currency>` of a response; Twinfield may wrap it in `<currencies>`, as in its documentation. */
export function currencyElement(root: XmlReader, rootName: string): XmlReader {
	if (rootName === 'currency') {
		return root;
	}

	if (rootName !== 'currencies') {
		throw new UnexpectedResponseError(`Expected <currency>, got <${rootName}>.`);
	}

	const currencies = root.list('currency');
	const [currency] = currencies;

	if (currency === undefined || currencies.length !== 1) {
		throw new UnexpectedResponseError(`Expected one <currency> in <currencies>, got ${currencies.length}.`);
	}

	return currency;
}

/** @internal */
export function currencyFromXml(currency: XmlReader, organisation: Organisation): Currency {
	const code = currency.string('code');
	// A currency without rates, such as the base currency, may leave out <rates>.
	const rates = (currency.nullableChild('rates')?.list('rate') ?? [])
		.map(currencyRateFromXml)
		.sort((a, b) => a.startDate.localeCompare(b.startDate));
	const duplicates = [
		...new Set(rates.filter((rate, index) => rates[index - 1]?.startDate === rate.startDate).map((r) => r.startDate)),
	];

	if (duplicates.length > 0) {
		throw new UnexpectedResponseError(`Currency ${code} has more than one rate on ${duplicates.join(', ')}.`);
	}

	return {
		company: { organisation, code: currency.string('office') },
		code,
		name: currency.string('name'),
		shortName: currency.nullableString('shortname'),
		status: currency.enumAttribute('status', CURRENCY_STATUSES),
		rates,
	};
}

/** @internal The status of a `<currency>` response. */
export function currencyStatusFromXml(currency: XmlReader): CurrencyStatus {
	return currency.enumAttribute('status', CURRENCY_STATUSES);
}

function currencyRateFromXml(rate: XmlReader): CurrencyRate {
	const startDate = rate.nullableDate('startdate');

	if (startDate === null) {
		throw rate.child('startdate').invalid('a date yyyymmdd');
	}

	try {
		return { startDate, rate: toExchangeRate(rate.string('rate')) };
	} catch (error) {
		if (error instanceof TypeError) {
			throw rate.child('rate').invalid('a positive exchange rate, e.g. 1.0850');
		}

		throw error;
	}
}

function startDate(value: string, what: string): string {
	return toDateTime(value, what).slice(0, 10);
}
