import {
	clearable,
	type DimensionBase,
	dimensionBaseFromXml,
	periodFromXml,
	periodXml,
} from '../dimension/dimension.js';
import type { CompanyReference, Organisation } from '../organisation.js';
import type { Period, PeriodInput } from '../period/period.js';
import type { XmlReader } from '../process-xml/xml-reader.js';
import type { JsonReader } from '../rest/json-reader.js';
import { RestSearch } from '../rest/rest-search.js';
import { element, type XmlContent, type XmlFragment } from '../soap/envelope.js';
import type { Twinfield } from '../twinfield.js';
import { checkCode, checkMaxLength, checkVatCode, emptyToNull, toEmailAddress } from '../values.js';
import { type Address, type AddressInput, addressFromXml, addressXml } from './address.js';
import { type Bank, type BankInput, bankFromXml, bankXml } from './bank.js';
import {
	type PostingRule,
	type PostingRuleInput,
	postingRuleFromXml,
	postingRuleToInput,
	postingRuleXml,
} from './posting-rule.js';

/** Where Twinfield puts the remittance advice (`remittanceadvice/sendtype`). */
export type RemittanceAdviceSendType = 'ToFileManager' | 'ByEmail';

/** Remittance advice of a customer or supplier: where Twinfield puts the specification of a payment. */
export interface RemittanceAdvice {
	readonly sendType: RemittanceAdviceSendType;
	/** Email address when sent by email; `null` when not set. */
	readonly email: string | null;
}

/** A payment discount: a percentage off when paid within a number of days, e.g. 2% within 8 days. */
export interface PaymentCondition {
	readonly discountDays: number;
	/** E.g. `'2'` or `'2.5'`: 0–100, with a dot. */
	readonly discountPercentage: string;
}

/** What customers and suppliers have in common, as Twinfield returns it. */
export interface Relation extends DimensionBase {
	/** At most 20 characters; `null` when not set. */
	readonly shortName: string | null;
	/** At most 40 characters; `null` when not set. */
	readonly website: string | null;
	/** First period it can be used in; `null` for no limit. */
	readonly activeFrom: Period | null;
	/** Last period it can be used in; `null` for no limit. */
	readonly activeUntil: Period | null;
	/** `null` when Twinfield leaves it out: it is not in the documented responses. */
	readonly remittanceAdvice: RemittanceAdvice | null;
	readonly addresses: readonly Address[];
	readonly banks: readonly Bank[];
	/** Dimension group codes. */
	readonly groups: readonly string[];
	/** How an invoice amount is split over accounts when booking. */
	readonly postingRules: readonly PostingRule[];
	readonly paymentConditions: readonly PaymentCondition[];
}

/**
 * What the inputs of customers and suppliers have in common. Only what you set is sent: anything else gets the
 * default of the dimension type when creating, and stays as it is when updating. `null` clears a value.
 *
 * Lists (addresses, bank accounts, groups, posting rules, payment conditions) are sent as a whole once you set them:
 * an address you leave out is removed.
 */
export interface RelationInput {
	/** Code in the format of the dimension type, e.g. `1100`; leave it out to get the next free code. */
	readonly code?: string | null | undefined;
	/** At most 80 characters. */
	readonly name: string;
	/** At most 20 characters. */
	readonly shortName?: string | null | undefined;
	/** At most 40 characters, e.g. `www.example.com`. */
	readonly website?: string | null | undefined;
	/** First period it can be used in, e.g. `'2026/01'`; `null` for no limit. */
	readonly activeFrom?: PeriodInput | null | undefined;
	/** Last period it can be used in; `null` for no limit. */
	readonly activeUntil?: PeriodInput | null | undefined;
	/** Where to put the remittance advice; `ByEmail` needs an email address. */
	readonly remittanceAdvice?:
		| { readonly sendType: RemittanceAdviceSendType; readonly email?: string | null | undefined }
		| undefined;
	/** All addresses; at most one is the default. */
	readonly addresses?: readonly AddressInput[] | undefined;
	/** All bank accounts; at most one is the default. */
	readonly banks?: readonly BankInput[] | undefined;
	readonly groups?: readonly string[] | undefined;
	/**
	 * The posting rules to send. In `update()`, an existing rule you leave out is deleted; in `create()` and `save()`,
	 * delete one with `{ id, deleted: true }`.
	 */
	readonly postingRules?: readonly PostingRuleInput[] | undefined;
	readonly paymentConditions?: readonly PaymentCondition[] | undefined;
}

