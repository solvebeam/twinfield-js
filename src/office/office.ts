import { UnexpectedResponseError } from '../errors.js';
import type { Organisation } from '../organisation.js';
import type { XmlReader } from '../process-xml/xml-reader.js';

/**
 * A Twinfield office (company, administration) with all its settings, as Twinfield returns it.
 *
 * ```ts
 * const office = await twinfield.offices.get('1000');
 * console.log(office.general.baseCurrency.code, office.systemDimensions.accountsReceivable?.code);
 * ```
 *
 * Offices are read-only in the API. Settings that are not set are `null`.
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/offices
 */
export interface Office {
	/** The organisation the office belongs to; the office code is only unique within it. */
	readonly organisation: Organisation;
	/** E.g. `1000`; pass it (or this object) to `twinfield.company()`. */
	readonly code: string;
	readonly name: string;
	readonly shortName: string | null;
	readonly status: OfficeStatus;
	/** `yyyy-mm-ddThh:mm:ss` in the local time of Twinfield. */
	readonly created: string;
	/** The last change of the settings, `yyyy-mm-ddThh:mm:ss` in the local time of Twinfield. */
	readonly modified: string;
	/** The number of times the settings were changed. */
	readonly touched: number;
	/** The user who last changed the settings. */
	readonly user: NamedReference;
	readonly general: OfficeGeneral;
	readonly systemDimensions: SystemDimensions;
	readonly systemDimensionTypes: SystemDimensionTypes;
	readonly creditManagement: CreditManagement;
	readonly vatManagement: VatManagement;
	readonly fixedAssets: FixedAssetSettings;
	readonly intercompany: Intercompany;
	readonly regional: RegionalSettings;
	/** Settings Twinfield does not allow to change now, e.g. `lockedFields.includes(OfficeField.DeclarationTimeframe)`. */
	readonly lockedFields: readonly OfficeField[];
}

/** Status of an office (`office/@status`). Live responses only have `active`. */
export type OfficeStatus = 'active';

/** Type of an office (`general/type`). Twinfield does not document the values; these are the ones seen live. */
export type OfficeType = 'accountantinternal' | 'accountantexternal';

/** How the payment discount is calculated (`general/paymentdiscount`). */
export type PaymentDiscount = 'vatexclusive' | 'vatinclusive';

/** Whether the office has intercompany relations (`intercompany/@status`): none, outgoing and/or incoming. */
export type IntercompanyStatus = 'none' | 'both' | 'out' | 'in';

export type SortOrder = 'ascending' | 'descending';

/**
 * A setting of an office that Twinfield can lock (`@locked`), e.g. the VAT declaration period once declarations
 * were filed. The value is the path of the element within `<office>`.
 */
export const OfficeField = {
	Template: 'general/template',
	TemplateOffice: 'general/templateoffice',
	Country: 'general/address/country',
	DeclarationTimeframe: 'vatmanagement/decltimeframe',
	StartingQuarter: 'vatmanagement/startingquarter',
	VatRollover: 'vatmanagement/vatrollover',
	FiscalYearTimeframeStart: 'vatmanagement/fiscalyeartimeframestart',
	AccountingScheme: 'vatmanagement/accountingscheme',
} as const;

export type OfficeField = (typeof OfficeField)[keyof typeof OfficeField];

/** A code with the name Twinfield adds to it: `<basecurrency name="Euro" shortname="Euro">EUR</basecurrency>`. */
export interface NamedReference {
	readonly code: string;
	/** `null` when Twinfield gives an empty name, e.g. for a bank book code that no longer exists. */
	readonly name: string | null;
	/** `null` when empty or not given. */
	readonly shortName: string | null;
}

/** A dimension with its type: `<dim1 name="…" dimensiontype="BAS">16401</dim1>`. */
export interface DimensionReference {
	/** E.g. `1300` (a ledger account) or `1000` (a customer). */
	readonly code: string;
	/** E.g. `BAS`, `PNL`, `DEB` or `CRD`; `null` when Twinfield leaves it out. */
	readonly type: string | null;
	readonly name: string | null;
}

