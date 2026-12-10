import { clearable } from '../dimension/dimension.js';
import type { Organisation } from '../organisation.js';
import type { XmlReader } from '../process-xml/xml-reader.js';
import {
	balanceAccountXml,
	dueDaysXml,
	maxLength,
	mergeRelationChanges,
	payment,
	type Relation,
	type RelationInput,
	relationFromXml,
	relationToInput,
	relationXml,
	vatCodeXml,
} from '../relation/relation.js';
import type { XmlFragment } from '../soap/envelope.js';
import { definedOnly } from '../values.js';

/**
 * How a supplier is paid (`financials/meansofpayment`): `none` (outside Twinfield), `paymentfile` (credit transfer
 * with a payment file, e.g. SEPA) or `cheques`.
 */
export type SupplierMeansOfPayment = 'none' | 'paymentfile' | 'cheques';

/**
 * Financial settings of a supplier: payment term, how the supplier is paid, balance sheet account, external supplier
 * number and VAT code. Twinfield also returns elements that are not in use for suppliers (`ebilling`,
 * `collectmandate`, …); they are left out.
 */
export interface SupplierFinancials {
	/** Payment term in days, e.g. `30`. */
	readonly dueDays: number;
	/** `true` when Twinfield pays the supplier (`payavailable`): by payment file or cheque. */
	readonly payAvailable: boolean;
	readonly meansOfPayment: SupplierMeansOfPayment;
	/** Payment type code for a payment file, e.g. `SEPANLCT`. */
	readonly payCode: string | null;
	/** Balance sheet account of the supplier, e.g. `1600`. */
	readonly balanceAccount: string;
	/** External supplier number (`relationsreference`), at most 40 characters. */
	readonly relationsReference: string | null;
	/** Default VAT code, e.g. `IH`; `#` for no VAT. */
	readonly vatCode: string | null;
}

/**
 * A supplier (dimension type `CRD`) as Twinfield returns it.
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/suppliers/
 */
export interface Supplier extends Relation {
	readonly financials: SupplierFinancials;
}

/** Financial settings to send; only what you set is sent. */
export interface SupplierFinancialsInput {
	readonly dueDays?: number | undefined;
	/** `paymentfile` and `cheques` let Twinfield pay the supplier; the pay code is only kept with a payment file. */
	readonly meansOfPayment?: SupplierMeansOfPayment | undefined;
	/** Payment type code, e.g. `SEPANLCT`. */
	readonly payCode?: string | null | undefined;
	/** E.g. `1600`; by default the account of the dimension type. */
	readonly balanceAccount?: string | undefined;
	/** External supplier number, at most 40 characters, e.g. your customer number at the supplier. */
	readonly relationsReference?: string | null | undefined;
	/** E.g. `IH`, or `#` for no VAT. */
	readonly vatCode?: string | null | undefined;
}

/**
 * A supplier to create. Without `code` Twinfield gives the next free code of the CRD dimension type. Only what you
 * set is sent; see {@link RelationInput}.
 */
export interface SupplierInput extends RelationInput {
	readonly financials?: SupplierFinancialsInput | undefined;
}

/** Changes to a supplier for `update()`: a value you leave out keeps its current value, `null` clears it. */
export type SupplierChanges = Partial<Omit<SupplierInput, 'code' | 'name'>> & { readonly name?: string | undefined };

/** @internal */
export function supplierFromXml(dimension: XmlReader, organisation: Organisation): Supplier {
	const financials = dimension.child('financials');

	return {
		...relationFromXml(dimension, organisation, 'CRD'),
		// Optional in Twinfield: empty elements, e.g. <paycode name="" shortname=""/>, when not set.
		financials: {
			dueDays: financials.int('duedays'),
			payAvailable: financials.bool('payavailable'),
			meansOfPayment: financials.enum('meansofpayment', ['none', 'paymentfile', 'cheques']),
			payCode: financials.nullableString('paycode'),
			balanceAccount: financials.string('substitutewith'),
			relationsReference: financials.nullableString('relationsreference'),
			vatCode: financials.nullableString('vatcode'),
		},
	};
}

/**
 * The input with every current value of the supplier and the changes applied, for `update()`.
 *
 * @internal
 */
export function mergeSupplier(current: Supplier, changes: SupplierChanges): SupplierInput {
	const { financials } = current;
	const base: SupplierInput = {
		...relationToInput(current),
		financials: {
			dueDays: financials.dueDays,
			meansOfPayment: financials.meansOfPayment,
			payCode: financials.payCode,
			balanceAccount: financials.balanceAccount,
			relationsReference: financials.relationsReference,
			vatCode: financials.vatCode,
		},
	};

	return {
		...mergeRelationChanges(base, changes, current),
		financials: { ...base.financials, ...definedOnly(changes.financials ?? {}) },
	};
}

/**
 * The `<dimension>` request to save a supplier.
 *
 * @throws TypeError For an invalid value.
 * @internal
 */
export function supplierXml(supplier: SupplierInput, company: string, current?: Supplier): XmlFragment {
	const financials = supplier.financials ?? {};

	return relationXml(
		'CRD',
		'Supplier',
		supplier,
		{
			financials: [
				dueDaysXml(financials.dueDays),
				payment(financials.meansOfPayment, financials.payCode),
				balanceAccountXml(financials.balanceAccount),
				clearable('relationsreference', maxLength('Relations reference', financials.relationsReference, 40)),
				vatCodeXml(financials.vatCode),
			],
		},
		company,
		current,
	);
}
