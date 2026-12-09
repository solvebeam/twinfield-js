/**
 * OpenID Connect scopes of Twinfield. The identity scopes are enough for the SOAP web services;
 * the REST API also needs the REST scope of each resource (403 without it).
 */
export const Scope = {
	OpenId: 'openid',
	/** Needed for a refresh token. */
	OfflineAccess: 'offline_access',
	/** Twinfield ID and user code. */
	User: 'twf.user',
	/** Organisation code, ID and cluster URL (`twf.clusterUrl`). */
	Organisation: 'twf.organisation',
	/** Mandatory to log in. */
	OrganisationUser: 'twf.organisationUser',

	ReadArticles: 'readArticles',
	WriteArticles: 'writeArticles',
	ReadBankAccounts: 'readBankAccounts',
	ReadBookkeeping: 'readBookkeeping',
	ReadBookkeepingMatches: 'readBookkeepingMatches',
	ReadBudgets: 'readBudgets',
	WriteBudgets: 'writeBudgets',
	ReadBudgetScenarios: 'readBudgetScenarios',
	WriteBudgetScenarios: 'writeBudgetScenarios',
	ReadCustomers: 'readCustomers',
	ReadFixedAssets: 'readFixedAssets',
	ReadSuppliers: 'readSuppliers',
	ReadVat: 'readVat',
	ReadVatGroup: 'readVatGroup',
} as const;

export type Scope = (typeof Scope)[keyof typeof Scope];

/** The default scopes: everything needed to log in, resolve the cluster and refresh. */
export const IDENTITY_SCOPES: readonly string[] = [
	Scope.OpenId,
	Scope.User,
	Scope.Organisation,
	Scope.OrganisationUser,
	Scope.OfflineAccess,
];
