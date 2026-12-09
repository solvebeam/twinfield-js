import { clearable, type DimensionBase, dimensionBaseFromXml } from '../dimension/dimension.js';
import { UnexpectedResponseError } from '../errors.js';
import type { RowMapper } from '../finder/code-name-search.js';
import type { CompanyReference, Organisation } from '../organisation.js';
import { type Period, type PeriodInput, periodOf, toPeriod } from '../period/period.js';
import type { XmlReader } from '../process-xml/xml-reader.js';
import { element, elementWithAttributes, type XmlFragment } from '../soap/envelope.js';
import { checkCode, checkMaxLength, checkVatCode, emptyToNull } from '../values.js';
import { type VatCodeReference, vatCodeReferenceFromXml } from '../vat-code/vat-code-reference.js';

/** The two dimension types of general ledger accounts: balance sheet (`BAS`) and profit and loss (`PNL`). */
export type GeneralLedgerAccountType = 'BAS' | 'PNL';

/**
 * Whether transaction lines on the account need a dimension 2 (and 3), e.g. a cost center or customer
 * (`financials/subanalyse`): `required` (`true`), `notAllowed` (`false`) or `optional` (`maybe`, usual for profit
 * and loss accounts). Child validations say which dimensions are allowed.
 */
export type SubAnalysis = 'required' | 'notAllowed' | 'optional';

const SUB_ANALYSIS_XML: Readonly<Record<SubAnalysis, string>> = {
	required: 'true',
	notAllowed: 'false',
	optional: 'maybe',
};

/** What a child validation checks (`childvalidation/@type`): one dimension, a dimension type or a dimension group. */
export type ChildValidationType = 'code' | 'type' | 'group';

/**
 * Which dimensions transaction lines on an account may have below it, e.g. only cost centers (`KPL`) as dimension 2
 * (`<childvalidation type="type" level="2">KPL</childvalidation>`). Build one with {@link dimensionTypeValidation},
 * {@link dimensionValidation} or {@link dimensionGroupValidation}.
 */
export interface ChildValidation {
	readonly type: ChildValidationType;
	/**
	 * Financial level of the dimension: 1 balance sheet and profit and loss accounts, 2 e.g. customers, suppliers and
	 * cost centers, 3 projects and fixed assets, 4 activities, or 0 (groups only: any level).
	 */
	readonly level: number;
	/** Dimension code, dimension type or dimension group code, depending on the type. */
	readonly value: string;
}

/** Financial level of the dimension types Twinfield has, for {@link dimensionTypeValidation}. */
const TYPE_LEVELS: Readonly<Record<string, number>> = {
	BAS: 1,
	PNL: 1,
	DEB: 2,
	CRD: 2,
	KPL: 2,
	PRJ: 3,
	AST: 3,
	ACT: 4,
};

/**
 * Any dimension of this type, e.g. `dimensionTypeValidation('KPL')` for cost centers. The level follows from the
 * type; pass it for a type the SDK does not know.
 *
 * @throws TypeError For an unknown type without level.
 */
export function dimensionTypeValidation(type: string, level?: number): ChildValidation {
	const typeLevel = level ?? TYPE_LEVELS[type];

	if (typeLevel === undefined) {
		throw new TypeError(
			`Unknown dimension type "${type}": pass its level, e.g. dimensionTypeValidation('${type}', 2).`,
		);
	}

	return checkChildValidation({ type: 'type', level: typeLevel, value: type });
}

/** Only this dimension, e.g. `dimensionValidation('00100', 2)` for cost center 00100. */
export function dimensionValidation(code: string, level: number): ChildValidation {
	return checkChildValidation({ type: 'code', level, value: code });
}

/** Any dimension in this dimension group, e.g. `MARKETING`. Level 0 (the default) does not restrict the level. */
export function dimensionGroupValidation(group: string, level = 0): ChildValidation {
	return checkChildValidation({ type: 'group', level, value: group });
}

