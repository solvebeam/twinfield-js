import type { ResultReader } from '../command-query/result-reader.js';
import type { CollectionSchema } from '../customer/customer.js';
import { parseIsoDate } from '../dates.js';
import { TwinfieldError, UnexpectedResponseError } from '../errors.js';
import type { CompanyReference } from '../organisation.js';
import { formatPeriod, type Period, type PeriodInput, periodOf, toPeriod } from '../period/period.js';
import { childElements, localName, textContent } from '../process-xml/xml-node.js';
import { element, optionalElement, type XmlContent, type XmlFragment } from '../soap/envelope.js';
import { amountToCents, centsToAmount, toAmount } from '../values.js';

/** Type of a pay run: paying suppliers (`Payment`, e.g. `SEPANLCT`) or collecting from customers (`DirectDebit`). */
export type PayRunType = 'Payment' | 'DirectDebit';

const RUN_TYPES: readonly PayRunType[] = ['Payment', 'DirectDebit'];

/**
 * Phase of a pay run, in the order a run goes through them: `Select` (invoices are selected), `Manipulate` (the run
 * is edited with `modify()`), `Authorise` (its data can no longer be changed), `Post` (posted to the in-transfer
 * ledger and matched with the invoices), `Pay` (a payment file is created) and `Finalise`.
 */
export type PayRunPhase = 'Select' | 'Manipulate' | 'Authorise' | 'Post' | 'Pay' | 'Finalise';

const PHASES: readonly PayRunPhase[] = ['Select', 'Manipulate', 'Authorise', 'Post', 'Pay', 'Finalise'];

/** Status of the current phase of a pay run; `Started` while it is processed, e.g. after `createAsync()`. */
export type PayRunStatus = 'Started' | 'Done' | 'DoneWithErrors';

const STATUSES: readonly PayRunStatus[] = ['Started', 'Done', 'DoneWithErrors'];

/**
 * How the invoices of a new pay run are summarised: `Detailed` (not), `Summarise` (per relation and currency; credit
 * invoices are not selected) or `SummariseAndDeduct` (with credit invoices deducted). Without one, Twinfield uses the
 * setting of the pay type.
 */
export type PayRunMethod = 'Detailed' | 'Summarise' | 'SummariseAndDeduct';

export type PayAndCollectMessageType = 'Error' | 'Warning' | 'Informational';

const MESSAGE_TYPES: readonly PayAndCollectMessageType[] = ['Error', 'Warning', 'Informational'];

/**
 * A message in the result of a Pay & Collect operation, e.g. why a transaction was not selected. Every operation has
 * its own message type in the WSDL, but they are the same apart from the name; only the text tells what happened.
 */
export interface PayAndCollectMessage {
	readonly type: PayAndCollectMessageType;
	/** In the language of the user. */
	readonly text: string;
	/** Always `UnknownTextualMessage` according to the documentation and the WSDL. */
	readonly code: string;
	/** Not in use according to the documentation; `null` for `<string xsi:nil="true"/>`. */
	readonly parameters: readonly (string | null)[];
}

/**
 * Version of a pay run: how often it was changed (`touched`) and when (`modified`). Every step that changes a run
 * needs the version it was last read with, and returns the new one. When someone else changed the run in between,
 * Twinfield refuses the step.
 */
export interface PayRunVersion {
	readonly touched: number;
	/**
	 * `modified` exactly as Twinfield sent it, e.g. `2026-11-10T09:16:30.157`, the local time of Twinfield. It is sent
	 * back unchanged, so no precision is lost.
	 */
	readonly modified: string;
	/** Warnings and informational messages of the step that returned this version; empty for a run that was read. */
	readonly messages: readonly PayAndCollectMessage[];
}

