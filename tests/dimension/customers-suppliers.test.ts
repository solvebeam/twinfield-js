import customersChanges from '@solvebeam/twinfield-fixtures/rest/customers-changes.json';
import suppliersChanges from '@solvebeam/twinfield-fixtures/rest/suppliers-changes.json';
import customerDelete from '@solvebeam/twinfield-fixtures/soap/customer-delete.xml?raw';
import customerRead from '@solvebeam/twinfield-fixtures/soap/customer-read.xml?raw';
import customerMinimal from '@solvebeam/twinfield-fixtures/soap/customer-read-minimal.xml?raw';
import customerNotFound from '@solvebeam/twinfield-fixtures/soap/customer-read-not-found.xml?raw';
import customerSave from '@solvebeam/twinfield-fixtures/soap/customer-save.xml?raw';
import customerSaveError from '@solvebeam/twinfield-fixtures/soap/customer-save-error.xml?raw';
import finderCustomers from '@solvebeam/twinfield-fixtures/soap/finder-customers.xml?raw';
import supplierDeleteHidden from '@solvebeam/twinfield-fixtures/soap/supplier-delete-hidden.xml?raw';
import supplierRead from '@solvebeam/twinfield-fixtures/soap/supplier-read.xml?raw';
import supplierFull from '@solvebeam/twinfield-fixtures/soap/supplier-read-full.xml?raw';
import supplierNotFound from '@solvebeam/twinfield-fixtures/soap/supplier-read-not-found.xml?raw';
import supplierPostingRules from '@solvebeam/twinfield-fixtures/soap/supplier-read-posting-rules.xml?raw';
import supplierSave from '@solvebeam/twinfield-fixtures/soap/supplier-save.xml?raw';
import supplierSaveError from '@solvebeam/twinfield-fixtures/soap/supplier-save-error.xml?raw';
import { describe, expect, it } from 'vitest';
import {
	DimensionAlreadyExistsError,
	DimensionNotFoundError,
	defaultAddress,
	defaultBank,
	isValidEmailAddress,
	ProcessXmlError,
	Twinfield,
} from '../../src/index.js';
import { jsonResponse, mockFetch, organisation, processXmlRequest, staticTokens, xmlResponse } from '../helpers.js';

const COMPANY_ID = 'ffe2c8b3-e7f0-4793-a059-ffbfe3c154a9';

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);
	const twinfield = new Twinfield({ tokens: staticTokens(), fetch }).company('1000', COMPANY_ID);

	return { customers: twinfield.customers, suppliers: twinfield.suppliers, requests };
}

const company = { organisation, code: '1000' };

/** The fixed `<financials>` values of every customer and supplier request. */
const FIXED_FINANCIALS =
	'<matchtype>customersupplier</matchtype><accounttype>inherit</accounttype><subanalyse>false</subanalyse>' +
	'<substitutionlevel>1</substitutionlevel>';

