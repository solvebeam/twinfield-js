import { checkTimeout, untilAborted, withTimeout } from './abort.js';
import { ActivityResource } from './activity/activity-resource.js';
import { ArticleResource } from './article/article-resource.js';
import type { AccessTokenProvider, Session } from './auth/access-token-provider.js';
import { BankBookResource } from './bank-book/bank-book-resource.js';
import { BankFeedResource } from './bank-feed/bank-feed-resource.js';
import { BankTransactionResource } from './bank-transaction/bank-transaction-resource.js';
import type { BrowseCode } from './browse-data/browse-code.js';
import { BrowseDefinitionResource } from './browse-data/browse-definition.js';
import { BrowseQuery } from './browse-data/browse-query.js';
import { BudgetResource } from './budget/budget-resource.js';
import { SpreadingTemplateResource } from './budget/spreading-template.js';
import { CashBookResource } from './cash-book/cash-book-resource.js';
import { CashTransactionResource } from './cash-transaction/cash-transaction-resource.js';
import { AssetMethodResource } from './classic-fixed-asset/asset-method-resource.js';
import { ClassicFixedAssetResource } from './classic-fixed-asset/classic-fixed-asset-resource.js';
import { buildCommandQueryEnvelope, type CommandQuery, commandQueryAction } from './command-query/command-query.js';
import { ResultReader } from './command-query/result-reader.js';
import { CompanyError, requireCompanyCode } from './company-error.js';
import { CostCenterResource } from './cost-center/cost-center-resource.js';
import { CurrencyResource } from './currency/currency-resource.js';
import { CustomerResource } from './customer/customer-resource.js';
import { DeclarationResource } from './declaration/declaration-resource.js';
import { DeletedTransactionResource } from './deleted-transaction/deleted-transaction-resource.js';
import { DimensionGroupResource } from './dimension-group/dimension-group-resource.js';
import { DimensionTypeResource } from './dimension-type/dimension-type-resource.js';
import { ElectronicBankStatementResource } from './electronic-bank-statement/electronic-bank-statement-resource.js';
import { UntrustedClusterUrlError } from './errors.js';
import { FinderQuery } from './finder/finder.js';
import type { FinderType } from './finder/finder-type.js';
import { FixedAssetResource } from './fixed-asset/fixed-asset-resource.js';
import { GeneralLedgerAccountResource } from './general-ledger-account/general-ledger-account-resource.js';
import { HierarchyResource } from './hierarchy/hierarchy-resource.js';
import { JournalTransactionResource } from './journal-transaction/journal-transaction-resource.js';
import { LedgerAccountResource } from './ledger-account/ledger-account-resource.js';
import { MatchingResource } from './matching/matching-resource.js';
import { OfficeResource } from './office/office-resource.js';
import { type CompanyReference, type Organisation, sameOrganisation } from './organisation.js';
import { PayAndCollectResource } from './pay-and-collect/pay-and-collect-resource.js';
import { PeriodResource } from './period/period-resource.js';
import { PostingRuleResource } from './posting-rule/posting-rule-resource.js';
import { type ProcessXmlMessage, ProcessXmlResult } from './process-xml/process-xml.js';
import { processXmlString } from './process-xml/process-xml-string.js';
import { ProjectResource } from './project/project-resource.js';
import { PurchaseTransactionResource } from './purchase-transaction/purchase-transaction-resource.js';
import { RateResource } from './rate/rate-resource.js';
import { encodeJsonBody, type JsonBody } from './rest/json-body.js';
import { RestClient, type RestResponse } from './rest/rest-client.js';
import type { RestQueryValue } from './rest/rest-search.js';
import { ReversalTransactionResource } from './reversal-transaction/reversal-transaction-resource.js';
import { SalesArticleResource } from './sales-article/sales-article-resource.js';
import { SalesInvoiceResource } from './sales-invoice/sales-invoice-resource.js';
import { SalesTransactionResource } from './sales-transaction/sales-transaction-resource.js';
import type { XmlFragment } from './soap/envelope.js';
import { ErrorCode } from './soap/error-codes.js';
import { AccessDeniedError, ClassicServiceFaultError } from './soap/errors.js';
import type { RateLimit } from './soap/rate-limit.js';
import { SoapClient, type SoapPayload } from './soap/soap-client.js';
import { SpreadTransactionResource } from './spread-transaction/spread-transaction-resource.js';
import { SupplierResource } from './supplier/supplier-resource.js';
import { TimeEntryResource } from './time-entry/time-entry-resource.js';
import { TransactionBlockedValueResource } from './transaction-blocked-value/transaction-blocked-value-resource.js';
import { UserResource } from './user/user-resource.js';
import { VatCodeResource } from './vat-code/vat-code-resource.js';