const PERCENTAGE = /^\d+(?:\.\d+)?$/;

/** @internal */
export function relationFromXml(dimension: XmlReader, organisation: Organisation, type: string): Relation {
	const remittanceAdvice = dimension.nullableChild('remittanceadvice');

	return {
		...dimensionBaseFromXml(dimension, organisation, type),
		// Optional in Twinfield: empty when not set.
		shortName: dimension.nullableString('shortname'),
		website: dimension.nullableString('website'),
		activeFrom: periodFromXml(dimension, 'beginyear', 'beginperiod'),
		activeUntil: periodFromXml(dimension, 'endyear', 'endperiod'),
		remittanceAdvice:
			remittanceAdvice === null
				? null
				: {
						sendType: remittanceAdvice.enum('sendtype', ['ToFileManager', 'ByEmail']),
						email: remittanceAdvice.nullableString('sendmail'),
					},
		addresses: dimension.child('addresses').list('address').map(addressFromXml),
		banks: dimension.child('banks').list('bank').map(bankFromXml),
		// Twinfield leaves out <groups>, <postingrules> and <paymentconditions> when they are empty.
		groups: (dimension.nullableChild('groups')?.list('group') ?? []).map((group) => {
			if (group.text() === '') {
				throw group.invalid('a group code');
			}

			return group.text();
		}),
		postingRules: (dimension.nullableChild('postingrules')?.list('postingrule') ?? []).map(postingRuleFromXml),
		paymentConditions: (dimension.nullableChild('paymentconditions')?.list('paymentcondition') ?? []).map(
			paymentConditionFromXml,
		),
	};
}

function paymentConditionFromXml(condition: XmlReader): PaymentCondition {
	const percentage = condition.child('discountpercentage');

	try {
		return checkPaymentCondition({
			discountDays: condition.int('discountdays'),
			discountPercentage: percentage.text(),
		});
	} catch {
		throw percentage.invalid('a percentage from 0 to 100');
	}
}

/** @throws TypeError For negative days or a percentage that is not 0–100 with a dot. */
function checkPaymentCondition(condition: PaymentCondition): PaymentCondition {
	const { discountDays, discountPercentage } = condition;

	if (!Number.isSafeInteger(discountDays) || discountDays < 0) {
		throw new TypeError(`Discount days must be 0 or more, ${discountDays} given.`);
	}

	if (!PERCENTAGE.test(discountPercentage) || Number(discountPercentage) > 100) {
		throw new TypeError(
			`"${discountPercentage}" is not a discount percentage: use a numeric string from 0 to 100 with a dot, e.g. "2.5".`,
		);
	}

	return condition;
}

/** The default address, or the first one; `undefined` when there are no addresses. */
export function defaultAddress(relation: Pick<Relation, 'addresses'>): Address | undefined {
	return relation.addresses.find((address) => address.default) ?? relation.addresses[0];
}

/** The default bank account, or the first one; `undefined` when there are no bank accounts. */
export function defaultBank(relation: Pick<Relation, 'banks'>): Bank | undefined {
	return relation.banks.find((bank) => bank.default) ?? relation.banks[0];
}

/**
 * The shared fields of a customer or supplier as input, with every current value: what `update()` starts from. Lists
 * that Twinfield leaves out when empty are only set when they have items.
 *
 * @internal
 */
export function relationToInput(current: Relation): RelationInput {
	return {
		code: current.code,
		name: current.name,
		shortName: current.shortName,
		website: current.website,
		activeFrom: current.activeFrom,
		activeUntil: current.activeUntil,
		remittanceAdvice: current.remittanceAdvice ?? undefined,
		addresses: current.addresses,
		banks: current.banks,
		groups: current.groups.length > 0 ? current.groups : undefined,
		postingRules: current.postingRules.length > 0 ? current.postingRules.map(postingRuleToInput) : undefined,
		paymentConditions: current.paymentConditions.length > 0 ? current.paymentConditions : undefined,
	};
}

/**
 * The shared changes on top of the current input. An existing posting rule that the changes leave out is sent with
 * status `deleted`.
 *
 * @internal
 */