/** A pay run in the list of `payAndCollect.list()` (`PayOverview`), without its summaries. */
export interface PayRunOverview {
	readonly company: CompanyReference;
	/** Code of the pay type, e.g. `SEPANLCT`. */
	readonly payType: string;
	/** Number of the run, unique within the company. */
	readonly id: number;
	/** E.g. `2026-11-10T09:15:00`, the local time of Twinfield. */
	readonly created: string;
	/** Version to change the run with. */
	readonly version: PayRunVersion;
	/** Code of the user who made the last change. */
	readonly user: string;
	readonly runType: PayRunType;
	readonly phase: PayRunPhase;
	readonly status: PayRunStatus;
	/** Code of the bank (day book), e.g. `ING`. */
	readonly bank: string;
	/** `yyyy-mm-dd`. */
	readonly payDate: string;
	/** Year and period the payments are posted in. */
	readonly period: Period;
	/** Whether excluded invoices are available again right after posting. */
	readonly directRemove: boolean;
	/** Settings of the pay type, by name. */
	readonly customSettings: Readonly<Record<string, string>>;
}

/** A pay run with its summaries, from `payAndCollect.get()` or `create()`. */
export interface PayRun extends PayRunOverview {
	readonly summaries: readonly PayRunSummary[];
}

/** A payment or collection in a pay run: the invoices of one relation in one currency. */
export interface PayRunSummary {
	/** Identifier within the run; use it in a modification. */
	readonly id: number;
	/** Code of the supplier (payment run) or customer (direct debit run). */
	readonly relation: string;
	readonly relationName: string;
	/** Bank account of the relation; `null` when Twinfield leaves it out. */
	readonly relationBank: PayRunBank | null;
	/** E.g. `EUR`. */
	readonly currency: string;
	readonly currencyName: string;
	/** Payment reference, formed as set in the pay file settings. */
	readonly reference: string;
	/** `false` when the summary is excluded from the run. */
	readonly included: boolean;
	readonly details: readonly PayRunDetail[];
}

/** An invoice in a pay run summary: the transaction line that is paid or collected. */
export interface PayRunDetail {
	/** Identifier within the summary; use it in a modification. */
	readonly id: number;
	/** Day book (transaction type) code of the invoice, e.g. `INK`. */
	readonly transaction: string;
	readonly transactionName: string;
	readonly transactionNumber: number;
	readonly transactionLine: number;
	readonly invoiceNumber: string;
	/** `yyyy-mm-dd`. */
	readonly invoiceDate: string;
	/** `yyyy-mm-dd`. */
	readonly invoiceDueDate: string;
	/** Amount to pay or collect, in the currency of the summary; can be changed with `modify()`. */
	readonly value: string;
	/** The amount before it was changed. */
	readonly originalValue: string;
	/** In the base currency of the company. */
	readonly baseValue: string;
	readonly originalBaseValue: string;
	/** Not on the documentation page; in the WSDL. Can be changed with `modify()`. */
	readonly discountAmount: string;
	/** `false` when the invoice is excluded from the run. */
	readonly included: boolean;
}

/**
 * Bank account of the relation of a summary. Every field is optional: `null` when Twinfield leaves it out or empty,
 * as for a bank account with only an IBAN.
 */
export interface PayRunBank {
	/** Name of the account holder. */
	readonly ascription: string | null;
	readonly accountNumber: string | null;
	readonly iban: string | null;
	/** National code of the bank. */
	readonly nationalCode: string | null;
	/** BIC. */
	readonly internationalCode: string | null;
	readonly address: string | null;
	readonly postalCode: string | null;
	/** Not in use according to the documentation; the manual calls it the city of the bank. */
	readonly branch: string | null;
	readonly country: string | null;
}

/** Result of `payAndCollect.create()`: the new run, with the warnings and informational messages of the selection. */
export interface CreatedPayRun {
	readonly run: PayRun;
	readonly messages: readonly PayAndCollectMessage[];
}

/**
 * Result of `payAndCollect.createFiles()`: the payment files and the new version of the run. Twinfield creates more
 * than one file when a bank limits the number of transactions per file.
 */
export interface PayRunFiles {
	/** The contents of each file, e.g. SEPA XML: `new TextDecoder().decode(files[0])`. */
	readonly files: readonly Uint8Array[];
	readonly version: PayRunVersion;
}

/**
 * A new pay run: which open invoices to select, and when to pay them. Everything except `payType`, `payDate` and
 * `period` is optional: Twinfield then uses the settings of the pay type. A payment run selects purchase invoices, a
 * direct debit run sales invoices.
 *
 * @see https://developers.twinfield.com/documentation/api/miscellaneous/pay-and-collect/#createrun2
 */