/** General settings of an office (`general`): currencies, registration numbers, defaults and address. */
export interface OfficeGeneral {
	/** The currency of the books, e.g. `EUR`. */
	readonly baseCurrency: NamedReference;
	readonly reportingCurrency: NamedReference | null;
	readonly type: OfficeType;
	readonly demo: boolean;
	/** E.g. `NL001234567B01`. */
	readonly vatNumber: string | null;
	/** VAT number as sole trader (`soletradervatnumber`). */
	readonly soleTraderVatNumber: string | null;
	/** Chamber of commerce number (`cocnumber`). */
	readonly cocNumber: string | null;
	/** Empty in all live responses. */
	readonly currentYear: number | null;
	/** Empty in all live responses. */
	readonly currentPeriod: number | null;
	/** Empty in all live responses. */
	readonly numberOfPeriods: number | null;
	/** The last closed financial year; `null` when no year is closed (Twinfield returns `0`). */
	readonly lastClosedYear: number | null;
	/** SEPA creditor identifier for direct debits, e.g. `NL00ZZZ123456780000`. */
	readonly creditorIdentifier: string | null;
	/** The default bank book, e.g. `BNK`. Its name is `null` when the bank book does not exist. */
	readonly defaultBank: NamedReference | null;
	/** The default matching (`defaultmatching`), e.g. `070`. */
	readonly defaultMatching: NamedReference | null;
	/** The region code of the office within the organisation. */
	readonly region: string | null;
	/** The code of the general ledger account hierarchy, e.g. `STANDARD`. */
	readonly hierarchy: string | null;
	/** Whether the office is a template for new offices. */
	readonly template: boolean;
	/** The office this office was created from. */
	readonly templateOffice: NamedReference | null;
	/** Whether dimension names may be changed (`editdimensionname`). */
	readonly editDimensionName: boolean;
	/** Whether a dimension type may have more than one control account. */
	readonly allowMultipleControlAccounts: boolean;
	readonly paymentDiscount: PaymentDiscount;
	/** VAT scheme, e.g. `invoice`. */
	readonly scheme: string;
	/** `allowicmt940`; not documented by Twinfield. */
	readonly allowIcMt940: boolean;
	/** `lockwordinv`; not documented by Twinfield. */
	readonly lockWordInvoice: boolean;
	/** SIC major group code; `null` when not set (Twinfield returns `0`). */
	readonly sicMajorGroup: string | null;
	readonly address: OfficeAddress;
}

/** The address of an office (`general/address`). `field1`–`field6` are free lines; usually `field1` is the street. */
export interface OfficeAddress {
	readonly field1: string | null;
	readonly field2: string | null;
	readonly field3: string | null;
	readonly field4: string | null;
	readonly field5: string | null;
	readonly field6: string | null;
	readonly postcode: string | null;
	readonly city: string | null;
	/** E.g. `NL` with name `Nederland`. */
	readonly country: NamedReference | null;
	readonly telephone: string | null;
	readonly fax: string | null;
}

/** A dimension the office uses for a system purpose, e.g. the accounts receivable control account. */
export interface SystemDimension {
	/** E.g. a general ledger account `13000` or a cost center `00000`. */
	readonly code: string;
	readonly name: string | null;
	/** Whether the setting can no longer be changed, e.g. because it is in use. */
	readonly readOnly: boolean;
}

/** A pair of system dimensions for debit and credit amounts, e.g. the accounts for exchange differences. */
export interface DebitCredit {
	readonly debit: SystemDimension | null;
	readonly credit: SystemDimension | null;
}