/** @throws TypeError For a level outside 0–4, level 0 without group, or a value that is not a code. */
function checkChildValidation(validation: ChildValidation): ChildValidation {
	const { type, level, value } = validation;

	if (!Number.isInteger(level) || level < 0 || level > 4) {
		throw new TypeError(`Child validation level must be 0 to 4, ${level} given.`);
	}

	if (level === 0 && type !== 'group') {
		throw new TypeError('Child validation level 0 is only allowed for a dimension group.');
	}

	checkCode(value);

	return validation;
}

/**
 * A general ledger account as Twinfield returns it: a balance sheet account (`BAS`) or a profit and loss account
 * (`PNL`). The name is at most 80 characters.
 *
 * Twinfield documents the other elements of the response (due days, pay code, e-invoicing, collect mandate,
 * website, …) as "not in use" for general ledger accounts, so they are left out.
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/general-ledger-accounts/
 */
export interface GeneralLedgerAccount extends DimensionBase {
	readonly type: GeneralLedgerAccountType;
	/** At most 20 characters; `null` when not set. */
	readonly shortName: string | null;
	/** First period the account can be used in; `null` for no limit. */
	readonly activeFrom: Period | null;
	/** Last period the account can be used in; `null` for no limit. */
	readonly activeUntil: Period | null;
	/** `true` when transaction lines on the account can be matched, e.g. a suspense account. */
	readonly matchable: boolean;
	readonly subAnalysis: SubAnalysis;
	/** Default VAT code; `null` when not set. */
	readonly vatCode: VatCodeReference | null;
	/** `true` when lines on the account can only use the default VAT code. */
	readonly vatCodeFixed: boolean;
	/** Which dimensions lines may have below the account, e.g. only cost centers. */
	readonly childValidations: readonly ChildValidation[];
	/** Dimension group codes. */
	readonly groups: readonly string[];
}

/** A general ledger account in search results. Use `get()` for all fields. */
export interface GeneralLedgerAccountSummary {
	/** The company the Finder searched in, with its organisation. */
	readonly company: CompanyReference;
	readonly code: string;
	readonly name: string;
	/** `true` for a hidden account; only in searches with `includeHidden()`. */
	readonly hidden: boolean;
}

/**
 * A general ledger account to create. Only what you set is sent: anything else gets the default of the dimension
 * type. `null` clears a value.
 */
export interface GeneralLedgerAccountInput {
	/** Code in the format of the BAS or PNL dimension type of the company, e.g. `8010`. */
	readonly code: string;
	/** At most 80 characters. */
	readonly name: string;
	/** At most 20 characters. */
	readonly shortName?: string | null | undefined;
	/** First period the account can be used in, e.g. `'2026/01'`; `null` for no limit. */
	readonly activeFrom?: PeriodInput | null | undefined;
	/** Last period the account can be used in; `null` for no limit. */
	readonly activeUntil?: PeriodInput | null | undefined;
	/** Whether transaction lines on the account can be matched, e.g. for a suspense account. */
	readonly matchable?: boolean | undefined;
	/** Whether lines need a dimension 2, e.g. a cost center. Say which with `childValidations`. */
	readonly subAnalysis?: SubAnalysis | undefined;
	/** Default VAT code, e.g. `VH`, or `#` for no VAT. */
	readonly vatCode?: string | null | undefined;
	/** With `true`, lines on the account can only use the default VAT code. Needs a VAT code. */
	readonly vatCodeFixed?: boolean | undefined;
	/** All child validations: one you leave out is removed. `[]` removes them all. */
	readonly childValidations?: readonly ChildValidation[] | undefined;
	/** All dimension group codes: one you leave out is removed. `[]` removes them all. */
	readonly groups?: readonly string[] | undefined;
}

/** Changes to a general ledger account for `update()`: a value you leave out keeps its current value. */
export type GeneralLedgerAccountChanges = Partial<Omit<GeneralLedgerAccountInput, 'code' | 'name'>> & {
	readonly name?: string | undefined;
};