export interface PayRunInput {
	/** Code of the pay type, e.g. `SEPANLCT` or `SEPANLDD` (Finder type `PAY`). */
	readonly payType: string;
	/** `yyyy-mm-dd`. */
	readonly payDate: string;
	/** Year and period the payments are posted in, e.g. `2026/11`. */
	readonly period: PeriodInput;
	readonly method?: PayRunMethod | undefined;
	/**
	 * Whether excluded invoices are available for a new run right after posting (`true`), or only after the run is
	 * finished (`false`).
	 */
	readonly directRemove?: boolean | undefined;
	/** Code of the bank (day book) the file is for, e.g. `ING`. */
	readonly bank?: string | undefined;
	/** Only invoices of these suppliers or customers, e.g. `{ from: '2000', to: '2999' }`. */
	readonly dimensions?: { readonly from: string; readonly to: string } | undefined;
	/** Only invoices that are due on or before this date, `yyyy-mm-dd`. */
	readonly maxDueDate?: string | undefined;
	/** Only the invoice with this number. */
	readonly invoiceNumber?: string | undefined;
	/** Only invoices in this currency, e.g. `EUR`, for a pay type with more currencies. */
	readonly currency?: string | undefined;
	/** Number of days a supplier still allows a discount after it expired. Default 0. */
	readonly discountDaysTolerance?: number | undefined;
	/** SEPA scheme of a direct debit run: custom setting `SEPANLDDcollectionschema`. */
	readonly collectionSchema?: CollectionSchema | undefined;
	/**
	 * Custom settings of the pay type, e.g. `{ PayCostNational: '0' }`. Twinfield refuses a value that differs from
	 * the pay type when the pay type does not allow changing it.
	 */
	readonly settings?: Readonly<Record<string, string>> | undefined;
}

/**
 * Changes to a pay run before it is authorised: exclude summaries or invoices, or pay less of an invoice. Summaries
 * and details are identified by their IDs in the run; what is left out keeps its current value.
 *
 * ```ts
 * await company.payAndCollect.modify(run, {
 *   summaries: [
 *     { id: 2, included: false },
 *     { id: 1, details: [{ id: 1, value: '50.00' }] },
 *   ],
 * });
 * ```
 *
 * @see https://developers.twinfield.com/documentation/api/miscellaneous/pay-and-collect/#modify
 */
export interface PayRunModification {
	readonly summaries: readonly PayRunSummaryModification[];
}

export interface PayRunSummaryModification {
	readonly id: number;
	readonly included?: boolean | undefined;
	readonly details?: readonly PayRunDetailModification[] | undefined;
}

export interface PayRunDetailModification {
	readonly id: number;
	readonly included?: boolean | undefined;
	/** Pay or collect only part of the invoice: not zero, and not more than the original value. */
	readonly value?: string | undefined;
	/** 0 or more. */
	readonly discountAmount?: string | undefined;
}

/**
 * Twinfield refused a Pay & Collect operation with one or more error messages, e.g. because the run is not in the
 * right phase, or was changed by someone else since it was read.
 */
export class PayAndCollectError extends TwinfieldError {
	override name = 'PayAndCollectError';

	/** The SOAP operation, e.g. `Authorize`. */
	readonly operation: string;
	/** The error messages; at least one. */
	readonly messages: readonly PayAndCollectMessage[];

	constructor(operation: string, messages: readonly PayAndCollectMessage[], options?: ErrorOptions) {
		const [first] = messages;

		if (first === undefined) {
			throw new TypeError('A Pay & Collect error needs at least one message.');
		}

		super(
			`${operation}: ${first.text}${messages.length > 1 ? ` (and ${messages.length - 1} more errors)` : ''}`,
			options,
		);
		this.operation = operation;
		this.messages = messages;
	}
}

/** The sum of the values of the included details of a summary, e.g. `'6171.00'`. */
export function payRunSummaryValue(summary: PayRunSummary): string {
	return centsToAmount(
		summary.details.filter((detail) => detail.included).reduce((sum, detail) => sum + amountToCents(detail.value), 0n),
	);
}