/** The dimensions the office uses for system purposes (`systemdimensions`), e.g. the control accounts. */
export interface SystemDimensions {
	/** Control account for customers (`accountsreceivable`). */
	readonly accountsReceivable: SystemDimension | null;
	/** Control account for suppliers (`accountspayable`). */
	readonly accountsPayable: SystemDimension | null;
	/** Suspense account (`suspenceaccount`). */
	readonly suspenseAccount: SystemDimension | null;
	/** Work in progress (`workingprogress`). */
	readonly workInProgress: SystemDimension | null;
	/** Profit taking on projects (`profitriseprojects`). */
	readonly profitRiseProjects: SystemDimension | null;
	/** The default turnover account. */
	readonly turnover: SystemDimension | null;
	readonly exchangeDifference: DebitCredit;
	readonly paymentDifference: DebitCredit;
	/** Payment discount accounts. */
	readonly discount: DebitCredit;
	/** `teqcostcenter`; not documented by Twinfield. */
	readonly teqCostCenter: SystemDimension | null;
	/** The default cost center of fixed assets (`astcostcenter`). */
	readonly assetCostCenter: SystemDimension | null;
	/** The account for the result of the year in the opening balance (`openingbalance`). */
	readonly openingBalance: SystemDimension | null;
	/** The contra account for closing the profit and loss (`closepnl`). */
	readonly closeProfitAndLoss: SystemDimension | null;
	/** `forbalynd`; not documented by Twinfield. */
	readonly forBalYnd: SystemDimension | null;
}

/** The dimension types the office uses for each purpose (`systemdimensiontypes`), e.g. `DEB` for customers. */
export interface SystemDimensionTypes {
	readonly accountsReceivable: NamedReference;
	readonly accountsPayable: NamedReference;
	readonly balance: NamedReference;
	readonly profitAndLoss: NamedReference;
	readonly fixedAssets: NamedReference;
	readonly projects: NamedReference;
	readonly costCenters: NamedReference;
	readonly activities: NamedReference;
}

/** A sort field of the credit management lists, e.g. `fin.trs.line.datedue` ascending. */
export interface SortField {
	/** A browse field, e.g. `fin.trs.line.datedue`. */
	readonly field: string;
	readonly order: SortOrder;
}

/** When open invoices show up in the credit management lists, and how those lists are built (`creditmanagement`). */
export interface CreditManagement {
	/** Days after the due date before an invoice shows up (`daysafterduedate`). */
	readonly daysAfterDueDate: number;
	/** The minimum open amount for that (`daysafterduedatevalue`), e.g. `'25.00'`. */
	readonly daysAfterDueDateAmount: string;
	/** Days after a part payment before the invoice shows up again (`daysafterpartpayment`). */
	readonly daysAfterPartPayment: number;
	/** The browse for the call list (`invoicebrowse`), e.g. `160`. */
	readonly invoiceBrowse: NamedReference;
	/** The browse with the details per invoice (`invoiceexplodebrowse`), e.g. `161`. */
	readonly invoiceExplodeBrowse: NamedReference;
	/** Browse fields by position (`prompt/@id`); empty positions are left out. */
	readonly prompts: Readonly<Record<number, string>>;
	/** Sort fields in order (`field/@id`); empty positions are left out. */
	readonly sort: readonly SortField[];
}

/** A contact for the VAT declarations (`vatmanagement/txp`, `int` or `seb`). */
export interface VatContact {
	/** Identification (`cpid`), e.g. the VAT number without country code for the taxpayer. */
	readonly id: string | null;
	/** Identification as sole trader (`cpid_st`); only the taxpayer has it. */
	readonly soleTraderId: string | null;
	readonly name: string | null;
	readonly telephone: string | null;
}

/**
 * VAT settings of the office (`vatmanagement`). Twinfield does not document the values of the timeframes; live
 * the declaration and ICP timeframes are `0`, `1` (most offices) or `2`, and the starting quarter `21` or `30`.
 */
