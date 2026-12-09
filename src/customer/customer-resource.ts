import type { CodeNameSummary } from '../finder/code-name-summary.js';
import { RelationResource } from '../relation/relation-resource.js';
import type { Twinfield } from '../twinfield.js';
import {
	type Customer,
	type CustomerChanges,
	type CustomerInput,
	customerFromXml,
	customerXml,
	mergeCustomer,
} from './customer.js';

/** A customer in search results: code and name. Use `get()` for all fields. */
export type CustomerSummary = CodeNameSummary;

/**
 * The customers (dimension type `DEB`) of the company.
 *
 * ```ts
 * const customers = twinfield.company('1000').customers;
 *
 * for await (const summary of customers.search('*Example*').inName()) console.log(summary.code, summary.name);
 *
 * const customer = await customers.get('1000');
 * const created = await customers.create({
 * 	name: 'Example B.V.',
 * 	financials: { dueDays: 30, vatCode: 'VH' },
 * 	addresses: [{ type: 'invoice', default: true, name: 'Example B.V.', city: 'Amsterdam', country: 'NL' }],
 * 	banks: [{ default: true, iban: 'NL91ABNA0417164300', ascription: 'Example B.V.' }],
 * });
 * await customers.update(created.code, { financials: { dueDays: 14 } });
 * await customers.delete(created.code);
 * ```
 *
 * Twinfield refusals are thrown as `ProcessXmlError`, with the messages per element.
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/customers/
 */
export class CustomerResource extends RelationResource<Customer, CustomerInput, CustomerChanges> {
	constructor(twinfield: Twinfield) {
		super(twinfield, {
			type: 'DEB',
			what: 'Customer',
			plural: 'Customers',
			changesPath: '/organisations/{organisationId}/companies/{companyId}/sales/customers/changes',
			fromXml: customerFromXml,
			toXml: customerXml,
			merge: mergeCustomer,
		});
	}
}
