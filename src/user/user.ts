import { toDateTime } from '../dates.js';
import { UnexpectedResponseError } from '../errors.js';
import type { NamedReference } from '../office/office.js';
import { type CompanyReference, type Organisation, sameOrganisation } from '../organisation.js';
import type { XmlReader } from '../process-xml/xml-reader.js';

/** Status of a user. Deleting a user that is used in transactions hides it instead. */
export type UserStatus = 'active' | 'deleted' | 'hidden';

/** Type of a user; Twinfield checks it against the type of the organisation. */
export type UserType =
	/** User of an accountancy organisation. */
	| 'accountant'
	/** Client of an accountant, working in the accountant's organisation. */
	| 'accountantCustomer'
	/** User of an organisation that is not an accountancy. */
	| 'regular';

/** Language in which Twinfield is shown to the user. */
export type UserCulture = 'cs-CZ' | 'da-DK' | 'nl-NL' | 'en-GB' | 'fr-FR' | 'de-DE' | 'hu-HU';

/** Status of the invitation to a Wolters Kluwer account, with which the user logs in. */
export type InvitationStatus = 'notInvited' | 'invited' | 'active';

/** Single sign-on of a user; only available when it is enabled for the organisation. */
export type SingleSignOn = 'disabled' | 'enabled' | 'required';

/** Rights of a user on the template companies. */
export type TemplateCompanyAccess = 'none' | 'useAndManage' | 'companyCreationOnly';

/** The role of a user: what the user may do in Twinfield, e.g. `LVL1` (Level 1). */
export interface UserRole {
	readonly code: string;
	readonly name: string;
	readonly shortName: string | null;
	/** E.g. `2`. */
	readonly level: number;
}

/** Logging in with a code by text message. */
export interface SmsLogin {
	/** Whether the SMS logon package is enabled for the user. */
	readonly enabled: boolean;
	readonly phoneNumber: string | null;
}

/**
 * The companies a user has access to: either only the listed companies, or all companies of the organisation (the
 * list is then empty).
 */
export interface CompanyAccess {
	/** `true` when the user only has access to `companies`. */
	readonly restricted: boolean;
	readonly companies: readonly NamedReference[];
	/** Company opened after logging in; `null` to let the user choose. */
	readonly defaultCompany: NamedReference | null;
	readonly templateCompanyAccess: TemplateCompanyAccess;
}

/** Login status of a user. */
export interface UserAccount {
	/** E.g. after too many failed logons. */
	readonly locked: boolean;
	/** `yyyy-mm-ddThh:mm:ss`; `null` for a user who never logged on. */
	readonly lastLogon: string | null;
	readonly failedLogons: number;
	readonly singleSignOn: SingleSignOn;
	/** `yyyy-mm-dd`; `null` when the password does not expire. */
	readonly passwordExpires: string | null;
	/** Start of the period the account is disabled, `yyyy-mm-ddThh:mm:ss`; `null` when not disabled. */
	readonly disabledFrom: string | null;
	/** End of that period; `null` when the account stays disabled or is not disabled. */
	readonly disabledUntil: string | null;
}

/** Time & Expenses settings of a user. */
export interface TimeSettings {
	/** User who authorises the hours of this user. */
	readonly authoriser: NamedReference | null;
	/** Work hours per week, 0 to 168. */
	readonly weekHours: number | null;
}

/** Default dimensions for the hour journals of a user. */
export interface ExpenseDefaults {
	readonly generalLedgerAccount: NamedReference | null;
	readonly costCenter: NamedReference | null;
	readonly project: NamedReference | null;
	readonly activity: NamedReference | null;
}

/** Login through the identity provider of the organisation; Twinfield Support enables it on request. */
export interface Federation {
	/** Domain of the identity provider registered in the Wolters Kluwer account. */
	readonly domain: string;
	/** Email address of the user at the identity provider. */
	readonly email: string;
}

/**
 * A user of the organisation. The password is never returned.
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/users/
 */
export interface User {
	/** The user code is only unique within the organisation. */
	readonly organisation: Organisation;
	/** E.g. `JDOE`. */
	readonly code: string;
	readonly name: string;
	readonly shortName: string | null;
	readonly email: string;
	readonly status: UserStatus;
	/** `true` for the user of the access token. */
	readonly isCurrentUser: boolean;
	readonly type: UserType;
	readonly culture: UserCulture;
	readonly role: UserRole;
	/** Only used for training; only for clients of an accountant. */
	readonly demo: boolean;
	/** Twinfield Analysis quota. */
	readonly exchangeQuota: number;
	readonly fileManagerQuota: number;
	readonly invitationStatus: InvitationStatus;
	/** Email address of the Wolters Kluwer account; `null` when the user is not invited. */
	readonly accountEmail: string | null;
	readonly smsLogin: SmsLogin;
	readonly companies: CompanyAccess;
	readonly account: UserAccount;
	readonly time: TimeSettings;
	readonly expenseDefaults: ExpenseDefaults;
	/** `null` when not enabled. */
	readonly federation: Federation | null;
	/** `yyyy-mm-ddThh:mm:ss` in the local time of Twinfield. */
	readonly created: string;
	readonly modified: string;
	readonly touched: number;
	/** User who changed this user last. */
	readonly modifiedBy: NamedReference;
}