export interface VatManagement {
	/** The taxpayer (`txp`): the office itself. */
	readonly taxpayer: VatContact;
	/** The intermediary (`int`) that files the declarations, e.g. the accountant. */
	readonly intermediary: VatContact;
	/** The `seb` contact; not documented by Twinfield and empty in live responses. */
	readonly seb: VatContact;
	/** The fiscal unity the office is part of. */
	readonly taxGroup: NamedReference | null;
	/** VAT declaration period (`decltimeframe`). */
	readonly declarationTimeframe: number;
	readonly startingQuarter: number;
	/** ICP declaration period (`icptimeframe`). */
	readonly icpTimeframe: number;
	readonly mayEstimate: boolean;
	readonly includeProvisionalPurchaseOrSalesTransactions: boolean;
	readonly includeProvisionalCashOrBankTransactions: boolean;
	readonly includeProvisionalJournalTransactions: boolean;
	/** Carry over the VAT balance to the next declaration (`vatrollover`). */
	readonly vatRollover: boolean;
	/** The first period of the fiscal year for the declarations (`fiscalyeartimeframestart`). */
	readonly fiscalYearTimeframeStart: number;
	/** The default gateway for filing (`defgwytype`), e.g. `DIGIPOORT`. */
	readonly defaultGatewayType: string | null;
	/** The default gateway certificate (`defgwycode`). */
	readonly defaultGatewayCode: string | null;
	/** E.g. `invoicebased`: VAT is due on invoicing (`accountingscheme`). */
	readonly accountingScheme: string;
}

/** The fixed asset settings of the classic fixed assets module (`fixedassets`). */
export interface FixedAssetSettings {
	/** The transaction type of depreciation transactions, e.g. `ACTIVA`. */
	readonly transaction: NamedReference;
	readonly browsePurchase: NamedReference;
	readonly browseDepreciate: NamedReference;
	/** Twinfield gives no name. */
	readonly browseReconcile: string;
}

/** An intercompany relation with another office (`intercompany/outs/out` or `ins/in`). */
export interface IntercompanyRelation {
	/** The other office. Its name is `null` when the user has no access to it. */
	readonly office: NamedReference;
	/** The transaction type of incoming relations, e.g. `RC`; `null` for outgoing ones. */
	readonly transaction: NamedReference | null;
	/** A general ledger account, e.g. `16401`. */
	readonly dimension1: DimensionReference | null;
	readonly dimension2: DimensionReference | null;
	readonly dimension3: DimensionReference | null;
	readonly description: string | null;
	/** Whether the relation runs through another office, see `indirectOffice`. */
	readonly indirect: boolean;
	/** The office in between for an indirect outgoing relation; `null` when not set, and for incoming ones. */
	readonly indirectOffice: NamedReference | null;
}

export interface Intercompany {
	readonly status: IntercompanyStatus;
	readonly outgoing: readonly IntercompanyRelation[];
	readonly incoming: readonly IntercompanyRelation[];
}

/** How the office shows dates and numbers in Twinfield (`regional`). The API always uses `yyyymmdd` and `.`. */
export interface RegionalSettings {
	/** E.g. `dd/mm/yyyy`. */
	readonly dateFormat: string;
	readonly thousandsSeparator: string;
	readonly decimalSeparator: string;
}

/**
 * Maps the `<office>` root of a read response.
 *
 * @param organisation The organisation of the access token: Twinfield leaves it out of the response.
 */
export function officeFromXml(office: XmlReader, organisation: Organisation): Office {
	const lockedFields = Object.values(OfficeField).filter((field) =>
		field
			.split('/')
			.reduce((element, name) => element.child(name), office)
			.boolAttribute('locked'),
	);
	const touched = office.int('touched');

	if (touched < 0) {
		throw office.child('touched').invalid('0 or more');
	}

	return {
		organisation,
		code: office.string('code'),
		name: office.string('name'),
		// The short name is optional in Twinfield.
		shortName: office.nullableString('shortname'),
		status: office.enumAttribute('status', ['active'] as const),
		created: office.dateTime('created'),
		modified: office.dateTime('modified'),
		touched,
		user: namedReference(office.child('user')),
		general: general(office.child('general')),
		systemDimensions: systemDimensions(office.child('systemdimensions')),
		systemDimensionTypes: systemDimensionTypes(office.child('systemdimensiontypes')),
		creditManagement: creditManagement(office.child('creditmanagement')),
		vatManagement: vatManagement(office.child('vatmanagement')),
		fixedAssets: fixedAssets(office.child('fixedassets')),
		intercompany: intercompany(office.child('intercompany')),
		regional: regional(office.child('regional')),
		lockedFields,
	};
}

