/**
 * Browse codes: the predefined definitions of financial data you can request with browse data.
 *
 * ```ts
 * const result = await twinfield.company('1000').browse(BrowseCode.GeneralLedgerDetailsV3).columns(…).get();
 * ```
 *
 * The codes and descriptions are those of the Twinfield documentation. `browse()` also takes a string, so a code
 * Twinfield adds later works without an SDK update.
 *
 * @see https://developers.twinfield.com/documentation/api/request-data/browse-data/#determine-which-browse-definition-to-use
 */
export const BrowseCode = {
	GeneralLedgerTransactions: '000',
	TransactionsToBeMatched: '010',
	TransactionList: '020',
	CustomerTransactions: '100',
	SupplierTransactions: '200',
	ProjectTransactions: '300',
	AssetTransactions: '301',
	CashTransactions: '400',
	BankTransactions: '410',
	CostCenters: '900',
	GeneralLedgerDetails: '030_1',
	GeneralLedgerDetailsV2: '030_2',
	GeneralLedgerDetailsV3: '030_3',
	GeneralLedgerIntercompany: '031',
	GeneralLedgerIntercompanyV2: '031_2',
	AnnualReportTotals: '040_1',
	AnnualReportYearToDate: '050_1',
	AnnualReportTotalsMulticurrency: '060',
	Customers: '130_1',
	CustomersV2: '130_2',
	CustomersV3: '130_3',
	CreditManagement: '164',
	Suppliers: '230_1',
	SuppliersV2: '230_2',
	FixedAssets: '302_1',
	TimeAndExpensesTotals: '610_1',
	TimeAndExpensesMulticurrency: '620',
	TimeAndExpensesDetails: '650_1',
	TimeAndExpensesTotalsPerWeek: '651_1',
	TimeAndExpensesTotalsPerPeriod: '652_1',
	TimeAndExpensesBillingDetails: '660_1',
	TimeAndExpensesBillingPerWeek: '661_1',
	TimeAndExpensesBillingPerPeriod: '662_1',
	TransactionSummary: '670',
	BankLinkDetails: '680',
	BankLinkDetailsV2: '680_2',
	VatReturnStatus: '690',
	HierarchyAccess: '700',
} as const;

export type BrowseCode = (typeof BrowseCode)[keyof typeof BrowseCode];

const LABELS: Readonly<Record<BrowseCode, string>> = {
	'000': 'General ledger transactions',
	'010': 'Transactions still to be matched',
	'020': 'Transaction list',
	'100': 'Customer transactions',
	'200': 'Supplier transactions',
	'300': 'Project transactions',
	'301': 'Asset transactions',
	'400': 'Cash transactions',
	'410': 'Bank transactions',
	'900': 'Cost centers',
	'030_1': 'General Ledger (details)',
	'030_2': 'General Ledger (details) (v2)',
	'030_3': 'General Ledger (details) (v3)',
	'031': 'General Ledger (intercompany)',
	'031_2': 'General Ledger (intercompany)(v2)',
	'040_1': 'Annual Report (totals)',
	'050_1': 'Annual Report (YTD)',
	'060': 'Annual Report (totals multicurrency)',
	'130_1': 'Customers',
	'130_2': 'Customers (v2)',
	'130_3': 'Customers (v3)',
	'164': 'Credit Management',
	'230_1': 'Suppliers',
	'230_2': 'Suppliers (v2)',
	'302_1': 'Fixed Assets',
	'610_1': 'Time & Expenses (Totals)',
	'620': 'Time & Expenses (Multicurrency)',
	'650_1': 'Time & Expenses (Details)',
	'651_1': 'Time & Expenses (Totals per week)',
	'652_1': 'Time & Expenses (Totals per period)',
	'660_1': 'Time & Expenses (Billing details)',
	'661_1': 'Time & Expenses (Billing per week)',
	'662_1': 'Time & Expenses (Billing per period)',
	'670': 'Transaction summary',
	'680': 'Bank link details',
	'680_2': 'Bank link details (v2)',
	'690': 'Vat Return status',
	'700': 'Hierarchy access',
};

/**
 * The description of a browse code in the Twinfield documentation, e.g. `General Ledger (details) (v3)` for
 * `030_3`. Twinfield itself returns the name in the language of the user (`BrowseDefinition.name`).
 */
export function browseCodeLabel(code: BrowseCode): string {
	return LABELS[code];
}
