import { toXmlDate } from '../dates.js';
import { clearable } from '../dimension/dimension.js';
import type { Organisation } from '../organisation.js';
import type { XmlReader } from '../process-xml/xml-reader.js';
import {
	balanceAccountXml,
	definedOnly,
	dueDaysXml,
	emailAddress,
	maxLength,
	mergeRelationChanges,
	nullableCode,
	payment,
	type Relation,
	type RelationInput,
	relationFromXml,
	relationToInput,
	relationXml,
	vatCodeXml,
} from '../relation/relation.js';
import { element, type XmlFragment } from '../soap/envelope.js';
import { checkMaxLength, emptyToNull, toAmount } from '../values.js';

/** How a customer pays (`financials/meansofpayment`): `paymentfile` is direct debit with a payment file. */
export type CustomerMeansOfPayment = 'none' | 'paymentfile';

/** SEPA direct debit scheme (`financials/collectionschema`): `core` or business to business (`b2b`). */
export type CollectionSchema = 'core' | 'b2b';

/** Whether and how Twinfield sends payment reminders: `yes` (`true`), `email` or `no` (`false`). */
export type SendReminder = 'yes' | 'email' | 'no';

/** SEPA direct debit mandate of a customer. */
export interface CollectMandate {
	/** Mandate ID, at most 35 characters. Twinfield fills in the customer code by default. */
	readonly id: string;
	/** Date the customer signed the mandate, `yyyy-mm-dd`; `null` when not set. */
	readonly signatureDate: string | null;
}

/** Financial settings of a customer: payment term, direct debit, e-invoicing, balance sheet account and VAT code. */
export interface CustomerFinancials {
	/** Payment term in days, e.g. `30`. */
	readonly dueDays: number;
	/** `true` when invoices are collected by direct debit (`payavailable`). */
	readonly directDebit: boolean;
	readonly meansOfPayment: CustomerMeansOfPayment;
	/** Payment type code for direct debit, e.g. `SEPANLDD`. */
	readonly payCode: string | null;
	/** `true` when invoices are sent by email. */
	readonly eInvoicing: boolean;
	/** Email address(es) for invoices, at most 200 characters. */
	readonly eInvoicingEmail: string | null;
	/** Balance sheet account of the customer, e.g. `1300`. */
	readonly balanceAccount: string;
	/** Default VAT code, e.g. `VH`. */
	readonly vatCode: string | null;
	readonly collectMandate: CollectMandate | null;
	readonly collectionSchema: CollectionSchema | null;
}

/** Credit management of a customer: credit limit and payment reminders. */
export interface CustomerCreditManagement {
	/** Credit manager (user code). */
	readonly responsibleUser: string | null;
	/** Credit limit, `'0.00'` when there is none. */
	readonly creditLimit: string;
	readonly sendReminder: SendReminder;
	/** Email address for reminders. */
	readonly reminderEmail: string | null;
	/** `true` when the projects of the customer are blocked in time & expenses. */
	readonly blocked: boolean;
	/** Right of use (free text 1). */
	readonly rightOfUse: boolean | null;
	/** Segment code (free text 2), at most 40 characters. */
	readonly segmentCode: string | null;
	readonly comment: string | null;
}

/**
 * A customer (dimension type `DEB`) as Twinfield returns it.
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/customers/
 */
export interface Customer extends Relation {
	readonly financials: CustomerFinancials;
	readonly creditManagement: CustomerCreditManagement;
	/** Article for discounts or premiums on invoices. */
	readonly discountArticle: string | null;
}

/** Financial settings to send; only what you set is sent. */
export interface CustomerFinancialsInput {
	readonly dueDays?: number | undefined;
	/** `paymentfile` collects invoices by direct debit; `none` clears the pay code. */
	readonly meansOfPayment?: CustomerMeansOfPayment | undefined;
	/** Payment type code for direct debit, e.g. `SEPANLDD`. */
	readonly payCode?: string | null | undefined;
	/** `true` sends invoices by email. */
	readonly eInvoicing?: boolean | undefined;
	/** At most 200 characters; Twinfield keeps several addresses here, separated by a comma. */
	readonly eInvoicingEmail?: string | null | undefined;
	/** E.g. `1300`; by default the account of the dimension type. */
	readonly balanceAccount?: string | undefined;
	/** E.g. `VH`, or `#` for no VAT. */
	readonly vatCode?: string | null | undefined;
	/** SEPA mandate: its ID (at most 35 characters) and signature date (`yyyy-mm-dd`). `null` clears it. */
	readonly collectMandate?:
		| { readonly id: string; readonly signatureDate?: string | null | undefined }
		| null
		| undefined;
	readonly collectionSchema?: CollectionSchema | undefined;
}