function general(general: XmlReader): OfficeGeneral {
	const lastClosedYear = general.int('lastclosedyear');
	const sicMajorGroup = general.string('sicmajorgroup');
	const result: OfficeGeneral = {
		baseCurrency: namedReference(general.child('basecurrency')),
		reportingCurrency: nullableNamedReference(general.child('reportingcurrency')),
		type: general.enum('type', ['accountantinternal', 'accountantexternal'] as const),
		demo: general.bool('demo'),
		vatNumber: general.nullableString('vatnumber'),
		soleTraderVatNumber: general.nullableString('soletradervatnumber'),
		cocNumber: general.nullableString('cocnumber'),
		currentYear: general.nullableInt('currentyear'),
		currentPeriod: general.nullableInt('currentperiod'),
		numberOfPeriods: general.nullableInt('numberofperiods'),
		lastClosedYear: lastClosedYear === 0 ? null : lastClosedYear,
		creditorIdentifier: general.nullableString('creditoridentifier'),
		defaultBank: nullableNamedReference(general.child('defaultbank')),
		defaultMatching: nullableNamedReference(general.child('defaultmatching')),
		region: general.nullableString('region'),
		hierarchy: general.nullableString('hierarchy'),
		template: general.bool('template'),
		templateOffice: nullableNamedReference(general.child('templateoffice')),
		editDimensionName: general.bool('editdimensionname'),
		allowMultipleControlAccounts: general.bool('allowmultiplecontrolaccounts'),
		paymentDiscount: general.enum('paymentdiscount', ['vatexclusive', 'vatinclusive'] as const),
		scheme: general.string('scheme'),
		allowIcMt940: general.bool('allowicmt940'),
		lockWordInvoice: general.bool('lockwordinv'),
		sicMajorGroup: sicMajorGroup === '0' ? null : sicMajorGroup,
		address: address(general.child('address')),
	};

	const positive = {
		currentyear: result.currentYear,
		currentperiod: result.currentPeriod,
		numberofperiods: result.numberOfPeriods,
		lastclosedyear: result.lastClosedYear,
	};

	for (const [name, value] of Object.entries(positive)) {
		if (value !== null && value < 1) {
			throw general.child(name).invalid('1 or more');
		}
	}

	return result;
}

function address(address: XmlReader): OfficeAddress {
	return {
		field1: address.nullableString('field1'),
		field2: address.nullableString('field2'),
		field3: address.nullableString('field3'),
		field4: address.nullableString('field4'),
		field5: address.nullableString('field5'),
		field6: address.nullableString('field6'),
		postcode: address.nullableString('postcode'),
		city: address.nullableString('city'),
		country: nullableNamedReference(address.child('country')),
		telephone: address.nullableString('telephone'),
		fax: address.nullableString('fax'),
	};
}

function systemDimensions(dimensions: XmlReader): SystemDimensions {
	const dimension = (name: string): SystemDimension | null => systemDimension(dimensions.child(name));
	const debitCredit = (name: string): DebitCredit => ({
		debit: systemDimension(dimensions.child(name).child('debit')),
		credit: systemDimension(dimensions.child(name).child('credit')),
	});

	return {
		accountsReceivable: dimension('accountsreceivable'),
		accountsPayable: dimension('accountspayable'),
		suspenseAccount: dimension('suspenceaccount'),
		workInProgress: dimension('workingprogress'),
		profitRiseProjects: dimension('profitriseprojects'),
		turnover: dimension('turnover'),
		exchangeDifference: debitCredit('exchangedifference'),
		paymentDifference: debitCredit('paymentdifference'),
		discount: debitCredit('discount'),
		teqCostCenter: dimension('teqcostcenter'),
		assetCostCenter: dimension('astcostcenter'),
		openingBalance: dimension('openingbalance'),
		closeProfitAndLoss: dimension('closepnl'),
		forBalYnd: dimension('forbalynd'),
	};
}