/** A user in search results: code and name. `get()` gives all settings. */
export interface UserSummary {
	readonly organisation: Organisation;
	readonly code: string;
	readonly name: string;
}

/** @internal Wire values. */
export const USER_TYPES = { accountant: 'accountant', accountantCustomer: 'accountantcustomer', regular: 'regular' };
/** @internal */
export const INVITATION_STATUSES = { notInvited: 'NotInvited', invited: 'Invited', active: 'Active' };
/** @internal */
export const SINGLE_SIGN_ON = { disabled: '0', enabled: '1', required: '2' };
/** @internal */
export const TEMPLATE_COMPANY_ACCESS = {
	none: 'nouse',
	useAndManage: 'useandmanage',
	companyCreationOnly: 'useonlyforcompanycreation',
};

const CULTURES: readonly UserCulture[] = ['cs-CZ', 'da-DK', 'nl-NL', 'en-GB', 'fr-FR', 'de-DE', 'hu-HU'];

/**
 * Whether the user may open the company: always for a user that is not restricted, never for a company of another
 * organisation.
 */
export function userHasAccessTo(
	user: User,
	company: string | CompanyReference | { readonly organisation: Organisation; readonly code: string },
): boolean {
	if (typeof company !== 'string' && !sameOrganisation(company.organisation, user.organisation)) {
		return false;
	}

	const code = typeof company === 'string' ? company : company.code;

	return !user.companies.restricted || user.companies.companies.some((reference) => reference.code === code);
}

/**
 * Whether the moment (`yyyy-mm-dd` or `yyyy-mm-ddThh:mm:ss`) falls in the period the account is disabled. Without an
 * end, the account stays disabled.
 */
export function isUserDisabledAt(user: User, moment: string): boolean {
	const { disabledFrom, disabledUntil } = user.account;
	const at = toDateTime(moment, 'Moment');

	return disabledFrom !== null && at >= disabledFrom && (disabledUntil === null || at < disabledUntil);
}

/** @internal From the `<user>` of a read response; Twinfield leaves out the organisation. */
export function userFromXml(user: XmlReader, organisation: Organisation): User {
	const code = user.string('code');
	const exchangeQuota = user.int('exchangequota');
	const fileManagerQuota = user.int('filemanagerquota');
	const touched = user.int('touched');

	if (exchangeQuota < 0 || fileManagerQuota < 0 || touched < 0) {
		throw new UnexpectedResponseError(
			`${user.path}: User ${code} must have quotas and touched of 0 or more, got ${exchangeQuota}, ` +
				`${fileManagerQuota} and ${touched}.`,
		);
	}

	const federation = user.nullableChild('federation');

	return {
		organisation,
		code,
		name: user.string('name'),
		// Optional in Twinfield: empty when no short name is set.
		shortName: user.nullableString('shortname'),
		email: user.string('email'),
		status: userStatusFromXml(user),
		isCurrentUser: user.boolAttribute('iscurrentuser'),
		type: fromWire(user.child('type'), USER_TYPES),
		culture: user.enum('culture', CULTURES),
		role: roleFromXml(user.child('role')),
		demo: user.bool('demo'),
		exchangeQuota,
		fileManagerQuota,
		invitationStatus: fromWire(user.child('invitationstatus'), INVITATION_STATUSES),
		// Not documented; empty for users that are not invited.
		accountEmail: user.nullableString('wkemailaddress'),
		smsLogin: smsLoginFromXml(user.child('smslogin')),
		companies: companyAccessFromXml(user.child('office')),
		account: accountFromXml(user.child('account')),
		time: timeFromXml(user.child('time')),
		expenseDefaults: expenseDefaultsFromXml(user.child('expenses')),
		// Only there when Twinfield Support enabled federation for the organisation.
		federation: federation === null ? null : { domain: federation.string('domain'), email: federation.string('email') },
		created: user.dateTime('created'),
		modified: user.dateTime('modified'),
		touched,
		modifiedBy: namedReference(user.child('user')),
	};
}

/** @internal The status of a `<user>` response. */
export function userStatusFromXml(user: XmlReader): UserStatus {
	const status = user.enumAttribute('status', ['active', 'deleted', 'hide']);

	return status === 'hide' ? 'hidden' : status;
}

