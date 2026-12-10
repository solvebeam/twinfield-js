import { toDateTime, toXmlDate } from '../dates.js';
import type { Organisation } from '../organisation.js';
import { element, type XmlFragment } from '../soap/envelope.js';
import { checkCode, checkMaxLength, toEmailAddress } from '../values.js';
import {
	INVITATION_STATUSES,
	SINGLE_SIGN_ON,
	type SingleSignOn,
	TEMPLATE_COMPANY_ACCESS,
	type TemplateCompanyAccess,
	USER_TYPES,
	type User,
	type UserCulture,
	type UserType,
} from './user.js';

/** A company by code, or anything with a code such as a `CompanyReference` or `OfficeSummary`. */
export type CompanyInput = string | { readonly organisation: Organisation; readonly code: string };

/**
 * A user to create or save. Only what you set is sent: anything else gets the Twinfield default when creating, and
 * stays as it is when saving over a user. `null` sends an empty element, which clears the setting. For an existing
 * user, start from `userInput(user)`.
 *
 * A new user can cost money: Twinfield charges per user, depending on the subscription and the role. See
 * `acceptExtraCost`.
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/users/
 */
export interface UserInput {
	/** A-Z, 0-9, `_`, `-` or `+`, e.g. `JDOE`. */
	readonly code: string;
	/** At most 40 characters. */
	readonly name: string;
	/** At most 20 characters; `null` or `''` clears it. */
	readonly shortName?: string | null | undefined;
	/** At most 128 characters. */
	readonly email?: string | undefined;
	/** Use `regular` for an organisation that is not an accountancy. */
	readonly type?: UserType | undefined;
	/** Accept extra costs when the role (subscription) changes; without it Twinfield refuses a change that costs more. */
	readonly acceptExtraCost?: boolean | undefined;
	/** Only for training; only for `accountantCustomer` users. */
	readonly demo?: boolean | undefined;
	/** For logging in without a Wolters Kluwer account. Never returned. */
	readonly password?: string | undefined;
	/** Needed with `invite`. */
	readonly culture?: UserCulture | undefined;
	/** Role code, e.g. `LVL1`; needed with `invite`. */
	readonly role?: string | undefined;
	/** Twinfield Analysis quota. */
	readonly exchangeQuota?: number | undefined;
	readonly fileManagerQuota?: number | undefined;
	/**
	 * Invite the user to a Wolters Kluwer account, when creating a user or updating one that is not invited yet. Needs
	 * `culture` and `role`.
	 */
	readonly invite?: boolean | undefined;
	/** Log in with a code by text message, sent to the phone number; `enabled` is `true` by default. */
	readonly smsLogin?: { readonly phoneNumber: string | null; readonly enabled?: boolean | undefined } | undefined;
	/** Company opened after logging in; `null` lets the user choose. */
	readonly defaultCompany?: CompanyInput | null | undefined;
	/** Restricts the user to these companies, replacing the list. Leave out to keep the list. */
	readonly companies?: readonly CompanyInput[] | undefined;
	readonly templateCompanyAccess?: TemplateCompanyAccess | undefined;
	/** Only when single sign-on is enabled for the organisation. */
	readonly singleSignOn?: SingleSignOn | undefined;
	/** `yyyy-mm-dd`; `null` for no expiry. Not with single sign-on. */
	readonly passwordExpires?: string | null | undefined;
	/**
	 * Disables the account from a moment (`yyyy-mm-dd` or `yyyy-mm-ddThh:mm:ss`), until a moment or for good. `null`
	 * enables it.
	 */
	readonly disabled?: { readonly from: string; readonly until?: string | null | undefined } | null | undefined;
	/** User code of who authorises the hours of this user; `null` clears it. */
	readonly timeAuthoriser?: string | null | undefined;
	/** 0 to 168; `null` clears it. */
	readonly weekHours?: number | null | undefined;
	/** Default dimensions for the hour journals. Only the dimensions you give are sent; `null` clears one. */
	readonly expenseDefaults?:
		| {
				readonly generalLedgerAccount?: string | null | undefined;
				readonly costCenter?: string | null | undefined;
				readonly project?: string | null | undefined;
				readonly activity?: string | null | undefined;
		  }
		| undefined;
	readonly federation?: { readonly domain: string; readonly email: string } | undefined;
}

/**
 * Changes to a user: leave a field out to keep it. `grantAccessTo` and `revokeAccessTo` change the company list of
 * a restricted user.
 */
export type UserChanges = Partial<Omit<UserInput, 'code'>> & {
	readonly grantAccessTo?: readonly CompanyInput[] | undefined;
	readonly revokeAccessTo?: readonly CompanyInput[] | undefined;
};

/** Why a user is deleted. */
export type UserDeleteReason =
	| 'product'
	| 'serviceNew'
	| 'pricingNew'
	| 'subscriptionChange'
	| 'defaulting'
	/** The user no longer works with Twinfield, e.g. left the organisation. */
	| 'noLongerOperative';

