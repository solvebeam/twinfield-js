import { toDateTime } from '../dates.js';
import { UnexpectedResponseError } from '../errors.js';
import type { CodeNameSummary } from '../finder/code-name-summary.js';
import type { NamedReference } from '../office/office.js';
import type { CompanyReference } from '../organisation.js';
import type { XmlReader } from '../process-xml/xml-reader.js';
import { element, type XmlFragment } from '../soap/envelope.js';
import { amountToCents, centsToAmount, checkCode, checkMaxLength } from '../values.js';
import type { VatCodeType } from './vat-code-reference.js';

/** Status of a VAT code or one of its percentages. Twinfield hides a VAT code instead of deleting it when it is in use. */
export type VatCodeStatus = 'active' | 'deleted' | 'hidden';

/** `vat` for a line with the VAT amount, `detail` for a line with the base amount (turnover). */
export type VatAccountLineType = 'vat' | 'detail';

/** A VAT group: the box of the VAT return, with its country. */
export interface VatGroup {
	/** E.g. `NL`. */
	readonly country: NamedReference;
	/** E.g. `NL1A`. */
	readonly group: NamedReference;
}

/** A line of a VAT percentage: on which account the VAT is posted, and which share of it. */
export interface VatAccount {
	/** Line id, unique within the percentage; Twinfield numbers the lines. */
	readonly id: number;
	readonly lineType: VatAccountLineType;
	/** General ledger account (`dim1`) the VAT is posted on, with its name. */
	readonly generalLedgerAccount: NamedReference;
	/** `null` when the line has no VAT group. */
	readonly vatGroup: VatGroup | null;
	/** Share of the VAT posted on this account, e.g. `'100'`; negative for reverse charge, -100 to 100. */
	readonly share: string;
}

/** The rate of a VAT code from a date on. The percentage with the latest date on or before a date applies. */
export interface VatPercentage {
	/** First day the percentage applies, `yyyy-mm-dd`. */
	readonly from: string;
	/** The VAT rate, 0 to 100, without trailing zeros, e.g. `'21'` or `'5.5'`. */
	readonly percentage: string;
	readonly name: string;
	/** `null` when not set. */
	readonly shortName: string | null;
	readonly status: VatCodeStatus;
	readonly inUse: boolean;
	/** `yyyy-mm-ddThh:mm:ss` in the local time of Twinfield. */
	readonly created: string;
	/** Code of the user who added the percentage. */
	readonly createdBy: string;
	/** Account for VAT on payment discount; `null` when not set, as in all companies we know. */
	readonly discountAccount: NamedReference | null;
	/** Account for written off VAT; `null` when not set, as in all companies we know. */
	readonly writeOffAccount: NamedReference | null;
	/** At least one. */
	readonly accounts: readonly VatAccount[];
}

/**
 * A VAT code with its percentages over time.
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/vat/
 */
export interface VatCode {
	/** The company of the request: the response has no office. */
	readonly company: CompanyReference;
	readonly code: string;
	readonly name: string;
	/** `null` when not set. */
	readonly shortName: string | null;
	readonly type: VatCodeType;
	readonly status: VatCodeStatus;
	/** GUID of the VAT code. */
	readonly uid: string;
	/** `yyyy-mm-ddThh:mm:ss` in the local time of Twinfield. */
	readonly created: string;
	/** `yyyy-mm-ddThh:mm:ss` in the local time of Twinfield. */
	readonly modified: string;
	/** Number of times the VAT code was changed. */
	readonly touched: number;
	/** Code of the user who changed the VAT code last. */
	readonly modifiedBy: string;
	/** At least one, oldest first. */
	readonly percentages: readonly VatPercentage[];
}

/** A VAT code in search results: code and name. Use `get()` for the percentages. */
export type VatCodeSummary = CodeNameSummary;