export function mergeRelationChanges<T extends RelationInput>(
	base: T,
	changes: { readonly [K in keyof T]?: T[K] | undefined },
	current: Relation,
): T {
	const merged: T = { ...base, ...(definedOnly(changes) as Partial<T>), code: current.code };

	if (changes.postingRules === undefined) {
		return merged;
	}

	const kept = new Set(changes.postingRules.map((rule) => rule.id));
	const deleted = current.postingRules
		.filter((rule) => !kept.has(rule.id))
		.map((rule) => ({ ...postingRuleToInput(rule), deleted: true }));

	return { ...merged, postingRules: [...changes.postingRules, ...deleted] };
}

/** Leaves out the properties that are `undefined`, so a spread does not overwrite a value with them. */
export function definedOnly<T extends object>(changes: T): Partial<T> {
	return Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined)) as Partial<T>;
}

/** Parts of the `<dimension>` request that differ between customers and suppliers. */
export interface RelationXmlParts {
	/** The elements of `<financials>` after the fixed ones, in the order of the documentation. */
	readonly financials: readonly XmlContent[];
	readonly creditManagement?: XmlFragment | undefined;
	readonly invoicing?: XmlFragment | undefined;
}

/**
 * The `<dimension>` request of a customer or supplier: the general fields, `<financials>` with the fixed values of
 * customers and suppliers, the remittance advice and the lists that are set.
 *
 * @param what Name in messages, e.g. `Customer`.
 * @param current What Twinfield holds now, so a stored IBAN is sent as it is.
 * @throws TypeError For an invalid value.
 * @internal
 */
export function relationXml(
	type: string,
	what: string,
	input: RelationInput,
	parts: RelationXmlParts,
	company: string,
	current?: Relation,
): XmlFragment {
	const code = emptyToNull(input.code);

	if (code !== null) {
		checkCode(code);
	}

	if (input.name === '') {
		throw new TypeError(`${what} name must not be empty.`);
	}

	checkMaxLength(`${what} name`, input.name, 80);

	if ((input.addresses ?? []).filter((address) => address.default === true).length > 1) {
		throw new TypeError(`A ${what.toLowerCase()} has at most one default address.`);
	}

	if ((input.banks ?? []).filter((bank) => bank.default === true).length > 1) {
		throw new TypeError(`A ${what.toLowerCase()} has at most one default bank account.`);
	}

	const storedIbans = new Map((current?.banks ?? []).map((bank) => [bank.id, bank.iban]));

	return element(
		'dimension',
		element('office', company),
		element('type', type),
		code === null ? undefined : element('code', code),
		element('name', input.name),
		clearable('shortname', maxLength(`${what} short name`, input.shortName, 20)),
		periodXml('begin', input.activeFrom),
		periodXml('end', input.activeUntil),
		clearable('website', maxLength(`${what} website`, input.website, 40)),
		// Fixed values for customers and suppliers, according to the documentation.
		element(
			'financials',
			element('matchtype', 'customersupplier'),
			element('accounttype', 'inherit'),
			element('subanalyse', 'false'),
			element('substitutionlevel', '1'),
			parts.financials,
		),
		parts.creditManagement,
		remittanceAdviceXml(input.remittanceAdvice),
		parts.invoicing,
		input.addresses === undefined ? undefined : element('addresses', input.addresses.map(addressXml)),
		input.banks === undefined
			? undefined
			: element(
					'banks',
					input.banks.map((bank) => bankXml(bank, storedIbans.get(bank.id ?? 0))),
				),
		input.groups === undefined
			? undefined
			: element(
					'groups',
					[...new Set(input.groups.map(checkCode))].map((group) => element('group', group)),
				),
		input.postingRules === undefined ? undefined : element('postingrules', input.postingRules.map(postingRuleXml)),
		input.paymentConditions === undefined
			? undefined
			: element(
					'paymentconditions',
					input.paymentConditions
						.map(checkPaymentCondition)
						.map((condition) =>
							element(
								'paymentcondition',
								element('discountdays', String(condition.discountDays)),
								element('discountpercentage', condition.discountPercentage),
							),
						),
				),
	);
}

function remittanceAdviceXml(advice: RelationInput['remittanceAdvice']): XmlFragment | undefined {
	if (advice === undefined) {
		return undefined;
	}

	const email = emptyToNull(advice.email);

	if (advice.sendType === 'ByEmail' && email === null) {
		throw new TypeError('A remittance advice by email needs an email address.');
	}

	return element(
		'remittanceadvice',
		element('sendtype', advice.sendType),
		element('sendmail', maxLength('Remittance advice email', email, 200) ?? ''),
	);
}