/** Credit management to send; only what you set is sent. */
export interface CustomerCreditManagementInput {
	/** User code, at most 16 characters. */
	readonly responsibleUser?: string | null | undefined;
	/** E.g. `'5000.00'`; `'0.00'` for none. */
	readonly creditLimit?: string | undefined;
	/** `email` needs a reminder email address. */
	readonly sendReminder?: SendReminder | undefined;
	/** At most 200 characters. */
	readonly reminderEmail?: string | null | undefined;
	readonly blocked?: boolean | undefined;
	readonly rightOfUse?: boolean | null | undefined;
	/** At most 40 characters. */
	readonly segmentCode?: string | null | undefined;
	readonly comment?: string | null | undefined;
}

/**
 * A customer to create. Without `code` Twinfield gives the next free code of the DEB dimension type. Only what you
 * set is sent; see {@link RelationInput}.
 */
export interface CustomerInput extends RelationInput {
	readonly financials?: CustomerFinancialsInput | undefined;
	readonly creditManagement?: CustomerCreditManagementInput | undefined;
	/** Article for discounts or premiums on invoices. */
	readonly discountArticle?: string | null | undefined;
}

/** Changes to a customer for `update()`: a value you leave out keeps its current value, `null` clears it. */
export type CustomerChanges = Partial<Omit<CustomerInput, 'code' | 'name'>> & { readonly name?: string | undefined };

const SEND_REMINDER_XML: Readonly<Record<SendReminder, string>> = { yes: 'true', email: 'email', no: 'false' };

/** @internal */
export function customerFromXml(dimension: XmlReader, organisation: Organisation): Customer {
	const financials = dimension.child('financials');
	const credit = dimension.child('creditmanagement');
	const mandate = financials.child('collectmandate');
	const mandateId = mandate.nullableString('id');
	const signatureDate = mandate.nullableDate('signaturedate');
	const sendReminder = credit.enum('sendreminder', ['true', 'email', 'false']);
	const creditLimit = credit.child('basecreditlimit');

	if (mandateId === null && signatureDate !== null) {
		throw mandate.child('id').invalid('a mandate ID with the signature date');
	}

	return {
		...relationFromXml(dimension, organisation, 'DEB'),
		// Optional in Twinfield: empty elements, e.g. <paycode name="" shortname=""/>, when not set.
		financials: {
			dueDays: financials.int('duedays'),
			directDebit: financials.bool('payavailable'),
			meansOfPayment: financials.enum('meansofpayment', ['none', 'paymentfile']),
			payCode: financials.nullableString('paycode'),
			eInvoicing: financials.bool('ebilling'),
			eInvoicingEmail: financials.nullableString('ebillmail'),
			balanceAccount: financials.string('substitutewith'),
			vatCode: financials.nullableString('vatcode'),
			collectMandate: mandateId === null ? null : { id: mandateId, signatureDate },
			collectionSchema: financials.nullableEnum('collectionschema', ['core', 'b2b']),
		},
		creditManagement: {
			responsibleUser: credit.nullableString('responsibleuser'),
			creditLimit: creditLimit.text() === '' ? '0.00' : credit.amount('basecreditlimit'),
			sendReminder: sendReminder === 'true' ? 'yes' : sendReminder === 'false' ? 'no' : 'email',
			reminderEmail: credit.nullableString('reminderemail'),
			blocked: credit.bool('blocked'),
			rightOfUse: credit.nullableBool('freetext1'),
			segmentCode: credit.nullableString('freetext2'),
			comment: credit.nullableString('comment'),
		},
		// Twinfield leaves out <invoicing> when it is empty.
		discountArticle: dimension.nullableChild('invoicing')?.nullableString('discountarticle') ?? null,
	};
}

/**
 * The input with every current value of the customer and the changes applied, for `update()`.
 *
 * @internal
 */