/** A line of a percentage to save. */
export interface VatAccountInput {
	/** Code of the general ledger account, e.g. `1530`. */
	readonly generalLedgerAccount: string;
	/** Default `vat`. */
	readonly lineType?: VatAccountLineType | undefined;
	/** Share of the VAT, -100 to 100; default `'100'`. */
	readonly share?: string | undefined;
	/** The box of the VAT return, e.g. `{ country: 'NL', group: 'NL1A' }`; leave out for none. */
	readonly vatGroup?: { readonly country: string; readonly group: string } | null | undefined;
}

/** A percentage of a VAT code to save. */
export interface VatPercentageInput {
	/** First day the percentage applies, `yyyy-mm-dd`. */
	readonly from: string;
	/** 0 to 100 with at most 9 decimals, e.g. `'21'` or `'5.5'`. */
	readonly percentage: string;
	/** Default the name of the VAT code. */
	readonly name?: string | null | undefined;
	readonly shortName?: string | null | undefined;
	/** At least one. */
	readonly accounts: readonly VatAccountInput[];
}

/**
 * A VAT code to create or save. Twinfield replaces the percentages with the ones you send, so send all of them:
 * `vatCodeInput(vatCode)` gives the input of a VAT code you read.
 */
export interface VatCodeInput {
	/** E.g. `VH`. */
	readonly code: string;
	/** At most 40 characters. */
	readonly name: string;
	/** At most 20 characters. */
	readonly shortName?: string | null | undefined;
	readonly type: VatCodeType;
	/** At least one; any order, each date once. */
	readonly percentages: readonly VatPercentageInput[];
}

/** Changes to a VAT code for `update()`. A value you leave out keeps its current value; `percentages` replaces all. */
export type VatCodeChanges = { readonly [K in Exclude<keyof VatCodeInput, 'code'>]?: VatCodeInput[K] };

/** A new percentage for {@link withNewVatPercentage}. */
export interface NewVatPercentage {
	/** First day, `yyyy-mm-dd`. */
	readonly from: string;
	readonly percentage: string;
	/** Default the name of the previous percentage. */
	readonly name?: string | undefined;
	/** Default the short name of the previous percentage. */
	readonly shortName?: string | null | undefined;
}

const STATUSES = ['active', 'deleted', 'hide'] as const;

const MAX_DECIMALS = 9;

/**
 * A percentage without trailing zeros: `'21.000000000'` → `'21'`, `'-0.0'` → `'0'`, `'5.50'` → `'5.5'`. At most 9
 * decimals, no exponent, no plus sign.
 *
 * @throws TypeError For anything else.
 */
export function toPercentage(value: string): string {
	const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value);
	const [, sign = '', whole = '', fraction = ''] = match ?? [];

	if (match === null || fraction.length > MAX_DECIMALS) {
		throw new TypeError(`"${value}" is not a percentage: use digits with at most ${MAX_DECIMALS} decimals.`);
	}

	const integer = whole.replace(/^0+(?=\d)/, '');
	const decimals = fraction.replace(/0+$/, '');
	const text = decimals === '' ? integer : `${integer}.${decimals}`;

	return text === '0' ? '0' : `${sign}${text}`;
}

/**
 * The percentage of an amount, rounded half away from zero to cents: 21% of `'10.05'` gives `'2.11'`. Exact, also
 * for large amounts. Twinfield calculates VAT per line, so the sum of the lines may differ a cent from the VAT on the
 * total.
 */
export function applyPercentage(percentage: string, amount: string): string {
	const [whole = '', fraction = ''] = toPercentage(percentage).split('.');
	const scaled = BigInt(`${whole}${fraction.padEnd(MAX_DECIMALS, '0')}`);
	const product = amountToCents(amount) * scaled;
	const divisor = 100n * 10n ** BigInt(MAX_DECIMALS);
	let cents: bigint = product / divisor;
	const remainder = product % divisor;

	if (2n * (remainder < 0n ? -remainder : remainder) >= divisor) {
		const step: bigint = product < 0n ? -1n : 1n;

		cents += step;
	}

	return centsToAmount(cents);
}