/**
 * The value with at most `max` characters; `''` becomes `null`, `undefined` stays `undefined` (not sent).
 *
 * @internal
 */
export function maxLength(what: string, value: string | null | undefined, max: number): string | null | undefined {
	if (value === undefined) {
		return undefined;
	}

	const normalized = emptyToNull(value);

	return normalized === null ? null : checkMaxLength(what, normalized, max);
}

/**
 * An email address field: validated and trimmed when the field holds one address, `''` becomes `null`.
 *
 * @internal
 */
export function emailAddress(value: string | null | undefined): string | null | undefined {
	return value === undefined ? undefined : emptyToNull(value) === null ? null : toEmailAddress(value ?? '');
}

/** Status of a changed customer or supplier in the REST API; `archived` is hidden in Twinfield. */
export type DimensionChangeStatus = 'active' | 'archived' | 'deleted';

/**
 * A customer or supplier that changed, from `customers.changes()` or `suppliers.changes()` (REST API). It has no
 * code: the GUID is the `uid` of the dimension.
 */
export interface DimensionChange {
	readonly company: CompanyReference;
	/** GUID of the customer or supplier, the `uid` in the XML web services. */
	readonly id: string;
	readonly name: string;
	readonly status: DimensionChangeStatus;
	/** When it last changed, in UTC. */
	readonly modified: string;
}

/** Customers or suppliers changed since a moment; see `customers.changes()`. */
export class DimensionChangeSearch extends RestSearch<DimensionChange> {}

/** @internal */
export function dimensionChangeFromJson(json: JsonReader, company: CompanyReference): DimensionChange {
	return {
		company,
		id: json.uuid('id'),
		name: json.string('name'),
		status: json.enum('status', ['active', 'archived', 'deleted']),
		modified: json.timestamp('modified'),
	};
}

/**
 * The search for the changes since a moment, e.g. `'2026-03-01T00:00:00Z'` or a `Date`.
 *
 * @throws TypeError For a moment without time zone.
 * @internal
 */
export function dimensionChangeSearch(twinfield: Twinfield, path: string, since: string | Date): DimensionChangeSearch {
	const moment = since instanceof Date ? since.toISOString() : since;

	if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(moment)) {
		throw new TypeError(`Changes since must be a Date or yyyy-mm-ddThh:mm:ss with Z or an offset, "${moment}" given.`);
	}

	return new DimensionChangeSearch(twinfield, path, dimensionChangeFromJson, { modifiedSince: moment });
}

/** @internal */
export function dueDaysXml(dueDays: number | undefined): XmlFragment | undefined {
	if (dueDays === undefined) {
		return undefined;
	}

	if (!Number.isSafeInteger(dueDays) || dueDays < 0) {
		throw new TypeError(`Due days must be 0 or more, ${dueDays} given.`);
	}

	return element('duedays', String(dueDays));
}

/**
 * `payavailable`, `meansofpayment` and `paycode`: Twinfield pays or collects with every means of payment but `none`;
 * the pay code is only kept with a payment file.
 *
 * @internal
 */
export function payment(meansOfPayment: string | undefined, payCode: string | null | undefined): XmlFragment[] {
	const code = payCode === undefined ? undefined : nullableCode(payCode);

	if (meansOfPayment === undefined) {
		return code === undefined ? [] : [element('paycode', code ?? '')];
	}

	return [
		element('payavailable', String(meansOfPayment !== 'none')),
		element('meansofpayment', meansOfPayment),
		element('paycode', meansOfPayment === 'paymentfile' ? (code ?? '') : ''),
	];
}

/** @internal */
export function balanceAccountXml(account: string | undefined): XmlFragment | undefined {
	return account === undefined ? undefined : element('substitutewith', checkCode(account));
}

/** @internal */
export function vatCodeXml(vatCode: string | null | undefined): XmlFragment | undefined {
	if (vatCode === undefined) {
		return undefined;
	}

	const normalized = emptyToNull(vatCode);

	return element('vatcode', normalized === null ? '' : checkVatCode(normalized));
}

/**
 * A code, or `null` for an empty one.
 *
 * @internal
 */
export function nullableCode(code: string | null): string | null {
	const normalized = emptyToNull(code);

	return normalized === null ? null : checkCode(normalized);
}