/** @internal Wire values. */
export const USER_DELETE_REASONS: Readonly<Record<UserDeleteReason, string>> = {
	product: 'product',
	serviceNew: 'servicenew',
	pricingNew: 'pricingnew',
	subscriptionChange: 'changetwfsubscription',
	defaulting: 'defaulting',
	noLongerOperative: 'nolongeroperative',
};

/**
 * The input with the settings of a user, to change and `save()` (PHP's `edit()`). Left out, so they stay as they
 * are: the password, the invitation status (which Twinfield locks), `demo` for users that are no client of an
 * accountant, the password expiry with single sign-on, and the company list of users with access to all companies.
 */
export function userInput(user: User): UserInput {
	const { account, companies, expenseDefaults } = user;

	return {
		code: user.code,
		name: user.name,
		shortName: user.shortName,
		email: user.email,
		type: user.type,
		...(user.type === 'accountantCustomer' ? { demo: user.demo } : {}),
		culture: user.culture,
		role: user.role.code,
		exchangeQuota: user.exchangeQuota,
		fileManagerQuota: user.fileManagerQuota,
		smsLogin: { phoneNumber: user.smsLogin.phoneNumber, enabled: user.smsLogin.enabled },
		defaultCompany: companies.defaultCompany?.code ?? null,
		...(companies.restricted && companies.companies.length > 0
			? { companies: companies.companies.map((company) => company.code) }
			: {}),
		templateCompanyAccess: companies.templateCompanyAccess,
		singleSignOn: account.singleSignOn,
		...(account.singleSignOn === 'disabled' ? { passwordExpires: account.passwordExpires } : {}),
		disabled: account.disabledFrom === null ? null : { from: account.disabledFrom, until: account.disabledUntil },
		timeAuthoriser: user.time.authoriser?.code ?? null,
		weekHours: user.time.weekHours,
		expenseDefaults: {
			generalLedgerAccount: expenseDefaults.generalLedgerAccount?.code ?? null,
			costCenter: expenseDefaults.costCenter?.code ?? null,
			project: expenseDefaults.project?.code ?? null,
			activity: expenseDefaults.activity?.code ?? null,
		},
		...(user.federation === null ? {} : { federation: user.federation }),
	};
}

/**
 * @internal The user with the changes.
 *
 * @throws TypeError When `grantAccessTo` or `revokeAccessTo` is given for a user with access to all companies:
 *   sending only the new companies would take away access to the others.
 */
export function mergeUser(user: User, changes: UserChanges): UserInput {
	const { grantAccessTo, revokeAccessTo, ...rest } = changes;
	const input = userInput(user);
	const merged: Record<string, unknown> = { ...input };

	for (const [key, value] of Object.entries(rest)) {
		if (value !== undefined) {
			merged[key] = value;
		}
	}

	if (changes.expenseDefaults !== undefined) {
		merged.expenseDefaults = { ...input.expenseDefaults, ...changes.expenseDefaults };
	}

	let result = merged as unknown as UserInput;

	if (grantAccessTo !== undefined || revokeAccessTo !== undefined) {
		if (result.companies === undefined) {
			throw new TypeError(
				`grantAccessTo and revokeAccessTo need the company list of user ${user.code}, who has access to all ` +
					'companies: set the full list with companies instead.',
			);
		}

		const revoked = new Set((revokeAccessTo ?? []).map(companyCode));

		result = {
			...result,
			companies: [...result.companies.map(companyCode), ...(grantAccessTo ?? []).map(companyCode)].filter(
				(code) => !revoked.has(code),
			),
		};
	}

	return result;
}

type Tree = Map<string, Tree | string | null | readonly string[]>;

/**
 * @internal The `<user>` request, in the order of the documentation.
 *
 * @throws TypeError When a value is invalid or the settings do not go together, e.g. `invite` without `role`.
 * @throws RangeError For a quota or week hours out of range.
 */