/** The percentage that applies on a date (`yyyy-mm-dd` or with time), or `undefined` before the first one. */
export function vatPercentageOn<T extends { readonly from: string }>(
	vatCode: { readonly percentages: readonly T[] },
	date: string,
): T | undefined {
	const day = toDateTime(date, 'Date').slice(0, 10);

	return vatCode.percentages.filter((percentage) => percentage.from <= day).at(-1);
}

/** The percentage with the latest date, also when it is in the future. */
export function latestVatPercentage(vatCode: VatCode): VatPercentage {
	const latest = vatCode.percentages.at(-1);

	if (latest === undefined) {
		throw new UnexpectedResponseError(`VAT code ${vatCode.code} has no percentages.`);
	}

	return latest;
}

/**
 * The VAT on an amount without VAT on a date, with the percentage of that date: see {@link applyPercentage}.
 *
 * @throws RangeError When the date is before the first percentage.
 */
export function vatOn(vatCode: VatCode, amount: string, date: string): string {
	const percentage = vatPercentageOn(vatCode, date);

	if (percentage === undefined) {
		throw new RangeError(
			`VAT code ${vatCode.code} has no percentage on ${date.slice(0, 10)}: the first is from ${vatCode.percentages[0]?.from}.`,
		);
	}

	return applyPercentage(percentage.percentage, amount);
}

/** The input with all values of a VAT code you read, to change and save. */
export function vatCodeInput(vatCode: VatCode): VatCodeInput {
	return {
		code: vatCode.code,
		name: vatCode.name,
		shortName: vatCode.shortName,
		type: vatCode.type,
		percentages: vatCode.percentages.map((percentage) => ({
			from: percentage.from,
			percentage: percentage.percentage,
			name: percentage.name,
			shortName: percentage.shortName,
			accounts: percentage.accounts.map((account) => ({
				generalLedgerAccount: account.generalLedgerAccount.code,
				lineType: account.lineType,
				share: account.share,
				vatGroup:
					account.vatGroup === null
						? null
						: { country: account.vatGroup.country.code, group: account.vatGroup.group.code },
			})),
		})),
	};
}

/**
 * The input with a new percentage, e.g. a new rate from 1 January. The accounts, and the names you leave out, are
 * copied from the percentage before the date; a percentage on the same date is replaced.
 *
 * @throws RangeError When there is no percentage before the date to copy from.
 */
export function withNewVatPercentage(input: VatCodeInput, percentage: NewVatPercentage): VatCodeInput {
	const from = toDateTime(percentage.from, 'From').slice(0, 10);
	const previous = sortedPercentages(input)
		.filter((line) => line.from < from)
		.at(-1);

	if (previous === undefined) {
		throw new RangeError(
			`VAT code ${input.code} has no percentage before ${from} to copy the accounts from: add it to percentages.`,
		);
	}

	const added: VatPercentageInput = {
		from,
		percentage: percentage.percentage,
		name: percentage.name ?? previous.name,
		shortName: percentage.shortName === undefined ? previous.shortName : percentage.shortName,
		accounts: previous.accounts,
	};

	return {
		...input,
		percentages: [...input.percentages.filter((line) => line.from !== from), added],
	};
}

/**
 * The input with the changes.
 *
 * @internal
 */
export function mergeVatCode(current: VatCode, changes: VatCodeChanges): VatCodeInput {
	const input = vatCodeInput(current);

	return {
		code: input.code,
		name: changes.name ?? input.name,
		shortName: changes.shortName === undefined ? input.shortName : changes.shortName,
		type: changes.type ?? input.type,
		percentages: changes.percentages ?? input.percentages,
	};
}

function sortedPercentages(input: VatCodeInput): VatPercentageInput[] {
	return [...input.percentages].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
}