/** @internal */
export function payRunOverviewFromXml(run: ResultReader, company: CompanyReference): PayRunOverview {
	const office = required(run, 'Office');

	if (office !== company.code) {
		throw new UnexpectedResponseError(
			`${run.path}/Office is "${office}", expected the company of the request "${company.code}".`,
		);
	}

	return {
		company,
		payType: required(run, 'PayType'),
		id: run.int('Id'),
		created: run.dateTime('Created'),
		version: versionFromXml(run, 'Touched', 'Modified', []),
		user: required(run, 'User'),
		runType: run.enum('RunType', RUN_TYPES),
		phase: run.enum('Phase', PHASES),
		status: run.enum('Status', STATUSES),
		bank: required(run, 'Bank'),
		payDate: date(run, 'PayDate'),
		period: periodOf(run.int('Year'), run.int('Period')),
		directRemove: run.bool('DirectRemove'),
		customSettings: settingsFromXml(run, 'CustomSettings'),
	};
}

/** @internal */
export function payRunFromXml(run: ResultReader, company: CompanyReference): PayRun {
	return {
		...payRunOverviewFromXml(run, company),
		// Left out when the run has no summaries, e.g. while it is created asynchronously.
		summaries: run.nullableChild('Summaries') === null ? [] : run.list('Summaries', 'SummaryInfo').map(summaryFromXml),
	};
}

function summaryFromXml(summary: ResultReader): PayRunSummary {
	const bank = summary.nullableChild('RelationBank');

	return {
		id: summary.int('Id'),
		relation: required(summary, 'Relation'),
		relationName: required(summary, 'RelationName'),
		relationBank: bank === null ? null : bankFromXml(bank),
		currency: required(summary, 'Currency'),
		currencyName: required(summary, 'CurrencyName'),
		reference: required(summary, 'Reference'),
		included: summary.bool('Included'),
		// Left out when the summary has no details.
		details: summary.nullableChild('Details') === null ? [] : summary.list('Details', 'DetailInfo').map(detailFromXml),
	};
}

function detailFromXml(detail: ResultReader): PayRunDetail {
	return {
		id: detail.int('Id'),
		transaction: required(detail, 'Transaction'),
		transactionName: required(detail, 'TransactionName'),
		transactionNumber: detail.int('TransactionNumber'),
		transactionLine: detail.int('TransactionLine'),
		invoiceNumber: required(detail, 'InvoiceNumber'),
		invoiceDate: date(detail, 'InvoiceDate'),
		invoiceDueDate: date(detail, 'InvoiceDueDate'),
		value: detail.amount('Value'),
		originalValue: detail.amount('OriginalValue'),
		baseValue: detail.amount('BaseValue'),
		originalBaseValue: detail.amount('OriginalBaseValue'),
		discountAmount: detail.amount('DiscountAmount'),
		included: detail.bool('Included'),
	};
}

function bankFromXml(bank: ResultReader): PayRunBank {
	// minOccurs="0" in the WSDL: left out, nil and empty all mean no value.
	const optional = (name: string): string | null =>
		bank.nullableChild(name) === null ? null : bank.nullableString(name);

	return {
		ascription: optional('Ascription'),
		accountNumber: optional('AccountNumber'),
		iban: optional('Iban'),
		nationalCode: optional('NationalCode'),
		internationalCode: optional('InternationalCode'),
		address: optional('Address'),
		postalCode: optional('PostalCode'),
		branch: optional('Branch'),
		country: optional('Country'),
	};
}

/**
 * Messages of a result, e.g. `messagesFromXml(response, 'AuthorizeResult', 'MessageOfAuthoriseResult')`. The result
 * element has `minOccurs="0"`: left out means no messages.
 *
 * @internal
 */
export function messagesFromXml(response: ResultReader, result: string, itemName: string): PayAndCollectMessage[] {
	if (response.nullableChild(result) === null) {
		return [];
	}

	return response.list(result, itemName).map((message) => ({
		type: message.enum('Type', MESSAGE_TYPES),
		text: required(message, 'Text'),
		code: required(message, 'Code'),
		parameters:
			message.nullableChild('Parameters') === null
				? []
				: message.list('Parameters', 'string').map((parameter) => (parameter.isNil() ? null : parameter.text())),
	}));
}