/** @internal */
export function generalLedgerAccountFromXml(
	dimension: XmlReader,
	organisation: Organisation,
	type: GeneralLedgerAccountType,
): GeneralLedgerAccount {
	const base = dimensionBaseFromXml(dimension, organisation, type);
	const financials = dimension.child('financials');
	const accountType = type === 'BAS' ? 'balance' : 'profitandloss';

	if (financials.string('accounttype') !== accountType) {
		throw financials.child('accounttype').invalid(accountType);
	}

	const vatCodeElement = financials.child('vatcode');
	const vatCode = vatCodeReferenceFromXml(vatCodeElement);
	const vatCodeFixed = vatCodeElement.boolAttribute('fixed');

	if (vatCodeFixed && vatCode === null) {
		throw new UnexpectedResponseError(`${vatCodeElement.path} is fixed, but has no VAT code.`);
	}

	return {
		...base,
		type,
		// Optional in Twinfield: empty when no short name is set.
		shortName: dimension.nullableString('shortname'),
		activeFrom: periodFromXml(dimension, 'beginyear', 'beginperiod'),
		activeUntil: periodFromXml(dimension, 'endyear', 'endperiod'),
		matchable: matchableFromXml(financials),
		subAnalysis: subAnalysisFromXml(financials),
		vatCode,
		vatCodeFixed,
		// Twinfield leaves out <childvalidations> and <groups> when they are empty.
		childValidations: (financials.nullableChild('childvalidations')?.list('childvalidation') ?? []).map(
			childValidationFromXml,
		),
		groups: (dimension.nullableChild('groups')?.list('group') ?? []).map((group) => {
			if (group.text() === '') {
				throw group.invalid('a group code');
			}

			return group.text();
		}),
	};
}

/** A period from a year and period element; Twinfield uses year 0 for "no limit". */
function periodFromXml(dimension: XmlReader, yearElement: string, periodElement: string): Period | null {
	const year = dimension.int(yearElement);

	if (year === 0) {
		return null;
	}

	try {
		return periodOf(year, dimension.int(periodElement));
	} catch (error) {
		throw new UnexpectedResponseError(
			`${dimension.path}/${yearElement} and ${periodElement} are no period: ${error instanceof Error ? error.message : String(error)}`,
			{ cause: error },
		);
	}
}

function matchableFromXml(financials: XmlReader): boolean {
	return financials.enum('matchtype', ['matchable', 'notmatchable']) === 'matchable';
}

function subAnalysisFromXml(financials: XmlReader): SubAnalysis {
	const value = financials.enum('subanalyse', ['true', 'false', 'maybe']);

	return value === 'true' ? 'required' : value === 'false' ? 'notAllowed' : 'optional';
}

function childValidationFromXml(validation: XmlReader): ChildValidation {
	if (validation.text() === '') {
		throw validation.invalid('a dimension code, type or group');
	}

	const childValidation = {
		type: validation.enumAttribute('type', ['code', 'type', 'group']),
		level: validation.intAttribute('level'),
		value: validation.text(),
	};

	try {
		return checkChildValidation(childValidation);
	} catch (error) {
		throw new UnexpectedResponseError(
			`${validation.path} is no valid child validation: ${error instanceof Error ? error.message : String(error)}`,
			{ cause: error },
		);
	}
}

/** Maps a Finder row with the columns code, name and, with `includeHidden()`, the status `active` or `hidden`. */
export const generalLedgerAccountSummaryFromFinderRow: RowMapper<GeneralLedgerAccountSummary, CompanyReference> = (
	row,
	index,
	company,
) => {
	const [code = '', name = '', status = 'active'] = row;

	if (code === '' || name === '') {
		throw new UnexpectedResponseError(
			`Finder general ledger account row ${index} has no code or name: ${JSON.stringify(row)}.`,
		);
	}

	// Without includeHidden() Twinfield gives only active accounts and no status column.
	if (status !== 'active' && status !== 'hidden') {
		throw new UnexpectedResponseError(
			`Finder general ledger account row ${index} has status "${status}", expected active or hidden.`,
		);
	}

	return { company, code, name, hidden: status === 'hidden' };
};

/**
 * The input that keeps every current value of the account and applies the changes, for `update()`.
 *
 * @internal
 */
