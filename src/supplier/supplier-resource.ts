import type { CodeNameSummary } from '../finder/code-name-summary.js';
import { RelationResource } from '../relation/relation-resource.js';
import type { Twinfield } from '../twinfield.js';
import {
	mergeSupplier,
	type Supplier,
	type SupplierChanges,
	type SupplierInput,
	supplierFromXml,
	supplierXml,
} from './supplier.js';

/** A supplier in search results: code and name. Use `get()` for all fields. */
export type SupplierSummary = CodeNameSummary;

/**
 * The suppliers (dimension type `CRD`) of the company.
 *
 * ```ts
 * const suppliers = twinfield.company('1000').suppliers;
 *
 * const supplier = await suppliers.get('2000');
 * const created = await suppliers.create({
 * 	name: 'Example Supplies B.V.',
 * 	financials: { dueDays: 30, meansOfPayment: 'paymentfile', payCode: 'SEPANLCT' },
 * 	banks: [{ default: true, iban: 'NL91ABNA0417164300', ascription: 'Example Supplies B.V.' }],
 * });
 * await suppliers.update(created.code, { financials: { relationsReference: 'CUST-4711' } });
 * ```
 *
 * Twinfield refusals are thrown as `ProcessXmlError`, with the messages per element.
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/suppliers/
 */
export class SupplierResource extends RelationResource<Supplier, SupplierInput, SupplierChanges> {
	constructor(twinfield: Twinfield) {
		super(twinfield, {
			type: 'CRD',
			what: 'Supplier',
			plural: 'Suppliers',
			changesPath: '/organisations/{organisationId}/companies/{companyId}/purchase/suppliers/changes',
			fromXml: supplierFromXml,
			toXml: supplierXml,
			merge: mergeSupplier,
		});
	}
}