function roleFromXml(role: XmlReader): UserRole {
	if (role.text() === '') {
		throw role.invalid('a role code');
	}

	if (role.attribute('name') === '') {
		throw role.invalid('a role with a name');
	}

	return {
		code: role.text(),
		name: role.attribute('name'),
		shortName: emptyToNull(role.attribute('shortname')),
		level: role.intAttribute('level'),
	};
}

function smsLoginFromXml(smsLogin: XmlReader): SmsLogin {
	const service = smsLogin.child('service');

	// 0 is disabled; the documentation has 1 for enabled, live <services> also lists other packages.
	if (!/^\d+$/.test(service.text())) {
		throw service.invalid('a number (0 is disabled)');
	}

	return { enabled: service.text() !== '0', phoneNumber: smsLogin.nullableString('phonenumber') };
}

function companyAccessFromXml(office: XmlReader): CompanyAccess {
	const templateCompanyAccess = office.child('templatecompanyaccess');
	// The documentation writes NoUse, UseAndManage and UseOnlyForCompanyCreation; Twinfield returns lower case.
	const access = Object.entries(TEMPLATE_COMPANY_ACCESS).find(
		([, wire]) => wire === templateCompanyAccess.text().toLowerCase(),
	)?.[0] as TemplateCompanyAccess | undefined;

	if (access === undefined) {
		throw templateCompanyAccess.invalid('nouse, useandmanage or useonlyforcompanycreation');
	}

	return {
		// Documented as "not in use"; live it is false with an empty list for users with access to all companies.
		restricted: office.bool('restricted'),
		companies: office.child('offices').list('office').map(namedReference),
		defaultCompany: nullableNamedReference(office.child('default')),
		templateCompanyAccess: access,
	};
}

function accountFromXml(account: XmlReader): UserAccount {
	const disable = account.child('disable');
	const disabledFrom = disable.nullableDateTime('from');
	const disabledUntil = disable.nullableDateTime('to');

	if (disabledFrom !== null && disabledUntil !== null && disabledUntil < disabledFrom) {
		throw new UnexpectedResponseError(
			`${account.path}: the account is disabled until ${disabledUntil}, before it is disabled from ${disabledFrom}.`,
		);
	}

	return {
		locked: account.boolAttribute('locked'),
		lastLogon: account.nullableDateTimeAttribute('lastlogon'),
		failedLogons: account.intAttribute('failedlogons'),
		singleSignOn: fromWire(account.child('sso'), SINGLE_SIGN_ON),
		passwordExpires: account.nullableDate('expire'),
		disabledFrom,
		disabledUntil,
	};
}

function timeFromXml(time: XmlReader): TimeSettings {
	// Empty for users that never had week hours set, 0 for others.
	const weekHours = time.child('weekhours').text() === '' ? null : time.int('weekhours');

	if (weekHours !== null && (weekHours < 0 || weekHours > 168)) {
		throw new UnexpectedResponseError(`${time.path}: week hours must be 0 to 168, ${weekHours} given.`);
	}

	return { authoriser: nullableNamedReference(time.child('authoriser')), weekHours };
}

function expenseDefaultsFromXml(expenses: XmlReader): ExpenseDefaults {
	return {
		generalLedgerAccount: nullableNamedReference(expenses.child('dimension1')),
		costCenter: nullableNamedReference(expenses.child('dimension2')),
		project: nullableNamedReference(expenses.child('dimension3')),
		activity: nullableNamedReference(expenses.child('dimension4')),
	};
}

/** The SDK value of a wire value, e.g. `accountantcustomer` → `accountantCustomer`. */
function fromWire<T extends string>(element: XmlReader, values: Readonly<Record<T, string>>): T {
	const entries = Object.entries(values) as [T, string][];
	const match = entries.find(([, wire]) => wire === element.text());

	if (match === undefined) {
		throw element.invalid(`one of ${entries.map(([, wire]) => wire).join(', ')}`);
	}

	return match[0];
}

/** From an element with a code and `name` and `shortname` attributes. */
function namedReference(element: XmlReader): NamedReference {
	if (element.text() === '') {
		throw element.invalid('a code');
	}

	return {
		code: element.text(),
		name: emptyToNull(element.attribute('name')),
		shortName: element.hasAttribute('shortname') ? emptyToNull(element.attribute('shortname')) : null,
	};
}

/** `null` for an empty element: the setting is not set. */
function nullableNamedReference(element: XmlReader): NamedReference | null {
	return element.text() === '' ? null : namedReference(element);
}

function emptyToNull(value: string): string | null {
	return value === '' ? null : value;
}