export interface TwinfieldOptions {
	/** Where access tokens come from, e.g. a {@link RefreshTokenProvider}. */
	tokens: AccessTokenProvider;
	/** Defaults to the global `fetch`. Pass one to add logging, retries or a test double. */
	fetch?: typeof fetch | undefined;
	/**
	 * Whether to send the access token to this cluster URL. By default only `https` on `twinfield.com` or one of its
	 * subdomains, e.g. `https://api.accounting.twinfield.com`: a provider or cache that hands out another URL would
	 * leak the token. Pass your own check for a proxy, e.g. `(url) => url.host === 'twinfield-proxy.internal'`.
	 */
	isTrustedClusterUrl?: ((url: URL) => boolean) | undefined;
	/**
	 * Milliseconds that one request to Twinfield may take, e.g. `120_000`; a request that takes longer fails with a
	 * `DOMException` named `TimeoutError`. No timeout by default: a large ProcessXml request can take minutes.
	 */
	timeout?: number | undefined;
	/**
	 * Called with the warnings of a ProcessXml request that Twinfield processed, e.g. that the date of a saved
	 * transaction is in another period: the resources return what was saved, without the warnings. Called before
	 * the result is returned; an error it throws is ignored, so a saved change is never reported as failed. Warnings
	 * of a refused request are in the {@link ProcessXmlError}. See also {@link Twinfield.withWarningHandler}.
	 */
	onWarnings?: WarningHandler | undefined;
}

/** Receives the warnings of a ProcessXml request that Twinfield processed, with the whole result. */
export type WarningHandler = (warnings: readonly ProcessXmlMessage[], result: ProcessXmlResult) => void;

/** `https` on `twinfield.com` or a subdomain of it. */
function isTwinfieldUrl(url: URL): boolean {
	return url.protocol === 'https:' && (url.hostname === 'twinfield.com' || url.hostname.endsWith('.twinfield.com'));
}

/** Shared by a client and all clients that come from it with `company()` and `withoutCompany()`. */
interface SharedState {
	readonly tokens: AccessTokenProvider;
	readonly soap: SoapClient;
	readonly rest: RestClient;
	/** Company GUIDs by company code, so they are looked up at most once. */
	readonly companyIds: Map<string, string>;
	/** A running lookup of the company GUIDs, shared by concurrent callers. */
	companyIdsLookup: Promise<void> | undefined;
	lastRateLimit: RateLimit | undefined;
	readonly isTrustedClusterUrl: (url: URL) => boolean;
	readonly timeout: number | undefined;
	/** Cluster URLs that passed the check, without trailing slash. */
	readonly trustedClusterUrls: Set<string>;
}

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Options of {@link Twinfield.rest}. */
export interface RestRequestOptions {
	readonly query?: Readonly<Record<string, RestQueryValue>> | undefined;
	readonly body?: JsonBody | FormData | undefined;
	readonly headers?: Readonly<Record<string, string>> | undefined;
	readonly signal?: AbortSignal | undefined;
	/** `manual` to get a redirect (3xx, or status 0 in a browser) instead of following it. */
	readonly redirect?: RequestRedirect | undefined;
}

/**
 * The Twinfield client. Every call asks the token provider for a session, so a long-lived client keeps working
 * when tokens are refreshed.
 *
 * ```ts
 * const twinfield = new Twinfield({ tokens: new RefreshTokenProvider({ oauth, refreshToken }) });
 * const offices = await twinfield.offices.list();
 *
 * const company = twinfield.company('1000'); // a client for one office
 * const office = await company.offices.current();
 * ```
 *
 * A client is immutable: `company()` returns a new client, which shares the token provider, the HTTP client and
 * {@link lastRateLimit} with this one.
 */
/** The state `#with()` hands to the next client, so that it does not make its own SOAP and REST clients. */
let inheritedState: SharedState | undefined;

export class Twinfield {
	/** Offices (companies) the user has access to: list, search and read their settings. */
	get offices(): OfficeResource {
		return this.#resource('offices', () => new OfficeResource(this));
	}