/**
 * The `<vat>` request to save a VAT code in a company. Percentages are sent oldest first.
 *
 * @throws TypeError When a value is invalid, e.g. no percentages, a date twice or a percentage without accounts.
 * @throws RangeError When a rate is not 0 to 100, or a share not -100 to 100.
 * @internal
 */
export function vatCodeXml(vatCode: VatCodeInput, company: string): XmlFragment {
	checkCode(vatCode.code);

	if (vatCode.name === '') {
		throw new TypeError('VAT code name must not be empty.');
	}

	checkMaxLength('VAT code name', vatCode.name, 40);
	checkMaxLength('VAT code short name', vatCode.shortName ?? '', 20);

	if (vatCode.percentages.length === 0) {
		throw new TypeError(`VAT code ${vatCode.code} needs at least one percentage.`);
	}

	const percentages = vatCode.percentages.map((line) => ({
		...line,
		from: toDateTime(line.from, 'Percentage from').slice(0, 10),
	}));
	const dates = percentages.map((line) => line.from);
	const twice = dates.find((date, index) => dates.indexOf(date) !== index);

	if (twice !== undefined) {
		throw new TypeError(`VAT code ${vatCode.code} has two percentages from ${twice}.`);
	}

	return element(
		'vat',
		element('office', company),
		element('code', vatCode.code),
		element('name', vatCode.name),
		element('shortname', vatCode.shortName ?? ''),
		element('type', vatCode.type),
		element(
			'percentages',
			...sortedPercentages({ ...vatCode, percentages }).map((line) => percentageXml(vatCode, line)),
		),
	);
}

function percentageXml(vatCode: VatCodeInput, line: VatPercentageInput): XmlFragment {
	if (line.accounts.length === 0) {
		throw new TypeError(`VAT code ${vatCode.code}: the percentage from ${line.from} needs at least one account.`);
	}

	const name = line.name ?? vatCode.name;

	checkMaxLength('VAT percentage name', name, 40);
	checkMaxLength('VAT percentage short name', line.shortName ?? '', 20);

	return element(
		'percentage',
		element('date', line.from.replaceAll('-', '')),
		element('percentage', checkRate(toPercentage(line.percentage))),
		element('name', name),
		element('shortname', line.shortName ?? ''),
		element('accounts', ...line.accounts.map(accountXml)),
	);
}

function accountXml(account: VatAccountInput): XmlFragment {
	checkCode(account.generalLedgerAccount);

	const group = account.vatGroup ?? null;

	if (group !== null && (group.country === '' || group.group === '')) {
		throw new TypeError('A VAT group needs both a country and a group code.');
	}

	return element(
		'account',
		element('dim1', account.generalLedgerAccount),
		group === null ? undefined : element('groupcountry', group.country),
		group === null ? undefined : element('group', group.group),
		element('percentage', checkShare(toPercentage(account.share ?? '100'))),
		element('linetype', account.lineType ?? 'vat'),
	);
}

function checkRate(percentage: string): string {
	if (Number(percentage) < 0 || Number(percentage) > 100) {
		throw new RangeError(`A VAT percentage must be 0 to 100, ${percentage} given.`);
	}

	return percentage;
}

function checkShare(share: string): string {
	if (Math.abs(Number(share)) > 100) {
		throw new RangeError(`A VAT account share must be -100 to 100 percent, ${share} given.`);
	}

	return share;
}

/**
 * From the `<vat>` element of a read response.
 *
 * @internal
 */