export function mergeCustomer(current: Customer, changes: CustomerChanges): CustomerInput {
	const { financials, creditManagement } = current;
	const base: CustomerInput = {
		...relationToInput(current),
		financials: {
			dueDays: financials.dueDays,
			meansOfPayment: financials.meansOfPayment,
			payCode: financials.payCode,
			eInvoicing: financials.eInvoicing,
			eInvoicingEmail: financials.eInvoicingEmail,
			balanceAccount: financials.balanceAccount,
			vatCode: financials.vatCode,
			// Twinfield leaves these empty when not set, so they are only sent when set.
			collectMandate: financials.collectMandate ?? undefined,
			collectionSchema: financials.collectionSchema ?? undefined,
		},
		creditManagement,
		discountArticle: current.discountArticle ?? undefined,
	};
	const merged = mergeRelationChanges(base, changes, current);

	return {
		...merged,
		financials: { ...base.financials, ...definedOnly(changes.financials ?? {}) },
		creditManagement: { ...base.creditManagement, ...definedOnly(changes.creditManagement ?? {}) },
	};
}

/**
 * The `<dimension>` request to save a customer.
 *
 * @throws TypeError For an invalid value.
 * @internal
 */
export function customerXml(customer: CustomerInput, company: string, current?: Customer): XmlFragment {
	const financials = customer.financials ?? {};
	const credit = customer.creditManagement ?? {};

	return relationXml(
		'DEB',
		'Customer',
		customer,
		{
			financials: [
				dueDaysXml(financials.dueDays),
				payment(financials.meansOfPayment, financials.payCode),
				financials.eInvoicing === undefined ? undefined : element('ebilling', String(financials.eInvoicing)),
				clearable('ebillmail', maxLength('Invoice email', financials.eInvoicingEmail, 200)),
				balanceAccountXml(financials.balanceAccount),
				vatCodeXml(financials.vatCode),
				collectMandateXml(financials.collectMandate),
				financials.collectionSchema === undefined
					? undefined
					: element('collectionschema', financials.collectionSchema),
			],
			creditManagement: creditManagementXml(credit),
			invoicing:
				customer.discountArticle === undefined
					? undefined
					: element('invoicing', clearable('discountarticle', nullableCode(customer.discountArticle))),
		},
		company,
		current,
	);
}

function creditManagementXml(credit: CustomerCreditManagementInput): XmlFragment | undefined {
	const reminderEmail = emailAddress(credit.reminderEmail);

	if (credit.sendReminder === 'email' && (reminderEmail === undefined || reminderEmail === null)) {
		throw new TypeError('Reminders by email need an email address.');
	}

	const children = [
		clearable('responsibleuser', maxLength('Responsible user', credit.responsibleUser, 16)),
		credit.creditLimit === undefined ? undefined : element('basecreditlimit', toAmount(credit.creditLimit)),
		credit.sendReminder === undefined ? undefined : element('sendreminder', SEND_REMINDER_XML[credit.sendReminder]),
		clearable('reminderemail', reminderEmail === null ? null : maxLength('Reminder email', reminderEmail, 200)),
		credit.blocked === undefined ? undefined : element('blocked', String(credit.blocked)),
		credit.rightOfUse === undefined
			? undefined
			: element('freetext1', credit.rightOfUse === null ? '' : String(credit.rightOfUse)),
		clearable('freetext2', maxLength('Segment code', credit.segmentCode, 40)),
		clearable('comment', credit.comment === undefined ? undefined : emptyToNull(credit.comment)),
	].filter((child) => child !== undefined);

	return children.length === 0 ? undefined : element('creditmanagement', children);
}

function collectMandateXml(mandate: CustomerFinancialsInput['collectMandate']): XmlFragment | undefined {
	if (mandate === undefined) {
		return undefined;
	}

	if (mandate === null) {
		return element('collectmandate', element('id', ''), element('signaturedate', ''));
	}

	if (mandate.id === '') {
		throw new TypeError('Mandate id must not be empty.');
	}

	checkMaxLength('Mandate id', mandate.id, 35);

	const signatureDate = emptyToNull(mandate.signatureDate);

	return element(
		'collectmandate',
		element('id', mandate.id),
		element('signaturedate', signatureDate === null ? '' : toXmlDate(signatureDate, 'Mandate signature date')),
	);
}