	/** Years and periods of the company: list, read, open, close and create. */
	get periods(): PeriodResource {
		return this.#resource('periods', () => new PeriodResource(this));
	}

	/** Balance sheet accounts (`BAS`) of the company: search, read, create, change and delete. */
	get balanceSheetAccounts(): GeneralLedgerAccountResource {
		return this.#resource('balanceSheetAccounts', () => new GeneralLedgerAccountResource(this, 'BAS'));
	}

	/** Profit and loss accounts (`PNL`) of the company: search, read, create, change and delete. */
	get profitAndLossAccounts(): GeneralLedgerAccountResource {
		return this.#resource('profitAndLossAccounts', () => new GeneralLedgerAccountResource(this, 'PNL'));
	}

	/** Dimension types of the company (`BAS`, `DEB`, `KPL`, …): search, read and change their name, mask and labels. */
	get dimensionTypes(): DimensionTypeResource {
		return this.#resource('dimensionTypes', () => new DimensionTypeResource(this));
	}

	/** Dimension groups of the company: search, read, create, change and delete. */
	get dimensionGroups(): DimensionGroupResource {
		return this.#resource('dimensionGroups', () => new DimensionGroupResource(this));
	}

	/** Customers (`DEB`) of the company, with their addresses, bank accounts and credit management. */
	get customers(): CustomerResource {
		return this.#resource('customers', () => new CustomerResource(this));
	}

	/** Suppliers (`CRD`) of the company, with their addresses and bank accounts. */
	get suppliers(): SupplierResource {
		return this.#resource('suppliers', () => new SupplierResource(this));
	}

	/** Cost centers (`KPL`) of the company: search, read, create, change and delete. */
	get costCenters(): CostCenterResource {
		return this.#resource('costCenters', () => new CostCenterResource(this));
	}

	/** Projects (`PRJ`) of the company, with their time & expenses settings. */
	get projects(): ProjectResource {
		return this.#resource('projects', () => new ProjectResource(this));
	}

	/** Activities (`ACT`) of the company, with their time & expenses settings. */
	get activities(): ActivityResource {
		return this.#resource('activities', () => new ActivityResource(this));
	}

	/** Fixed assets of the new fixed assets module (REST API): assets, history, classes, groups and reports. */
	get fixedAssets(): FixedAssetResource {
		return this.#resource('fixedAssets', () => new FixedAssetResource(this));
	}

	/** Fixed assets of the classic module (`AST`): search, read, create, change and delete. */
	get classicFixedAssets(): ClassicFixedAssetResource {
		return this.#resource('classicFixedAssets', () => new ClassicFixedAssetResource(this));
	}

	/** Asset methods of the classic fixed assets module: search, read, create, change and delete. */
	get classicAssetMethods(): AssetMethodResource {
		return this.#resource('classicAssetMethods', () => new AssetMethodResource(this));
	}

	/** VAT codes of the company: `company('1000').vatCodes.get('VH')`. */
	get vatCodes(): VatCodeResource {
		return this.#resource('vatCodes', () => new VatCodeResource(this));
	}

	/** VAT, ICT and tax group returns: list, download (XBRL, XML), payment reference and status. */
	get declarations(): DeclarationResource {
		return this.#resource('declarations', () => new DeclarationResource(this));
	}

	/** Articles of the classic invoicing module, with their sub-articles. */
	get articles(): ArticleResource {
		return this.#resource('articles', () => new ArticleResource(this));
	}

	/** Sales invoices of the classic invoicing module: create, calculate, update, finalize. */
	get salesInvoices(): SalesInvoiceResource {
		return this.#resource('salesInvoices', () => new SalesInvoiceResource(this));
	}

	/** Sales articles of the REST API: search, create, update, delete, import and export. */
	get salesArticles(): SalesArticleResource {
		return this.#resource('salesArticles', () => new SalesArticleResource(this));
	}

	/** Currencies of the company and their exchange rates. */
	get currencies(): CurrencyResource {
		return this.#resource('currencies', () => new CurrencyResource(this));
	}

	/** Rates of Time & Expenses: the price of an hour or a quantity per date range. */
	get rates(): RateResource {
		return this.#resource('rates', () => new RateResource(this));
	}

	/** Users of the organisation: who may log in, with which role, and to which companies. */
	get users(): UserResource {
		return this.#resource('users', () => new UserResource(this));
	}