/** `touched` and `modified`, e.g. of a `PayOverview` (`Touched`, `Modified`) or a `ModifyResponse`. @internal */
export function versionFromXml(
	element: ResultReader,
	touched: string,
	modified: string,
	messages: readonly PayAndCollectMessage[],
): PayRunVersion {
	const value = element.int(touched);

	if (value < 0) {
		throw element.child(touched).invalid('0 or more');
	}

	return { touched: value, modified: element.dateTime(modified), messages };
}

/** `CustomSettings`: an `ArrayOfArrayOfString` of `[name, value]` pairs; left out when the run has none. */
function settingsFromXml(element: ResultReader, name: string): Record<string, string> {
	if (element.nullableChild(name) === null) {
		return {};
	}

	const settings: Record<string, string> = {};

	for (const pair of element.list(name, 'ArrayOfString')) {
		const strings = childElements(pair.node).map((child) => {
			if (localName(child) !== 'string') {
				throw new UnexpectedResponseError(`${pair.path} contains <${localName(child)}>, expected <string>.`);
			}

			return textContent(child);
		});
		const [settingName, value] = strings;

		if (strings.length !== 2 || settingName === undefined || settingName === '' || value === undefined) {
			throw new UnexpectedResponseError(`${pair.path} has ${strings.length} values, expected a name and a value.`);
		}

		settings[settingName] = value;
	}

	return settings;
}

/** Text of a child element that must not be empty. */
function required(element: ResultReader, name: string): string {
	const text = element.string(name);

	if (text === '') {
		throw new UnexpectedResponseError(`${element.path}/${name} is empty.`);
	}

	return text;
}

/** An `xs:dateTime` as a date, e.g. a pay date `2026-11-12T00:00:00` → `2026-11-12`. */
function date(element: ResultReader, name: string): string {
	return element.dateTime(name).slice(0, 10);
}

/** The `<createRunRequest>` (or `<createRunAsyncRequest>`) of a new run. @internal */
export function createRunRequestXml(name: string, input: PayRunInput, office: string): XmlFragment {
	const settings: Record<string, string> = { ...input.settings };

	if (input.collectionSchema !== undefined) {
		const schema = input.collectionSchema === 'b2b' ? '1' : '0';
		const current = settings.SEPANLDDcollectionschema;

		if (current !== undefined && current !== schema) {
			throw new TypeError('collectionSchema and settings.SEPANLDDcollectionschema differ: give one of them.');
		}

		settings.SEPANLDDcollectionschema = schema;
	}

	const days = input.discountDaysTolerance ?? 0;

	if (!Number.isInteger(days) || days < 0) {
		throw new RangeError(`Discount days tolerance must be a whole number of 0 or more, ${days} given.`);
	}

	return element(
		name,
		element('Office', office),
		element('PayType', notEmpty('Pay type', input.payType)),
		element('PayDate', xmlDateTime('Pay date', input.payDate)),
		element('Period', formatPeriod(toPeriod(input.period))),
		optionalElement('Method', input.method),
		optionalElement('DirectRemove', input.directRemove === undefined ? undefined : String(input.directRemove)),
		optionalElement('BankCode', input.bank === undefined ? undefined : notEmpty('Bank', input.bank)),
		input.dimensions === undefined
			? undefined
			: [
					element('DimensionFrom', notEmpty('Dimension from', input.dimensions.from)),
					element('DimensionTo', notEmpty('Dimension to', input.dimensions.to)),
				],
		optionalElement(
			'MaxDuedate',
			input.maxDueDate === undefined ? undefined : xmlDateTime('Max due date', input.maxDueDate),
		),
		optionalElement(
			'InvoiceNumber',
			input.invoiceNumber === undefined ? undefined : notEmpty('Invoice number', input.invoiceNumber),
		),
		optionalElement('Currency', input.currency === undefined ? undefined : notEmpty('Currency', input.currency)),
		element('DiscountDaysTolerance', days),
		settingsXml('CustomSettings', settings),
	);
}