/** `null` for an empty element: the system dimension is not set, which is valid in Twinfield. */
function systemDimension(element: XmlReader): SystemDimension | null {
	if (element.text() === '') {
		return null;
	}

	return {
		code: element.text(),
		name: emptyToNull(element.attribute('name')),
		readOnly: element.boolAttribute('readonly'),
	};
}

function systemDimensionTypes(types: XmlReader): SystemDimensionTypes {
	const type = (name: string): NamedReference => namedReference(types.child(name));

	return {
		accountsReceivable: type('accountsreceivable'),
		accountsPayable: type('accountspayable'),
		balance: type('balance'),
		profitAndLoss: type('profitandloss'),
		fixedAssets: type('fixedassets'),
		projects: type('projects'),
		costCenters: type('costcenters'),
		activities: type('activities'),
	};
}

function creditManagement(creditManagement: XmlReader): CreditManagement {
	const prompts = new Map<number, string>();

	for (const prompt of creditManagement.child('prompts').list('prompt')) {
		const id = prompt.intAttribute('id');

		if (prompts.has(id)) {
			throw new UnexpectedResponseError(`${prompt.path}/@id ${id} is not unique.`);
		}

		// An empty prompt is an unused position.
		if (prompt.text() !== '') {
			prompts.set(id, prompt.text());
		}
	}

	const sort = new Map<number, SortField>();

	for (const field of creditManagement.child('sort').list('field')) {
		// An empty field is an unused sort position.
		if (field.text() !== '') {
			sort.set(field.intAttribute('id'), {
				field: field.text(),
				order: field.enumAttribute('order', ['ascending', 'descending'] as const),
			});
		}
	}

	const byId = <T>(entries: Map<number, T>): [number, T][] => [...entries].sort(([a], [b]) => a - b);

	return {
		daysAfterDueDate: creditManagement.int('daysafterduedate'),
		daysAfterDueDateAmount: creditManagement.amount('daysafterduedatevalue'),
		daysAfterPartPayment: creditManagement.int('daysafterpartpayment'),
		invoiceBrowse: namedReference(creditManagement.child('invoicebrowse')),
		invoiceExplodeBrowse: namedReference(creditManagement.child('invoiceexplodebrowse')),
		prompts: Object.fromEntries(byId(prompts)),
		sort: byId(sort).map(([, field]) => field),
	};
}

function vatManagement(vat: XmlReader): VatManagement {
	return {
		taxpayer: vatContact(vat.child('txp'), true),
		intermediary: vatContact(vat.child('int'), false),
		seb: vatContact(vat.child('seb'), false),
		// Only a name attribute: <taxgroup name="Fiscal unity Example">013</taxgroup>.
		taxGroup: nullableNamedReference(vat.child('taxgroup'), false),
		declarationTimeframe: vat.int('decltimeframe'),
		startingQuarter: vat.int('startingquarter'),
		icpTimeframe: vat.int('icptimeframe'),
		mayEstimate: zeroOne(vat.child('mayestimate')),
		includeProvisionalPurchaseOrSalesTransactions: capitalisedBool(
			vat.child('includepurchaseorsalesprovisionaltransactions'),
		),
		includeProvisionalCashOrBankTransactions: capitalisedBool(vat.child('includecashorbankprovisionaltransactions')),
		includeProvisionalJournalTransactions: capitalisedBool(vat.child('includejournalprovisionaltransactions')),
		vatRollover: capitalisedBool(vat.child('vatrollover')),
		fiscalYearTimeframeStart: vat.int('fiscalyeartimeframestart'),
		defaultGatewayType: vat.nullableString('defgwytype'),
		defaultGatewayCode: vat.nullableString('defgwycode'),
		accountingScheme: vat.string('accountingscheme'),
	};
}