export function vatCodeFromXml(vat: XmlReader, company: CompanyReference): VatCode {
	const code = vat.string('code');
	const percentages = vat.child('percentages').list('percentage').map(percentageFromXml);

	if (percentages.length === 0) {
		throw new UnexpectedResponseError(`VAT code ${code} must have at least one percentage.`);
	}

	percentages.sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));

	percentages.forEach((percentage, index) => {
		if (index > 0 && percentages[index - 1]?.from === percentage.from) {
			throw new UnexpectedResponseError(`VAT code ${code} has two percentages from ${percentage.from}.`);
		}
	});

	const touched = vat.int('touched');

	if (touched < 0) {
		throw vat.child('touched').invalid('0 or more');
	}

	return {
		company,
		code,
		name: vat.string('name'),
		shortName: vat.nullableString('shortname'),
		type: vat.enum('type', ['purchase', 'sales']),
		status: status(vat),
		uid: vat.string('uid'),
		created: vat.dateTime('created'),
		modified: vat.dateTime('modified'),
		touched,
		modifiedBy: vat.string('user'),
		percentages,
	};
}

function status(reader: XmlReader): VatCodeStatus {
	const value = reader.enumAttribute('status', STATUSES);

	return value === 'hide' ? 'hidden' : value;
}

function percentageFromXml(line: XmlReader): VatPercentage {
	const from = line.nullableDate('date');

	if (from === null) {
		throw line.child('date').invalid('a date yyyymmdd');
	}

	const percentage = percentageValue(line.child('percentage'), 'a percentage, e.g. 21.000000000');

	if (Number(percentage) < 0 || Number(percentage) > 100) {
		throw new UnexpectedResponseError(`${line.path}/percentage must be 0 to 100, ${percentage} given.`);
	}

	const accounts = line.child('accounts').list('account').map(accountFromXml);

	if (accounts.length === 0) {
		throw new UnexpectedResponseError(`${line.path}: VAT percentage from ${from} must have at least one account.`);
	}

	// Left out by older responses; empty when not set.
	const discountAccount = line.nullableChild('discountaccount');
	const writeOffAccount = line.nullableChild('writeoffaccount');

	return {
		from,
		percentage,
		name: line.string('name'),
		shortName: line.nullableString('shortname'),
		status: status(line),
		inUse: line.boolAttribute('inuse'),
		created: line.dateTime('created'),
		createdBy: line.string('user'),
		discountAccount: discountAccount === null ? null : nullableNamedReference(discountAccount),
		writeOffAccount: writeOffAccount === null ? null : nullableNamedReference(writeOffAccount),
		accounts,
	};
}

function accountFromXml(account: XmlReader): VatAccount {
	const share = percentageValue(account.child('percentage'), 'a percentage, e.g. 100.0');

	if (Math.abs(Number(share)) > 100) {
		throw new UnexpectedResponseError(`${account.path}/percentage must be -100 to 100 percent, ${share} given.`);
	}

	const generalLedgerAccount = nullableNamedReference(account.child('dim1'));

	if (generalLedgerAccount === null) {
		throw account.child('dim1').invalid('a general ledger account');
	}

	// Empty (<groupcountry />, <group />) when the line has no VAT group.
	const country = nullableNamedReference(account.child('groupcountry'));
	const group = nullableNamedReference(account.child('group'));

	if ((country === null) !== (group === null)) {
		throw new UnexpectedResponseError(`${account.path}: A VAT group needs both a country and a group code.`);
	}

	return {
		id: account.intAttribute('id'),
		lineType: account.enum('linetype', ['vat', 'detail']),
		generalLedgerAccount,
		vatGroup: country === null || group === null ? null : { country, group },
		share,
	};
}

function percentageValue(element: XmlReader, expected: string): string {
	try {
		return toPercentage(element.text());
	} catch {
		throw element.invalid(expected);
	}
}

/** `<group name="…" shortname="…">NL1A</group>`; `null` for an empty element. */
function nullableNamedReference(element: XmlReader): NamedReference | null {
	const code = element.text();

	if (code === '') {
		return null;
	}

	const name = element.hasAttribute('name') ? element.attribute('name') : '';
	const shortName = element.hasAttribute('shortname') ? element.attribute('shortname') : '';

	return { code, name: name === '' ? null : name, shortName: shortName === '' ? null : shortName };
}