describe('customers', () => {
	it('searches customers, also on bank account', async () => {
		const { customers, requests } = client(xmlResponse(finderCustomers));

		const page = await customers.search('NL91*').inBankAccount().get();

		expect(requests[0]?.body).toContain('<string>dimtype</string><string>DEB</string>');
		expect(page.items[0]).toEqual({ company, code: '1000', name: 'Example Trading & Co B.V.' });
	});

	it('reads a customer with all its settings', async () => {
		const { customers } = client(xmlResponse(customerRead));

		const customer = await customers.get('1000');

		expect(customer).toMatchObject({
			company,
			code: '1000',
			uid: '3f1c9a2e-5b7d-4c8e-9f0a-1b2c3d4e5f60',
			name: 'Example Trading & Co B.V.',
			shortName: 'Example',
			website: 'www.example.com',
			activeFrom: { year: 2026, number: 1 },
			activeUntil: null,
			financials: {
				dueDays: 30,
				directDebit: true,
				meansOfPayment: 'paymentfile',
				payCode: 'SEPANLDD',
				eInvoicing: true,
				eInvoicingEmail: 'invoices@example.com',
				balanceAccount: '1300',
				vatCode: 'VH',
				collectMandate: { id: 'MANDATE-001', signatureDate: '2026-01-15' },
				collectionSchema: 'b2b',
			},
			creditManagement: {
				responsibleUser: 'JANSEN',
				creditLimit: '5000.00',
				sendReminder: 'email',
				reminderEmail: 'finance@example.com',
				blocked: false,
				rightOfUse: true,
				segmentCode: 'RETAIL',
				comment: 'Pays on time.',
			},
			remittanceAdvice: { sendType: 'ByEmail', email: 'remittance@example.com' },
			discountArticle: 'DISCOUNT',
			groups: ['RETAIL'],
			paymentConditions: [{ discountDays: 8, discountPercentage: '2.5' }],
		});
		expect(customer.addresses).toHaveLength(2);
		expect(defaultAddress(customer)).toMatchObject({
			id: 1,
			type: 'invoice',
			default: true,
			country: 'NL',
			city: 'Amsterdam',
			telefax: null,
			field4: 'NL001234567B01',
			field5: '12345678',
		});
		expect(defaultBank(customer)).toEqual({
			id: 1,
			default: true,
			blocked: false,
			ascription: 'Example Trading & Co B.V.',
			accountNumber: '417164300',
			iban: 'NL91ABNA0417164300',
			bic: 'ABNANL2A',
			nationalBankCode: null,
			bankName: 'ABN AMRO',
			bankAddress: 'Gustav Mahlerlaan',
			bankAddressNumber: '10',
			postcode: null,
			city: 'Amsterdam',
			state: null,
			country: 'NL',
			wayOfPayment: null,
			payAddress: null,
		});
		expect(customer.postingRules).toEqual([
			{
				id: 1,
				currency: 'EUR',
				amount: '125.00',
				description: 'Monthly fee',
				lines: [
					{
						generalLedgerAccount: '8000',
						ratio: '78.4',
						costCenter: '100',
						project: null,
						vatCode: 'VH',
						description: 'Subscription',
						company: null,
					},
					{
						generalLedgerAccount: '8010',
						ratio: '21.6',
						costCenter: null,
						project: null,
						vatCode: 'VH',
						description: null,
						company: null,
					},
				],
			},
		]);
	});

	it('reads a minimal customer', async () => {
		const { customers } = client(xmlResponse(customerMinimal));

		const customer = await customers.get('1002');

		expect(customer).toMatchObject({
			financials: { collectMandate: null, collectionSchema: null, payCode: null, vatCode: null },
			creditManagement: { creditLimit: '0.00', sendReminder: 'yes', rightOfUse: null },
			discountArticle: null,
			banks: [],
			groups: [],
			paymentConditions: [],
		});
		// An empty rule keeps no lines.
		expect(customer.postingRules).toEqual([{ id: 1, currency: null, amount: null, description: null, lines: [] }]);
		expect(defaultBank(customer)).toBeUndefined();
	});

	it('creates a customer with the next free code and only the values that are set', async () => {
		const { customers, requests } = client(xmlResponse(customerSave));

		const customer = await customers.create({
			name: 'New Customer B.V.',
			financials: { dueDays: 30, meansOfPayment: 'paymentfile', payCode: 'SEPANLDD' },
			creditManagement: { creditLimit: '5000', sendReminder: 'email', reminderEmail: ' finance@example.com ' },
			addresses: [{ type: 'invoice', default: true, name: 'New Customer B.V.', city: 'Utrecht', country: 'NL' }],
			banks: [{ default: true, iban: 'nl91 abna 0417 1643 00', bic: 'abnanl2a' }],
			paymentConditions: [{ discountDays: 8, discountPercentage: '2' }],
		});

		// No read first: without a code there is nothing to overwrite.
		expect(requests).toHaveLength(1);
		expect(processXmlRequest(requests[0]?.body)).toBe(
			'<dimension><office>1000</office><type>DEB</type><name>New Customer B.V.</name>' +
				`<financials>${FIXED_FINANCIALS}<duedays>30</duedays><payavailable>true</payavailable>` +
				'<meansofpayment>paymentfile</meansofpayment><paycode>SEPANLDD</paycode></financials>' +
				'<creditmanagement><basecreditlimit>5000.00</basecreditlimit><sendreminder>email</sendreminder>' +
				'<reminderemail>finance@example.com</reminderemail></creditmanagement>' +
				'<addresses><address type="invoice" default="true"><name>New Customer B.V.</name><country>NL</country>' +
				'<city>Utrecht</city><postcode/><telephone/><telefax/><email/><field1/><field2/><field3/><field4/>' +
				'<field5/><field6/></address></addresses>' +
				'<banks><bank default="true"><ascription/><accountnumber/><address><field2/><field3/></address>' +
				'<bankname/><biccode>ABNANL2A</biccode><city/><country/><iban>NL91ABNA0417164300</iban><natbiccode/>' +
				'<postcode/><state/></bank></banks>' +
				'<paymentconditions><paymentcondition><discountdays>8</discountdays>' +
				'<discountpercentage>2</discountpercentage></paymentcondition></paymentconditions></dimension>',
		);
		expect(customer).toMatchObject({ code: '1006', modified: null });
	});

	it('does not overwrite an existing customer', async () => {
		const { customers } = client(xmlResponse(customerRead));

		await expect(customers.create({ code: '1000', name: 'Example' })).rejects.toThrow(
			new DimensionAlreadyExistsError('DEB', '1000'),
		);
	});

	it('updates a customer with every current value and the changes', async () => {
		const { customers, requests } = client(xmlResponse(customerRead), xmlResponse(customerSave));

		await customers.update('1000', {
			financials: { dueDays: 14 },
			creditManagement: { comment: null },
			postingRules: [],
		});

		const request = processXmlRequest(requests[1]?.body);

		expect(request).toContain(
			'<code>1000</code><name>Example Trading &amp; Co B.V.</name><shortname>Example</shortname>' +
				'<beginperiod>1</beginperiod><beginyear>2026</beginyear><endperiod>0</endperiod><endyear>0</endyear>' +
				`<website>www.example.com</website><financials>${FIXED_FINANCIALS}<duedays>14</duedays>` +
				'<payavailable>true</payavailable><meansofpayment>paymentfile</meansofpayment><paycode>SEPANLDD</paycode>' +
				'<ebilling>true</ebilling><ebillmail>invoices@example.com</ebillmail><substitutewith>1300</substitutewith>' +
				'<vatcode>VH</vatcode><collectmandate><id>MANDATE-001</id><signaturedate>20260115</signaturedate>' +
				'</collectmandate><collectionschema>b2b</collectionschema></financials>',
		);
		expect(request).toContain(
			'<creditmanagement><responsibleuser>JANSEN</responsibleuser><basecreditlimit>5000.00</basecreditlimit>' +
				'<sendreminder>email</sendreminder><reminderemail>finance@example.com</reminderemail>' +
				'<blocked>false</blocked><freetext1>true</freetext1><freetext2>RETAIL</freetext2><comment/>' +
				'</creditmanagement><remittanceadvice><sendtype>ByEmail</sendtype>' +
				'<sendmail>remittance@example.com</sendmail></remittanceadvice><invoicing>' +
				'<discountarticle>DISCOUNT</discountarticle></invoicing><addresses><address id="1" type="invoice" default="true">',
		);
		expect(request).toContain('<bank id="1" default="true"><ascription>Example Trading &amp; Co B.V.</ascription>');
		expect(request).toContain('<groups><group>RETAIL</group></groups>');
		// The posting rule that the changes leave out is deleted.
		expect(request).toContain(
			'<postingrules><postingrule id="1" status="deleted"><currency>EUR</currency><amount>125.00</amount>',
		);
		expect(request).toContain('<paymentconditions><paymentcondition><discountdays>8</discountdays>');
	});

	it('keeps a stored IBAN that no longer passes the check digits', async () => {
		const stored = customerRead.replaceAll('NL91ABNA0417164300', 'NL00ABNA0417164300');
		const { customers, requests } = client(xmlResponse(stored), xmlResponse(customerSave));

		await customers.update('1000', { name: 'Example Trading B.V.' });

		expect(processXmlRequest(requests[1]?.body)).toContain('<iban>NL00ABNA0417164300</iban>');
	});

	it('checks the input before any request', async () => {
		const { customers, requests } = client();
		const name = 'Example B.V.';

		await expect(customers.save({ name, banks: [{ iban: 'NL00ABNA0417164300' }] })).rejects.toThrow(
			'"NL00ABNA0417164300" is not a valid IBAN.',
		);
		await expect(
			customers.save({
				name,
				addresses: [
					{ type: 'invoice', default: true },
					{ type: 'postal', default: true },
				],
			}),
		).rejects.toThrow('A customer has at most one default address.');
		await expect(
			customers.save({ name, addresses: [{ type: 'invoice', email: '"John Doe"@example.com' }] }),
		).rejects.toThrow('is not an email address');
		await expect(customers.save({ name, addresses: [{ type: 'invoice', country: 'nl' }] })).rejects.toThrow(
			'is not a country code',
		);
		await expect(customers.save({ name, creditManagement: { sendReminder: 'email' } })).rejects.toThrow(
			'Reminders by email need an email address.',
		);
		await expect(customers.save({ name, remittanceAdvice: { sendType: 'ByEmail' } })).rejects.toThrow(
			'A remittance advice by email needs an email address.',
		);
		await expect(
			customers.save({ name, paymentConditions: [{ discountDays: 8, discountPercentage: '101' }] }),
		).rejects.toThrow('is not a discount percentage');
		await expect(customers.save({ name, financials: { dueDays: -1 } })).rejects.toThrow(
			'Due days must be a whole number of 0 or more',
		);
		await expect(customers.save({ name, postingRules: [{ deleted: true }] })).rejects.toThrow(
			'Only an existing posting rule (with an id) can be deleted.',
		);
		await expect(
			customers.save({ name, postingRules: [{ lines: [{ generalLedgerAccount: '8000', ratio: '1,5' }] }] }),
		).rejects.toThrow('is not a ratio');
		await expect(customers.save({ name: '' })).rejects.toThrow('Customer name must not be empty.');
		expect(requests).toHaveLength(0);
	});

	it('throws the ProcessXmlError when Twinfield refuses a customer', async () => {
		const { customers } = client(xmlResponse(customerSaveError));

		const error = await customers.save({ name: 'New Customer B.V.' }).catch((caught: unknown) => caught);

		expect(error).toBeInstanceOf(ProcessXmlError);
		expect(error).toHaveProperty('message', 'dimension/addresses/address/field4: Ongeldig btw-nummer.');
	});

	it('throws DimensionNotFoundError for an unknown customer and deletes one', async () => {
		const { customers } = client(xmlResponse(customerNotFound), xmlResponse(customerDelete));

		await expect(customers.get('9999')).rejects.toThrow(DimensionNotFoundError);
		await expect(customers.delete('1006')).resolves.toBe('deleted');
	});

	it('lists the customers changed since a moment', async () => {
		const { customers, requests } = client(jsonResponse(customersChanges));

		const page = await customers.changes('2026-03-01T00:00:00Z').get();

		expect(requests[0]?.url).toBe(
			`https://example.twinfield.com/Api/organisations/${organisation.id}/companies/${COMPANY_ID}/sales/customers/changes` +
				'?modifiedSince=2026-03-01T00%3A00%3A00Z',
		);
		expect(page.items[0]).toEqual({
			company,
			id: '41ba7620-966d-05f1-521d-f4e103ffbe41',
			name: 'Tdwzbjw cir Drqoej M.U.',
			status: 'active',
			modified: '2016-06-20T07:53:06.366381Z',
		});
		expect(page.total).toBe(306);
		expect(() => customers.changes('2026-03-01')).toThrow(TypeError);
		expect(() => customers.changes(new Date(Number.NaN))).toThrow('Changes since is not a valid moment.');
	});
});