function vatContact(contact: XmlReader, hasSoleTraderId: boolean): VatContact {
	return {
		id: contact.nullableString('cpid'),
		soleTraderId: hasSoleTraderId ? contact.nullableString('cpid_st') : null,
		name: contact.nullableString('cpname'),
		telephone: contact.nullableString('cptel'),
	};
}

/** Unlike the rest of the response, these booleans are written as `True` and `False`. */
function capitalisedBool(element: XmlReader): boolean {
	switch (element.text()) {
		case 'True':
			return true;
		case 'False':
			return false;
		default:
			throw element.invalid('True or False');
	}
}

function zeroOne(element: XmlReader): boolean {
	switch (element.text()) {
		case '1':
			return true;
		case '0':
			return false;
		default:
			throw element.invalid('0 or 1');
	}
}

function fixedAssets(fixedAssets: XmlReader): FixedAssetSettings {
	return {
		transaction: namedReference(fixedAssets.child('transaction')),
		browsePurchase: namedReference(fixedAssets.child('browsepurchase')),
		browseDepreciate: namedReference(fixedAssets.child('browsedepreciate')),
		browseReconcile: fixedAssets.string('browsereconcile'),
	};
}

function intercompany(intercompany: XmlReader): Intercompany {
	return {
		status: intercompany.enumAttribute('status', ['none', 'both', 'out', 'in'] as const),
		outgoing: intercompany
			.child('outs')
			.list('out')
			.map((relation) => intercompanyRelation(relation, true)),
		incoming: intercompany
			.child('ins')
			.list('in')
			.map((relation) => intercompanyRelation(relation, false)),
	};
}

/** Outgoing relations (`<out>`) have an `indirectoffice` element, incoming ones (`<in>`) a `transaction` element. */
function intercompanyRelation(relation: XmlReader, outgoing: boolean): IntercompanyRelation {
	return {
		office: namedReference(relation.child('office')),
		transaction: outgoing ? null : namedReference(relation.child('transaction')),
		dimension1: dimensionReference(relation.child('dim1')),
		dimension2: dimensionReference(relation.child('dim2')),
		dimension3: dimensionReference(relation.child('dim3')),
		description: relation.nullableString('description'),
		indirect: relation.bool('indirect'),
		indirectOffice: outgoing ? nullableNamedReference(relation.child('indirectoffice')) : null,
	};
}

/** `<dim1 name="…" shortname="" dimensiontype="BAS">16401</dim1>`; `null` when empty. */
function dimensionReference(dimension: XmlReader): DimensionReference | null {
	if (dimension.text() === '') {
		return null;
	}

	return {
		code: dimension.text(),
		type: emptyToNull(dimension.attribute('dimensiontype')),
		name: emptyToNull(dimension.attribute('name')),
	};
}

function regional(regional: XmlReader): RegionalSettings {
	return {
		dateFormat: regional.string('dateformat'),
		thousandsSeparator: regional.string('thousandsep'),
		decimalSeparator: regional.string('decimalsep'),
	};
}

/** From an element with a code and `name` and `shortname` attributes. */
function namedReference(element: XmlReader, hasShortName = true): NamedReference {
	if (element.text() === '') {
		throw element.invalid('a code');
	}

	return {
		code: element.text(),
		name: emptyToNull(element.attribute('name')),
		shortName: hasShortName ? emptyToNull(element.attribute('shortname')) : null,
	};
}

/** `null` for an empty element: the setting is not set, which is valid in Twinfield. */
function nullableNamedReference(element: XmlReader, hasShortName = true): NamedReference | null {
	return element.text() === '' ? null : namedReference(element, hasShortName);
}

function emptyToNull(value: string): string | null {
	return value === '' ? null : value;
}