export function mergeGeneralLedgerAccount(
	current: GeneralLedgerAccount,
	changes: GeneralLedgerAccountChanges,
): GeneralLedgerAccountInput {
	const vatCode = changes.vatCode === undefined ? (current.vatCode?.code ?? null) : emptyToNull(changes.vatCode);

	return {
		code: current.code,
		name: changes.name ?? current.name,
		shortName: changes.shortName === undefined ? current.shortName : changes.shortName,
		activeFrom: changes.activeFrom === undefined ? current.activeFrom : changes.activeFrom,
		activeUntil: changes.activeUntil === undefined ? current.activeUntil : changes.activeUntil,
		matchable: changes.matchable ?? current.matchable,
		subAnalysis: changes.subAnalysis ?? current.subAnalysis,
		vatCode,
		// A removed VAT code cannot stay fixed.
		vatCodeFixed: changes.vatCodeFixed ?? (vatCode !== null && current.vatCodeFixed),
		// Twinfield leaves these out when they are empty, so they are only sent when set.
		childValidations:
			changes.childValidations ?? (current.childValidations.length > 0 ? current.childValidations : undefined),
		groups: changes.groups ?? (current.groups.length > 0 ? current.groups : undefined),
	};
}

/**
 * The `<dimension>` request to save a general ledger account in a company, with the elements in the order of the
 * documentation. `financials/accounttype` is not sent: it is read-only and follows from the type.
 *
 * @throws TypeError For an invalid code, name, short name, period, VAT code, child validation or group.
 * @internal
 */
export function generalLedgerAccountXml(
	type: GeneralLedgerAccountType,
	account: GeneralLedgerAccountInput,
	company: string,
): XmlFragment {
	checkCode(account.code);

	if (account.name === '') {
		throw new TypeError('General ledger account name must not be empty.');
	}

	checkMaxLength('General ledger account name', account.name, 80);

	const shortName = account.shortName === undefined ? undefined : emptyToNull(account.shortName);

	if (shortName !== undefined && shortName !== null) {
		checkMaxLength('General ledger account short name', shortName, 20);
	}

	const vatCode = account.vatCode === undefined ? undefined : emptyToNull(account.vatCode);

	if (account.vatCodeFixed === true && (vatCode === undefined || vatCode === null)) {
		throw new TypeError('A fixed VAT code needs a VAT code.');
	}

	if (vatCode !== undefined && vatCode !== null) {
		checkVatCode(vatCode);
	}

	const childValidations = account.childValidations?.map(checkChildValidation);
	const groups = account.groups === undefined ? undefined : [...new Set(account.groups.map(checkCode))];

	const financials = [
		account.matchable === undefined
			? undefined
			: element('matchtype', account.matchable ? 'matchable' : 'notmatchable'),
		account.subAnalysis === undefined ? undefined : element('subanalyse', SUB_ANALYSIS_XML[account.subAnalysis]),
		vatCode === undefined
			? undefined
			: elementWithAttributes('vatcode', { fixed: String(account.vatCodeFixed ?? false) }, vatCode ?? ''),
		childValidations === undefined ? undefined : childValidationsXml(childValidations),
	].filter((fragment) => fragment !== undefined);

	return element(
		'dimension',
		element('office', company),
		element('type', type),
		element('code', account.code),
		element('name', account.name),
		clearable('shortname', shortName),
		periodXml('begin', account.activeFrom),
		periodXml('end', account.activeUntil),
		financials.length === 0 ? undefined : element('financials', financials),
		groups === undefined
			? undefined
			: element(
					'groups',
					groups.map((group) => element('group', group)),
				),
	);
}

/** `beginperiod` and `beginyear` (or `end…`); 0 for no limit. */
function periodXml(prefix: 'begin' | 'end', period: PeriodInput | null | undefined): XmlFragment[] | undefined {
	if (period === undefined) {
		return undefined;
	}

	const { year, number } = period === null ? { year: 0, number: 0 } : toPeriod(period);

	return [element(`${prefix}period`, String(number)), element(`${prefix}year`, String(year))];
}

function childValidationsXml(validations: readonly ChildValidation[]): XmlFragment {
	// The same validation twice says nothing more.
	const unique = new Map(
		validations.map((validation) => [`${validation.type}|${validation.level}|${validation.value}`, validation]),
	);

	return element(
		'childvalidations',
		[...unique.values()].map((validation) =>
			elementWithAttributes(
				'childvalidation',
				{ type: validation.type, level: String(validation.level) },
				validation.value,
			),
		),
	);
}