describe('suppliers', () => {
	it('reads a supplier with its payment settings and bank accounts', async () => {
		const { suppliers } = client(xmlResponse(supplierFull));

		const supplier = await suppliers.get('2002');

		expect(supplier.financials).toEqual({
			dueDays: 14,
			payAvailable: true,
			meansOfPayment: 'paymentfile',
			payCode: 'SEPANLCT',
			balanceAccount: '1600',
			relationsReference: 'CUST-4711',
			vatCode: 'IH',
		});
		expect(supplier.banks[1]).toMatchObject({
			id: 2,
			blocked: true,
			iban: null,
			nationalBankCode: '401234',
			country: 'GB',
			wayOfPayment: 'cheque',
			payAddress: 'beneficiary',
		});
		expect(supplier).toMatchObject({
			activeUntil: { year: 2027, number: 12 },
			groups: ['2REL'],
			paymentConditions: [{ discountDays: 5, discountPercentage: '2.75' }],
		});
		expect(supplier).not.toHaveProperty('creditManagement');
	});

	it('reads posting rule lines without ratio', async () => {
		const { suppliers } = client(xmlResponse(supplierPostingRules), xmlResponse(supplierRead));

		const supplier = await suppliers.get('2001');

		expect(
			supplier.postingRules[0]?.lines.map((line) => [line.generalLedgerAccount, line.ratio, line.vatCode]),
		).toEqual([
			['3030', null, 'IL'],
			['3031', null, '#'],
		]);
		expect((await suppliers.get('2000')).code).toBe('2000');
	});

	it('creates a supplier paid by credit transfer', async () => {
		const { suppliers, requests } = client(xmlResponse(supplierNotFound), xmlResponse(supplierSave));

		await suppliers.create({
			code: '2010',
			name: 'New Supplier B.V.',
			financials: { meansOfPayment: 'paymentfile', payCode: 'SEPANLCT', relationsReference: 'CUST-4711' },
			banks: [{ default: true, iban: 'GB33BUKB20201555555555', wayOfPayment: 'cheque', payAddress: 'payer' }],
			postingRules: [
				{
					currency: 'EUR',
					amount: '121',
					lines: [{ generalLedgerAccount: '4500', ratio: '100', costCenter: '100', vatCode: 'IH' }],
				},
			],
			groups: ['2REL', '2REL'],
		});

		expect(processXmlRequest(requests[1]?.body)).toBe(
			'<dimension><office>1000</office><type>CRD</type><code>2010</code><name>New Supplier B.V.</name>' +
				`<financials>${FIXED_FINANCIALS}<payavailable>true</payavailable><meansofpayment>paymentfile</meansofpayment>` +
				'<paycode>SEPANLCT</paycode><relationsreference>CUST-4711</relationsreference></financials>' +
				'<banks><bank default="true"><ascription/><accountnumber/><address><field2/><field3/></address><bankname/>' +
				'<biccode/><city/><country/><iban>GB33BUKB20201555555555</iban><natbiccode/><postcode/><state/>' +
				'<wayofpayment>1</wayofpayment><payaddress>2</payaddress></bank></banks><groups><group>2REL</group></groups>' +
				'<postingrules><postingrule status="active"><currency>EUR</currency><amount>121.00</amount><description/>' +
				'<lines><line><office/><dimension1>4500</dimension1><dimension2>100</dimension2><dimension3/>' +
				'<ratio>100</ratio><vatcode>IH</vatcode><description/></line></lines></postingrule></postingrules>' +
				'</dimension>',
		);
	});

	it('clears the pay code when Twinfield pays by cheque or not at all', async () => {
		const { suppliers, requests } = client(xmlResponse(supplierSave), xmlResponse(supplierSave));

		await suppliers.save({ name: 'New Supplier B.V.', financials: { meansOfPayment: 'cheques', payCode: 'SEPANLCT' } });
		await suppliers.save({ name: 'New Supplier B.V.', financials: { meansOfPayment: 'none' } });

		expect(processXmlRequest(requests[0]?.body)).toContain(
			'<payavailable>true</payavailable><meansofpayment>cheques</meansofpayment><paycode/>',
		);
		expect(processXmlRequest(requests[1]?.body)).toContain(
			'<payavailable>false</payavailable><meansofpayment>none</meansofpayment><paycode/>',
		);
	});

	it('refuses a pay address without payment by cheque', async () => {
		const { suppliers } = client();

		await expect(
			suppliers.save({ name: 'New Supplier B.V.', banks: [{ wayOfPayment: 'normal', payAddress: 'payer' }] }),
		).rejects.toThrow('A pay address is only for payment by cheque');
	});

	it('updates the financials of a supplier, keeping the rest', async () => {
		const { suppliers, requests } = client(xmlResponse(supplierFull), xmlResponse(supplierSave));

		await suppliers.update('2002', { financials: { relationsReference: null } });

		const request = processXmlRequest(requests[1]?.body);

		expect(request).toContain(
			'<duedays>14</duedays><payavailable>true</payavailable><meansofpayment>paymentfile</meansofpayment>' +
				'<paycode>SEPANLCT</paycode><substitutewith>1600</substitutewith><relationsreference/><vatcode>IH</vatcode>',
		);
		expect(request).toContain('<postingrule id="1" status="active">');
		expect(request).toContain('<wayofpayment>1</wayofpayment><payaddress>3</payaddress>');
	});

	it('throws the ProcessXmlError for an unknown pay code, and hides a supplier in use', async () => {
		const { suppliers } = client(xmlResponse(supplierSaveError), xmlResponse(supplierDeleteHidden));

		await expect(suppliers.save({ name: 'New Supplier B.V.' })).rejects.toThrow(
			'dimension/financials/paycode: Betaalwijze UNKNOWN bestaat niet.',
		);
		await expect(suppliers.delete('2000')).resolves.toBe('hidden');
	});

	it('lists the suppliers changed since a Date', async () => {
		const { suppliers, requests } = client(jsonResponse(suppliersChanges));

		const items = await suppliers
			.changes(new Date(Date.UTC(2026, 2, 1)))
			.limit(2)
			.get();

		expect(requests[0]?.url).toContain(
			'/purchase/suppliers/changes?modifiedSince=2026-03-01T00%3A00%3A00.000Z&limit=2',
		);
		expect(items.items).toHaveLength(2);
	});
});

describe('isValidEmailAddress', () => {
	it('follows the rules of Twinfield', () => {
		expect(isValidEmailAddress('john.doe@example.com')).toBe(true);
		expect(isValidEmailAddress(' john@example_co.com ')).toBe(true);
		expect(isValidEmailAddress('"John Doe"@example.com')).toBe(false);
		expect(isValidEmailAddress('.john@example.com')).toBe(false);
		expect(isValidEmailAddress('john@example..com')).toBe(false);
		expect(isValidEmailAddress('john')).toBe(false);
	});
});