	/** Time entries of Time & Expenses: the hours and quantities of a user on a date. */
	get timeEntries(): TimeEntryResource {
		return this.#resource('timeEntries', () => new TimeEntryResource(this));
	}

	/** Reporting structures: search, read, save, bind and unbind general ledger accounts, hide and delete. */
	get hierarchies(): HierarchyResource {
		return this.#resource('hierarchies', () => new HierarchyResource(this));
	}

	/** Bank feeds of the REST API: the PSD2 consents of the bank accounts and when they expire. */
	get bankFeeds(): BankFeedResource {
		return this.#resource('bankFeeds', () => new BankFeedResource(this));
	}

	/** Ledger accounts of the REST API: general ledger accounts and other dimensions with their GUIDs. */
	get ledgerAccounts(): LedgerAccountResource {
		return this.#resource('ledgerAccounts', () => new LedgerAccountResource(this));
	}

	/** Posting rules of the customers and suppliers on the REST API, changed since a moment. */
	get postingRules(): PostingRuleResource {
		return this.#resource('postingRules', () => new PostingRuleResource(this));
	}

	/** Bank books of the company: search, read, create and change. */
	get bankBooks(): BankBookResource {
		return this.#resource('bankBooks', () => new BankBookResource(this));
	}

	/** Cash books of the company: search, read, create and change. */
	get cashBooks(): CashBookResource {
		return this.#resource('cashBooks', () => new CashBookResource(this));
	}

	/** Budgets of the company: search, and budgeted versus actual amounts. */
	get budgets(): BudgetResource {
		return this.#resource('budgets', () => new BudgetResource(this));
	}

	/** Spreading templates of budgets (REST API). */
	get spreadingTemplates(): SpreadingTemplateResource {
		return this.#resource('spreadingTemplates', () => new SpreadingTemplateResource(this));
	}

	/** Electronic bank statements: import them, and read them with their allocations. */
	get electronicBankStatements(): ElectronicBankStatementResource {
		return this.#resource('electronicBankStatements', () => new ElectronicBankStatementResource(this));
	}

	/** Journal (memorial) transactions of the company: read, create, change, post and delete. */
	get journalTransactions(): JournalTransactionResource {
		return this.#resource('journalTransactions', () => new JournalTransactionResource(this));
	}

	/** Sales transactions (invoices and credit notes): read, create, change, post, delete and open invoices. */
	get salesTransactions(): SalesTransactionResource {
		return this.#resource('salesTransactions', () => new SalesTransactionResource(this));
	}

	/** Purchase transactions (invoices and credit notes): read, create, change, post, delete and open invoices. */
	get purchaseTransactions(): PurchaseTransactionResource {
		return this.#resource('purchaseTransactions', () => new PurchaseTransactionResource(this));
	}

	/** Bank transactions (statements) of the company: read, create, change, post and delete. */
	get bankTransactions(): BankTransactionResource {
		return this.#resource('bankTransactions', () => new BankTransactionResource(this));
	}

	/** Cash transactions (statements) of the company: read, create, change, post and delete. */
	get cashTransactions(): CashTransactionResource {
		return this.#resource('cashTransactions', () => new CashTransactionResource(this));
	}

	/** Reversals of journal transactions: read, reverse and undo. */
	get reversalTransactions(): ReversalTransactionResource {
		return this.#resource('reversalTransactions', () => new ReversalTransactionResource(this));
	}

	/** Spreads of sales and purchase transactions over periods: read, spread and undo. */
	get spreadTransactions(): SpreadTransactionResource {
		return this.#resource('spreadTransactions', () => new SpreadTransactionResource(this));
	}

	/** Match transaction lines with each other (afletteren), undo a match, and read the matching audit trail. */
	get matching(): MatchingResource {
		return this.#resource('matching', () => new MatchingResource(this));
	}

	/** Payment and direct debit runs: select open invoices, modify, authorise, post, and create the SEPA files. */
	get payAndCollect(): PayAndCollectResource {
		return this.#resource('payAndCollect', () => new PayAndCollectResource(this));
	}

	/** Browse definitions (the fields of a browse code) and browse fields, to design a {@link browse} query. */
	get browseDefinitions(): BrowseDefinitionResource {
		return this.#resource('browseDefinitions', () => new BrowseDefinitionResource(this));
	}

	/** Transactions deleted in the company, to keep a copy in sync. */
	get deletedTransactions(): DeletedTransactionResource {
		return this.#resource('deletedTransactions', () => new DeletedTransactionResource(this));
	}