/** `[name, value]` pairs, as in the manual: `new string[] { "PayCostNational", "0" }`. @internal */
export function settingsXml(name: string, settings: Readonly<Record<string, string>>): XmlFragment | undefined {
	const entries = Object.entries(settings);

	if (entries.length === 0) {
		return undefined;
	}

	return element(
		name,
		entries.map(([setting, value]) =>
			element('ArrayOfString', element('string', notEmpty('Setting name', setting)), element('string', value)),
		),
	);
}

/**
 * `<newSummaries>`: every summary and detail of the run, with the changes applied.
 *
 * @throws RangeError For an unknown summary or detail, a value of zero or more than the original value, or a
 *   negative discount.
 * @internal
 */
export function newSummariesXml(run: PayRun, modification: PayRunModification): XmlFragment {
	const changes = new Map<number, PayRunSummaryModification>();

	for (const change of modification.summaries) {
		if (changes.has(change.id)) {
			throw new TypeError(`Summary ${change.id} is modified twice: give one modification per summary.`);
		}

		const summary = run.summaries.find((candidate) => candidate.id === change.id);

		if (summary === undefined) {
			throw new RangeError(`Pay run ${run.id} has no summary ${change.id}.`);
		}

		const details = new Set<number>();

		for (const detail of change.details ?? []) {
			if (details.has(detail.id)) {
				throw new TypeError(`Detail ${detail.id} of summary ${change.id} is modified twice.`);
			}

			details.add(detail.id);

			if (!summary.details.some((candidate) => candidate.id === detail.id)) {
				throw new RangeError(`Summary ${change.id} of pay run ${run.id} has no detail ${detail.id}.`);
			}
		}

		changes.set(change.id, change);
	}

	return element(
		'newSummaries',
		run.summaries.map((summary) => {
			const change = changes.get(summary.id);

			return element(
				'SummarySettings',
				element('Relation', summary.relation),
				element('Currency', summary.currency),
				element('Id', summary.id),
				element('Included', String(change?.included ?? summary.included)),
				element(
					'Details',
					summary.details.map((detail) =>
						detailSettingsXml(
							summary,
							detail,
							change?.details?.find((candidate) => candidate.id === detail.id),
						),
					),
				),
			);
		}),
	);
}

function detailSettingsXml(
	summary: PayRunSummary,
	detail: PayRunDetail,
	change: PayRunDetailModification | undefined,
): XmlContent {
	const which = `detail ${detail.id} of summary ${summary.id}`;
	let value = detail.value;
	let discountAmount = detail.discountAmount;

	if (change?.value !== undefined) {
		value = toAmount(change.value);
		const cents = amountToCents(value);
		const original = amountToCents(detail.originalValue);

		if (cents === 0n) {
			throw new RangeError(`Value of ${which} must not be zero: exclude the detail instead.`);
		}

		if ((cents < 0n ? -cents : cents) > (original < 0n ? -original : original)) {
			throw new RangeError(`Value ${value} of ${which} is more than the original value ${detail.originalValue}.`);
		}
	}

	if (change?.discountAmount !== undefined) {
		discountAmount = toAmount(change.discountAmount);

		if (amountToCents(discountAmount) < 0n) {
			throw new RangeError(`Discount amount of ${which} must not be negative, ${discountAmount} given.`);
		}
	}

	return element(
		'DetailSettings',
		element('Id', detail.id),
		element('Value', value),
		element('Included', String(change?.included ?? detail.included)),
		element('DiscountAmount', discountAmount),
	);
}

function notEmpty(what: string, value: string): string {
	if (value === '') {
		throw new TypeError(`${what} must not be empty.`);
	}

	return value;
}

/** `yyyy-mm-dd` as an `xs:dateTime` at midnight. */
function xmlDateTime(what: string, value: string): string {
	if (parseIsoDate(value) === undefined) {
		throw new TypeError(`${what} must be a date yyyy-mm-dd, "${value}" given.`);
	}

	return `${value}T00:00:00`;
}