export function userXml(user: UserInput): XmlFragment {
	checkCode(user.code);

	if (user.name === '') {
		throw new TypeError('User name must not be empty.');
	}

	if (user.invite === true && (user.culture === undefined || user.role === undefined)) {
		throw new TypeError(`Inviting user ${user.code} needs culture and role.`);
	}

	if (user.demo === true && user.type !== undefined && user.type !== 'accountantCustomer') {
		throw new TypeError(`User ${user.code}: demo is only for accountantCustomer users.`);
	}

	if (
		user.passwordExpires !== undefined &&
		user.passwordExpires !== null &&
		user.singleSignOn !== undefined &&
		user.singleSignOn !== 'disabled'
	) {
		throw new TypeError(`User ${user.code}: a password expiry date does not go with single sign-on.`);
	}

	const tree: Tree = new Map();
	const set = (path: string, value: string | null | readonly string[] | undefined): void => {
		if (value === undefined) {
			return;
		}

		const names = path.split('/');
		const last = names.pop() as string;
		let node = tree;

		for (const name of names) {
			let child = node.get(name);

			if (!(child instanceof Map)) {
				child = new Map();
				node.set(name, child);
			}

			node = child;
		}

		node.set(last, value);
	};

	set('name', checkMaxLength('User name', user.name, 40));
	set(
		'shortname',
		optional(user.shortName, (name) => (name === '' ? null : checkMaxLength('User short name', name, 20))),
	);
	set('type', user.type === undefined ? undefined : USER_TYPES[user.type]);
	set('acceptextracost', user.acceptExtraCost === undefined ? undefined : String(user.acceptExtraCost));
	set('demo', user.demo === undefined ? undefined : String(user.demo));
	set('password', user.password === undefined ? undefined : password(user.password));
	set('culture', user.culture);
	set('email', user.email === undefined ? undefined : checkMaxLength('User email', toEmailAddress(user.email), 128));
	set('role', user.role === undefined ? undefined : checkCode(user.role));
	set('exchangequota', quota('Exchange quota', user.exchangeQuota));
	set('filemanagerquota', quota('File Manager quota', user.fileManagerQuota));
	set('invitationstatus', user.invite === true ? INVITATION_STATUSES.invited : undefined);

	if (user.smsLogin !== undefined) {
		set('smslogin/phonenumber', user.smsLogin.phoneNumber === '' ? null : user.smsLogin.phoneNumber);
		set('smslogin/service', user.smsLogin.enabled === false ? '0' : '1');
	}

	set('office/default', optional(user.defaultCompany, companyCode));
	set(
		'office/templatecompanyaccess',
		user.templateCompanyAccess === undefined ? undefined : TEMPLATE_COMPANY_ACCESS[user.templateCompanyAccess],
	);

	if (user.companies !== undefined) {
		if (user.companies.length === 0) {
			throw new TypeError('Give at least one company.');
		}

		set('office/offices', [...new Set(user.companies.map(companyCode))]);
	}

	set('account/sso', user.singleSignOn === undefined ? undefined : SINGLE_SIGN_ON[user.singleSignOn]);
	set(
		'account/expire',
		optional(user.passwordExpires, (date) => toXmlDate(date, 'Password expiry date')),
	);

	if (user.disabled !== undefined) {
		const { from, until } = disabled(user.disabled);

		set('account/disable/from', from);
		set('account/disable/to', until);
	}

	set('time/authoriser', optional(user.timeAuthoriser, checkCode));
	set('time/weekhours', optional(user.weekHours, weekHours));

	const dimensions = [
		user.expenseDefaults?.generalLedgerAccount,
		user.expenseDefaults?.costCenter,
		user.expenseDefaults?.project,
		user.expenseDefaults?.activity,
	];

	for (const [index, code] of dimensions.entries()) {
		set(`expenses/dimension${index + 1}`, code === '' ? null : code);
	}

	if (user.federation !== undefined) {
		if (user.federation.domain === '') {
			throw new TypeError('Federation domain must not be empty.');
		}

		set('federation/domain', user.federation.domain);
		set('federation/email', checkMaxLength('Federation email', toEmailAddress(user.federation.email), 128));
	}

	return element('user', element('code', user.code), ...children(tree));
}

/** @internal The wire value of a delete reason. */
export function deleteReasonCode(reason: UserDeleteReason): string {
	return USER_DELETE_REASONS[reason];
}

function children(tree: Tree): XmlFragment[] {
	return [...tree.entries()].map(([name, value]) => {
		if (value instanceof Map) {
			return element(name, ...children(value));
		}

		if (Array.isArray(value)) {
			// The company list: `<offices><office>1000</office>…</offices>`.
			return element(name, ...value.map((code: string) => element('office', code)));
		}

		return element(name, (value as string | null) ?? '');
	});
}

function optional<T>(value: T | null | undefined, map: (value: T) => string | null): string | null | undefined {
	return value === undefined ? undefined : value === null ? null : map(value);
}

function companyCode(company: CompanyInput): string {
	const code = typeof company === 'string' ? company : company.code;

	if (code === '') {
		throw new TypeError('Company code must not be empty.');
	}

	return code;
}

function password(value: string): string {
	if (value === '') {
		throw new TypeError('Password must not be empty.');
	}

	return value;
}

function quota(what: string, value: number | undefined): string | undefined {
	if (value !== undefined && (!Number.isSafeInteger(value) || value < 0)) {
		throw new RangeError(`${what} must be 0 or more, ${value} given.`);
	}

	return value === undefined ? undefined : String(value);
}

function weekHours(hours: number): string {
	if (!Number.isSafeInteger(hours) || hours < 0 || hours > 168) {
		throw new RangeError(`Week hours must be 0 to 168, ${hours} given.`);
	}

	return String(hours);
}

function disabled(value: Exclude<UserInput['disabled'], undefined>): { from: string | null; until: string | null } {
	if (value === null) {
		return { from: null, until: null };
	}

	const from = toDateTime(value.from, 'Disabled from');
	const until = value.until === undefined || value.until === null ? null : toDateTime(value.until, 'Disabled until');

	if (until !== null && until <= from) {
		throw new TypeError(`The account must be disabled until after ${from}, ${until} given.`);
	}

	const wire = (moment: string): string => moment.replace(/[-T:]/g, '');

	return { from: wire(from), until: until === null ? null : wire(until) };
}