	/** Register and unregister blocked values of transaction lines. */
	get transactionBlockedValues(): TransactionBlockedValueResource {
		return this.#resource('transactionBlockedValues', () => new TransactionBlockedValueResource(this));
	}
	#shared: SharedState;
	/** The resources, made on first use: `company()` makes a new client for every company. */
	readonly #resources = new Map<string, unknown>();
	#companyCode: string | undefined;
	/** The organisation of the office or company reference given to `company()`, checked on every call. */
	#companyOrganisation: Organisation | undefined;
	/** Of this client only, not shared: `company()` and `withoutCompany()` pass it on. */
	#onWarnings: WarningHandler | undefined;

	constructor(options: TwinfieldOptions) {
		this.#onWarnings = options.onWarnings;

		if (inheritedState !== undefined) {
			this.#shared = inheritedState;
			inheritedState = undefined;

			return;
		}

		const onRateLimit = (rateLimit: RateLimit): void => {
			shared.lastRateLimit = rateLimit;
		};
		const shared: SharedState = {
			tokens: options.tokens,
			soap: new SoapClient({ fetch: options.fetch, onRateLimit }),
			rest: new RestClient({ fetch: options.fetch, onRateLimit }),
			companyIds: new Map(),
			companyIdsLookup: undefined,
			lastRateLimit: undefined,
			isTrustedClusterUrl: options.isTrustedClusterUrl ?? isTwinfieldUrl,
			timeout: checkTimeout(options.timeout),
			trustedClusterUrls: new Set(),
		};

		this.#shared = shared;
	}

	/**
	 * The rate-limit headers of the last response that had them. Shared by all clients that come from one
	 * `new Twinfield()`, so a request through `company('1000')` shows up here too.
	 */
	get lastRateLimit(): RateLimit | undefined {
		return this.#shared.lastRateLimit;
	}

	/** The code of the company (office) of this client, e.g. `1000`; `undefined` without company. */
	get companyCode(): string | undefined {
		return this.#companyCode;
	}

	/**
	 * A client for a company (office): `company('1000')`, an office from `offices.list()` or `offices.get()`, or a
	 * company reference.
	 *
	 * The REST API needs the GUID of the company. An office from `offices.list()` brings it along; otherwise the
	 * SDK looks it up once with the Finder, unless you pass it, e.g. from your own database:
	 * `company('1000', 'ffe2c8b3-e7f0-4793-a059-ffbfe3c154a9')`.
	 *
	 * An office or company reference must belong to the organisation of the access token; that is checked on the
	 * first call, which then throws a {@link CompanyError}.
	 *
	 * @throws TypeError When the code is empty or the company ID is not a GUID.
	 */
	company(company: string | CompanyReference, companyId?: string): Twinfield {
		const code = typeof company === 'string' ? company : company.code;

		if (code === '') {
			throw new TypeError('Company code must not be empty.');
		}

		const id = companyId ?? (typeof company === 'object' && 'companyId' in company ? company.companyId : undefined);

		if (id !== undefined) {
			if (typeof id !== 'string' || !GUID.test(id)) {
				throw new TypeError(`Company ID "${String(id)}" is not a GUID, e.g. "ffe2c8b3-e7f0-4793-a059-ffbfe3c154a9".`);
			}

			this.#shared.companyIds.set(code, id.toLowerCase());
		}

		return this.#with(code, typeof company === 'string' ? undefined : company.organisation);
	}

	/** A client without company, e.g. to list all offices. */
	withoutCompany(): Twinfield {
		return this.#with(undefined, undefined);
	}

	/**
	 * The same client with another {@link TwinfieldOptions.onWarnings} handler, e.g. to collect the warnings of one
	 * call when clients run calls at the same time. It shares the token provider, the HTTP clients and the company;
	 * `undefined` turns the handler off.
	 *
	 * ```ts
	 * const warnings: ProcessXmlMessage[] = [];
	 * const company = twinfield.company('1000').withWarningHandler((messages) => warnings.push(...messages));
	 * const transaction = await company.journalTransactions.create(input);
	 * ```
	 */
	withWarningHandler(handler: WarningHandler | undefined): Twinfield {
		const client = this.#with(this.#companyCode, this.#companyOrganisation);
		client.#onWarnings = handler;

		return client;
	}

	/** The current session: access token, cluster URL, user code and organisation. */
	session(signal?: AbortSignal): Promise<Session> {
		return this.#shared.tokens.getSession(signal);
	}

	/**
	 * The organisation of the access token. Company and user codes are only unique within an organisation; every
	 * object the SDK reads carries it.
	 */
	async organisation(signal?: AbortSignal): Promise<Organisation> {
		return (await this.#session(signal)).organisation;
	}

	/** The code of the Twinfield user of the access token, e.g. `JDOE`. */
	async userCode(signal?: AbortSignal): Promise<string> {
		return (await this.#session(signal)).userCode;
	}

	/**
	 * The company of this client, with its organisation.
	 *
	 * @throws CompanyError When the client has no company.
	 */
	async companyReference(signal?: AbortSignal): Promise<CompanyReference> {
		const code = this.#requireCompany();

		return { organisation: await this.organisation(signal), code };
	}

	/**
	 * The GUID of the company, e.g. `ffe2c8b3-e7f0-4793-a059-ffbfe3c154a9`: the REST API identifies a company by
	 * this GUID, not by its code. Twinfield only returns it with the Finder, so without a GUID from `company()` the
	 * SDK lists the offices once and remembers the GUIDs of all companies.
	 *
	 * @throws CompanyError When the client has no company, or the user has no access to it.
	 */
	async companyId(signal?: AbortSignal): Promise<string> {
		const code = this.#requireCompany();
		const shared = this.#shared;
		let id = shared.companyIds.get(code);

		if (id !== undefined) {
			return id;
		}

		signal?.throwIfAborted();

		// Shared by all callers waiting for it, so it is not aborted with the signal of one of them.
		shared.companyIdsLookup ??= this.withoutCompany()
			.offices.list()
			.then((offices) => {
				for (const office of offices) {
					shared.companyIds.set(office.code, office.companyId);
				}
			})
			.finally(() => {
				shared.companyIdsLookup = undefined;
			});

		await untilAborted(shared.companyIdsLookup, signal);
		id = shared.companyIds.get(code);

		if (id === undefined) {
			throw new CompanyError(`Company ${code} is not in the offices of the user, so its GUID is unknown.`);
		}

		return id;
	}

	/**
	 * A query on browse data: transaction lines, balances, open items, … of the company.
	 *
	 * ```ts
	 * const result = await twinfield.company('1000').browse(BrowseCode.GeneralLedgerDetailsV3)
	 *   .columns('fin.trs.head.code', 'fin.trs.head.number', 'fin.trs.line.valuesigned')
	 *   .between('fin.trs.head.yearperiod', '2026/00', '2026/55')
	 *   .equal('fin.trs.head.status', 'normal')
	 *   .get();
	 * ```
	 *
	 * @param code A browse code, or a string for codes the SDK does not know yet.
	 * @throws TypeError When the code is empty.
	 */
	browse(code: BrowseCode | string): BrowseQuery {
		return new BrowseQuery(this, code);
	}

	/** A Finder search of any type, for what has no resource yet. */
	finder(type: FinderType): FinderQuery {
		return new FinderQuery(this, type);
	}

	/**
	 * A request on the XML web services (`ProcessXmlString` on `processxml.asmx`).
	 *
	 * ```ts
	 * const result = await twinfield.company('1000').processXml(
	 *   '<read><type>dimensions</type><office>1000</office><dimtype>DEB</dimtype><code>1000</code></read>',
	 * );
	 * const name = result.reader().string('name');
	 * ```
	 *
	 * Comments and whitespace between elements are removed before sending.
	 *
	 * @throws TypeError When the request is not well-formed XML.
	 * @throws ProcessXmlError When Twinfield did not process (all of) the request (`result="0"`).
	 * @see https://developers.twinfield.com/documentation/api/types/xml-web-services/
	 */
	async processXml(request: string | XmlFragment, signal?: AbortSignal): Promise<ProcessXmlResult> {
		const result = ProcessXmlResult.fromXml(await processXmlString(this, request, signal)).throwIfFailed();
		const handler = this.#onWarnings;

		if (handler !== undefined) {
			const warnings = result.warnings();

			if (warnings.length > 0) {
				try {
					handler(warnings, result);
				} catch {
					// Twinfield saved it: an error of the handler must not make it look failed, or it would be sent again.
				}
			}
		}

		return result;
	}

	/**
	 * A query on a Command & Query web service; prefer the resources.
	 *
	 * ```ts
	 * const result = await twinfield.company('1000').query('PeriodService', { type: 'GetYears' }, 'GetYearsResult');
	 * const years = result.ints('Years');
	 * ```
	 *
	 * @param resultType The expected `i:type` of the result, e.g. `GetYearsResult`.
	 * @throws CompanyError When the client has no company: these web services always work on one company.
	 * @throws CommandQueryFaultError When the service refuses the query.
	 * @see https://developers.twinfield.com/documentation/api/types/command-and-query-webservices
	 */
	async query(service: string, query: CommandQuery, resultType: string, signal?: AbortSignal): Promise<ResultReader> {
		const { xml } = await this.#commandQuery(service, 'Query', query, signal);

		return ResultReader.fromQueryResponse(xml, resultType);
	}

	/**
	 * A command on a Command & Query web service; prefer the resources. Commands change data and return nothing.
	 *
	 * ```ts
	 * await twinfield.company('1000').process('PeriodService', {
	 *   type: 'ClosePeriod',
	 *   fields: { PeriodNumber: 1, Year: 2021 },
	 * });
	 * ```
	 *
	 * @throws CompanyError When the client has no company.
	 * @throws CommandQueryFaultError When the service refuses the command.
	 */
	async process(service: string, command: CommandQuery, signal?: AbortSignal): Promise<void> {
		await this.#commandQuery(service, 'Command', command, signal);
	}

	/**
	 * Calls a SOAP web service of the cluster, e.g. `call('finder', 'http://www.twinfield.com/Search', body)`, with
	 * the company of the client in the header. Low level: prefer the resources.
	 */
	async call(service: string, action: string, body: XmlFragment, signal?: AbortSignal): Promise<SoapPayload> {
		return this.#authorized(signal, (session, attempt) =>
			this.#shared.soap.send({
				url: `${session.clusterUrl}/webservices/${service}.asmx`,
				action,
				body,
				header: { accessToken: session.accessToken, companyCode: this.#companyCode },
				signal: attempt,
			}),
		);
	}

	/**
	 * A request to the REST API (`{cluster}/Api/…`); prefer the resources. `{organisationId}` and `{companyId}` in
	 * the path become the GUIDs of the organisation and company of the client.
	 *
	 * ```ts
	 * const response = await twinfield.company('1000').rest('GET', '/organisations/{organisationId}/companies/{companyId}/budgeting/budgets', {
	 *   query: { searchPattern: '20*', limit: 10 },
	 * });
	 * for (const budget of response.json().list('items')) console.log(budget.string('code'));
	 * ```
	 *
	 * @param options.body A JSON body (decimals as `jsonNumber('…')`) or `FormData`, e.g. a file upload.
	 * @throws NotFoundError, ValidationError, VersionConflictError, RestError, AccessDeniedError,
	 *   RateLimitExceededError
	 */
	async rest(method: string, path: string, options: RestRequestOptions = {}): Promise<RestResponse> {
		const { signal } = options;

		return this.#authorized(signal, (session, attempt) => this.#restWith(session, method, path, options, attempt));
	}

	async #restWith(
		session: Session,
		method: string,
		path: string,
		options: RestRequestOptions,
		attempt: AbortSignal | undefined,
	): Promise<RestResponse> {
		const { signal } = options;
		let resolved = path.replaceAll('{organisationId}', session.organisation.id);

		if (resolved.includes('{companyId}')) {
			resolved = resolved.replaceAll('{companyId}', await this.companyId(signal));
		}

		const unknown = /\{[^}]*\}/.exec(resolved);

		if (unknown !== null) {
			throw new TypeError(`Path ${path} has an unknown placeholder ${unknown[0]}.`);
		}

		const query = queryString(options.query ?? {});
		const url = `${session.clusterUrl}/Api${resolved}`;
		const body = options.body;

		return this.#shared.rest.send({
			method,
			url: query === '' ? url : `${url}${url.includes('?') ? '&' : '?'}${query}`,
			accessToken: session.accessToken,
			headers: options.headers,
			body: body === undefined || body instanceof FormData ? body : encodeJsonBody(body),
			path: path.replace(/^\/organisations\/\{organisationId\}\/companies\/\{companyId\}/, ''),
			signal: attempt,
			redirect: options.redirect,
		});
	}

	async #commandQuery(
		service: string,
		kind: 'Query' | 'Command',
		message: CommandQuery,
		signal: AbortSignal | undefined,
	): Promise<{ xml: string }> {
		const companyCode = requireCompanyCode(this, 'Command & Query web services need a company');

		return this.#authorized(signal, (session, attempt) =>
			this.#shared.soap.exchange({
				url: `${session.clusterUrl}/webservices/${service}.svc`,
				action: commandQueryAction(service, kind),
				envelope: buildCommandQueryEnvelope(service, kind, message, {
					accessToken: session.accessToken,
					companyCode,
				}),
				signal: attempt,
			}),
		);
	}

	/**
	 * Sends a request with the session. When Twinfield refuses the access token before it expired (HTTP 401 or fault
	 * 354, e.g. a revoked token), the provider forgets it and the request is sent once more with a new one: a refused
	 * token means Twinfield did nothing, so this is safe for changes too.
	 */
	async #authorized<T>(
		signal: AbortSignal | undefined,
		send: (session: Session, signal: AbortSignal | undefined) => Promise<T>,
	): Promise<T> {
		const session = await this.#session(signal);

		try {
			return await send(session, withTimeout(signal, this.#shared.timeout));
		} catch (error) {
			const tokens = this.#shared.tokens;

			if (!isRefusedToken(error) || tokens.invalidate === undefined) {
				throw error;
			}

			await tokens.invalidate(session);
			const fresh = await this.#session(signal);

			if (fresh.accessToken === session.accessToken) {
				throw error;
			}

			return send(fresh, withTimeout(signal, this.#shared.timeout));
		}
	}

	/**
	 * The session, after checking that its cluster URL is trusted and that the company of the client belongs to its
	 * organisation. The cluster URL is without trailing slash.
	 */
	async #session(signal: AbortSignal | undefined): Promise<Session> {
		const provided = await this.#shared.tokens.getSession(signal);
		const session = { ...provided, clusterUrl: this.#trustedClusterUrl(provided.clusterUrl) };
		const expected = this.#companyOrganisation;

		if (expected !== undefined && !sameOrganisation(expected, session.organisation)) {
			throw new CompanyError(
				`Company ${this.#companyCode ?? ''} belongs to organisation ${expected.code}, but the access token ` +
					`to organisation ${session.organisation.code}.`,
			);
		}

		return session;
	}

	/** @throws UntrustedClusterUrlError When the access token must not be sent to the cluster URL. */
	#trustedClusterUrl(clusterUrl: string): string {
		const normalized = clusterUrl.replace(/\/+$/, '');
		const { isTrustedClusterUrl, trustedClusterUrls } = this.#shared;

		if (trustedClusterUrls.has(normalized)) {
			return normalized;
		}

		if (!URL.canParse(normalized) || !isTrustedClusterUrl(new URL(normalized))) {
			throw new UntrustedClusterUrlError(clusterUrl);
		}

		trustedClusterUrls.add(normalized);

		return normalized;
	}

	#requireCompany(): string {
		return requireCompanyCode(this, 'The client has no company');
	}

	#resource<T>(name: string, create: () => T): T {
		let resource = this.#resources.get(name) as T | undefined;

		if (resource === undefined) {
			resource = create();
			this.#resources.set(name, resource);
		}

		return resource;
	}

	#with(companyCode: string | undefined, companyOrganisation: Organisation | undefined): Twinfield {
		inheritedState = this.#shared;
		const client = new Twinfield({ tokens: this.#shared.tokens });
		client.#companyCode = companyCode;
		client.#companyOrganisation = companyOrganisation;
		client.#onWarnings = this.#onWarnings;

		return client;
	}
}

function queryString(query: Readonly<Record<string, RestQueryValue>>): string {
	const parameters = new URLSearchParams();

	for (const [name, value] of Object.entries(query)) {
		const values: readonly (string | number | boolean | null | undefined)[] = Array.isArray(value) ? value : [value];

		for (const item of values) {
			if (item !== null && item !== undefined) {
				parameters.append(name, String(item));
			}
		}
	}

	// URLSearchParams writes a space as `+`; Twinfield expects `%20`.
	return parameters.toString().replaceAll('+', '%20');
}

/** Twinfield refused the access token itself, not the request: HTTP 401, or fault 354 `TokenInvalid`. */
function isRefusedToken(error: unknown): boolean {
	return (
		(error instanceof AccessDeniedError && error.status === 401) ||
		(error instanceof ClassicServiceFaultError && error.errorCode === ErrorCode.TokenInvalid)
	);
}
