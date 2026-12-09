import type { CompanyReference } from '../organisation.js';
import { type Period, periodOf } from '../period/period.js';
import type { JsonReader } from '../rest/json-reader.js';

/**
 * Depreciation regime: an asset can be depreciated differently for tax (`fiscal`), the annual accounts
 * (`commercial`) and management (`economic`). `generic` is the same for all regimes.
 */
export type FixedAssetRegime = 'generic' | 'fiscal' | 'commercial' | 'economic';

/** Status of a fixed asset. `inactiveAnyReason` is a search filter only: inactive for any reason. */
export type FixedAssetStatus =
	| 'toBeActivated'
	| 'active'
	| 'inactive'
	/** Sold or scrapped. */
	| 'disposed'
	| 'deleted'
	| 'inactiveBySplit'
	| 'inactiveByReversedSplit'
	/** Taken out of use. */
	| 'notInUse'
	| 'inactiveByMerge'
	| 'inactiveByReversedMerge'
	| 'inactiveAnyReason'
	| 'inactiveByUndoSell';

/** How a fixed asset is depreciated. */
export type DepreciationMethod =
	| 'straightLine'
	| 'reducingBalance'
	| 'noDepreciation'
	| 'unknown'
	| 'straightLineExclRemainderValue'
	| 'reducingBalanceExclRemainderValue'
	| 'fixedAmountPerPeriod';

/**
 * How the lifetime of a depreciation method is expressed: `linear` a number of periods, `linearPercents` a
 * percentage per year, `linearPerYear` a number of years, `fixedAmountPerPeriod` an amount per period.
 */
export type LifetimeType = 'linear' | 'linearPercents' | 'linearPerYear' | 'fixedAmountPerPeriod';

/** What happened to a fixed asset, in its history (`actions()`). */
export type FixedAssetActionType =
	| 'created'
	| 'edited'
	| 'activated'
	| 'depreciated'
	| 'deactivated'
	| 'revalued'
	| 'disposed'
	| 'disposalMadeUndone'
	| 'depreciationReversed'
	| 'commentAdded'
	| 'commentDeleted'
	| 'transactionLinked'
	| 'transactionUnlinked'
	| 'createdFromSplit'
	| 'deactivatedBySplit'
	| 'deactivatedByReversedSplit'
	| 'activatedByReversedSplit'
	| 'deactivatedByUndoSplitReversed'
	| 'createdByManualConversion'
	| 'imported'
	| 'purchasedFromTwinfieldCompany'
	| 'deactivatedByNotInUseReversed'
	| 'deactivatedByNotInUse'
	| 'createdFromMerge'
	| 'deactivatedByMerge'
	| 'deactivatedByReversedMerge'
	| 'activatedByReversedMerge'
	| 'deactivatedByUndoSell'
	| 'historicalValuesAdded'
	| 'manualTransactionLinked'
	| 'deleted';

/** Whether a fixed asset class can be used. */
export type ClassActivationStatus = 'toBeActivated' | 'active';

/** How a fixed asset came from or led to another one. */
export type FixedAssetRelation = 'split' | 'merge';

const REGIMES: readonly FixedAssetRegime[] = ['generic', 'fiscal', 'commercial', 'economic'];

/** @internal Every status, also the search filter `inactiveAnyReason`. */
export const FIXED_ASSET_STATUSES: readonly FixedAssetStatus[] = [
	'toBeActivated',
	'active',
	'inactive',
	'disposed',
	'deleted',
	'inactiveBySplit',
	'inactiveByReversedSplit',
	'notInUse',
	'inactiveByMerge',
	'inactiveByReversedMerge',
	'inactiveAnyReason',
	'inactiveByUndoSell',
];

const DEPRECIATION_METHODS: readonly DepreciationMethod[] = [
	'straightLine',
	'reducingBalance',
	'noDepreciation',
	'unknown',
	'straightLineExclRemainderValue',
	'reducingBalanceExclRemainderValue',
	'fixedAmountPerPeriod',
];

const LIFETIME_TYPES: readonly LifetimeType[] = ['linear', 'linearPercents', 'linearPerYear', 'fixedAmountPerPeriod'];

const ACTION_TYPES: readonly FixedAssetActionType[] = [
	'created',
	'edited',
	'activated',
	'depreciated',
	'deactivated',
	'revalued',
	'disposed',
	'disposalMadeUndone',
	'depreciationReversed',
	'commentAdded',
	'commentDeleted',
	'transactionLinked',
	'transactionUnlinked',
	'createdFromSplit',
	'deactivatedBySplit',
	'deactivatedByReversedSplit',
	'activatedByReversedSplit',
	'deactivatedByUndoSplitReversed',
	'createdByManualConversion',
	'imported',
	'purchasedFromTwinfieldCompany',
	'deactivatedByNotInUseReversed',
	'deactivatedByNotInUse',
	'createdFromMerge',
	'deactivatedByMerge',
	'deactivatedByReversedMerge',
	'activatedByReversedMerge',
	'deactivatedByUndoSell',
	'historicalValuesAdded',
	'manualTransactionLinked',
	'deleted',
];

/** A fixed asset in a list (`fixedAssets.search()`). `get()` reads the whole asset. */
export interface FixedAssetSummary {
	readonly company: CompanyReference;
	/** GUID of the asset. */
	readonly id: string;
	/** Code, e.g. `60000`. */
	readonly code: string;
	readonly description: string;
	readonly status: FixedAssetStatus;
	/** Why Twinfield could not post the last depreciation; `null` when it could. */
	readonly postingErrorMessage: string | null;
	/** Last depreciated period; `null` when the asset was not depreciated yet. */
	readonly lastDepreciatedPeriod: Period | null;
	/** `yyyy-mm-dd`. */
	readonly investmentDate: string;
	/** `yyyy-mm-dd`. */
	readonly firstUseDate: string;
	/** `yyyy-mm-dd`; `null` until the asset is disposed. */
	readonly disposeDate: string | null;
	/** `0.00` until the asset is disposed. */
	readonly disposePrice: string;
	/** Book value of the youngest regime. */
	readonly netBookValue: string;
	/** Purchase value of the youngest regime. */
	readonly purchaseValue: string;
	/** GUID of the fixed asset group; `null` when the asset is in none. */
	readonly groupId: string | null;
	readonly version: number;
}

/** Depreciation method of a regime from a period on: the method can change during the life of an asset. */
export interface DepreciationMethodSetting {
	readonly method: DepreciationMethod;
	readonly lifetimeType: LifetimeType;
	/** Lifetime in the unit of the lifetime type, e.g. `'60'` periods or `'20'` percent. */
	readonly lifetime: string;
	/** First period of this method. */
	readonly from: Period;
}

/** How a fixed asset is depreciated in one regime. */
export interface DepreciationSettings {
	readonly regime: FixedAssetRegime;
	/** First period of depreciation. */
	readonly startPeriod: Period;
	/** `yyyy-mm-dd`. */
	readonly startDate: string;
	/** Value at the end of the lifetime. */
	readonly remainderValue: string;
	/** `true` when Twinfield calculated the remainder value; `null` when it does not say. */
	readonly isRemainderValueImplicit: boolean | null;
	/** Depreciation stops at this book value. */
	readonly stopValue: string;
	readonly methods: readonly DepreciationMethodSetting[];
}

/** A reference that changes over time: the cost center or location of a fixed asset from a period on. */
export interface TimeRelatedReference {
	/** GUID of the cost center or location. */
	readonly id: string;
	readonly from: Period;
}

/** A reference that changes per year: the class of a fixed asset from a year on. */
export interface YearRelatedReference {
	/** GUID of the class. */
	readonly id: string;
	readonly year: number;
}

/** A partner (e.g. the supplier or lessor) of a fixed asset from a date on. */
export interface FixedAssetPartner {
	/** GUID of the partner. */
	readonly id: string;
	/** `yyyy-mm-dd`. */
	readonly from: string;
}

/** The asset types (up to three levels) of a fixed asset from a year on, by GUID. */
export interface FixedAssetTypes {
	readonly year: number;
	readonly type1Id: string;
	readonly type2Id: string | null;
	readonly type2Required: boolean;
	readonly type3Id: string | null;
	readonly type3Required: boolean;
}

/** Part of the purchase value of a fixed asset, e.g. the purchase itself or an extra investment. */
export interface FixedAssetPurchaseValue {
	readonly regime: FixedAssetRegime;
	readonly amount: string;
	/** Number of the period of the asset from which on it counts, e.g. `1`. */
	readonly fromPeriodNumber: number;
	/** Name of the origin in the language of the user, e.g. `Purchase` or `Inkoop`. */
	readonly origin: string;
}

/** Another fixed asset this one was split or merged from (parent) or into (child). */
export interface FixedAssetLink {
	/** GUID of the other asset. */
	readonly id: string;
	readonly description: string;
	readonly relation: FixedAssetRelation;
}

/** A general ledger account by GUID, code and name. */
export interface FixedAssetAccount {
	readonly id: string;
	readonly code: string;
	readonly name: string;
}

/**
 * A fixed asset of the new fixed assets module (REST API), read with `fixedAssets.get(id)`.
 *
 * Classes, cost centers, locations and asset types change over time: each has the period or year from which it
 * applies. References to other data are GUIDs, e.g. `asset.costCenters[0].id` is the `uid` of the cost center.
 */
export interface FixedAsset {
	readonly company: CompanyReference;
	/** GUID of the asset. */
	readonly id: string;
	/** Code, e.g. `60000`. */
	readonly code: string;
	readonly description: string;
	readonly status: FixedAssetStatus;
	/** Currency code, e.g. `EUR`. */
	readonly currency: string;
	/** GUID of the supplier; `null` when not set. */
	readonly supplierId: string | null;
	/** GUID of the project; `null` when not set. */
	readonly projectId: string | null;
	/** GUIDs of the linked transactions. */
	readonly transactionIds: readonly string[];
	/** Next period to depreciate; `null` when the asset is not depreciated (any more). */
	readonly nextPeriodToDepreciate: Period | null;
	/** Per regime. */
	readonly depreciationSettings: readonly DepreciationSettings[];
	/** `yyyy-mm-dd`. */
	readonly investmentDate: string;
	/** `yyyy-mm-dd`. */
	readonly firstUseDate: string;
	/** Free text fields 1 to 5; `null` when empty. */
	readonly freeTexts: readonly [string | null, string | null, string | null, string | null, string | null];
	readonly licensePlate: string | null;
	readonly serialNumber: string | null;
	/** GUID of the tax reason, e.g. for investment allowance; `null` when there is none. */
	readonly taxReasonId: string | null;
	readonly taxReasonAmount: string | null;
	readonly locations: readonly TimeRelatedReference[];
	readonly partners: readonly FixedAssetPartner[];
	readonly assetTypes: readonly FixedAssetTypes[];
	readonly attachmentIds: readonly string[];
	/** Number of the current period of the asset per regime, e.g. `{ fiscal: 10 }`. */
	readonly currentPeriodNumbers: Readonly<Partial<Record<FixedAssetRegime, number>>>;
	readonly purchaseValues: readonly FixedAssetPurchaseValue[];
	readonly classes: readonly YearRelatedReference[];
	readonly costCenters: readonly TimeRelatedReference[];
	/** Year from which the asset is in each group, by GUID of the group. */
	readonly groups: Readonly<Record<string, number>>;
	/** `true` when Twinfield imported the history of the asset instead of calculating it. */
	readonly isImportedWithMimicHistory: boolean;
	/** Last period of the imported history; `null` without one. */
	readonly lastMimicPeriod: Period | null;
	readonly lastRevaluationPeriod: Period | null;
	readonly parents: readonly FixedAssetLink[];
	readonly children: readonly FixedAssetLink[];
	/** Company the asset was sold to (intercompany); `null` when not. */
	readonly targetCompany: string | null;
	/** Company the asset was bought from (intercompany); `null` when not. */
	readonly sourceCompany: string | null;
	/** Balance sheet account of the purchase value. */
	readonly purchaseValueAccount: FixedAssetAccount;
	/** Book value of the youngest regime. */
	readonly netBookValue: string;
	/** Purchase value of the youngest regime. */
	readonly purchaseValue: string;
	readonly version: number;
}

/** A transaction an action of a fixed asset posted, e.g. a depreciation. */
export interface FixedAssetTransaction {
	/** Day book (transaction type) code, e.g. `ACTIVA`. */
	readonly dayBook: string;
	/** Transaction number, e.g. `202300016`. */
	readonly number: number;
}

/** An action in the history of a fixed asset, e.g. that it was depreciated, with the transactions it posted. */
export interface FixedAssetAction {
	readonly type: FixedAssetActionType;
	/** A moment in UTC, e.g. `2022-04-15T10:01:34Z`. */
	readonly timestamp: string;
	/** Code of the user, e.g. `JDOE`. */
	readonly user: string;
	readonly transactions: readonly FixedAssetTransaction[];
}

/** A fixed asset class in a list (`fixedAssets.classes()`). The list has no code: `getClass()` has it. */
export interface FixedAssetClassSummary {
	readonly company: CompanyReference;
	/** GUID of the class. */
	readonly id: string;
	readonly name: string;
	/** Default depreciation method. */
	readonly method: DepreciationMethod;
	readonly lifetimeType: LifetimeType;
	readonly lifetime: string;
	/** `true` when assets use the class. */
	readonly used: boolean;
	readonly version: number;
}

/** Default depreciation of a fixed asset class in one regime. */
export interface ClassDepreciationSetting {
	readonly regime: FixedAssetRegime;
	readonly method: DepreciationMethod;
	readonly lifetimeType: LifetimeType;
	readonly lifetime: string;
}

/**
 * A fixed asset class (e.g. buildings or vehicles): the default depreciation and the accounts of its assets.
 * Accounts are GUIDs.
 */
export interface FixedAssetClass {
	readonly company: CompanyReference;
	/** GUID of the class. */
	readonly id: string;
	/** Code, e.g. `GEBOUWEN`. */
	readonly code: string;
	readonly name: string;
	readonly activationStatus: ClassActivationStatus;
	/** `true` when assets use the class. */
	readonly used: boolean;
	/** Per regime. */
	readonly depreciationSettings: readonly ClassDepreciationSetting[];
	readonly purchaseValueAccountId: string;
	readonly depreciationBalanceAccountId: string;
	readonly depreciationProfitAndLossAccountId: string;
	readonly disposalBalanceAccountId: string;
	readonly disposalResultAccountId: string;
	readonly revaluationBalanceAccountId: string;
	readonly revaluationProfitAndLossAccountId: string;
	readonly revaluationDepreciationBalanceAccountId: string;
	readonly revaluationDepreciationProfitAndLossAccountId: string;
	readonly version: number;
}

/** A fixed asset group in a list (`fixedAssets.groups()`). */
export interface FixedAssetGroupSummary {
	readonly company: CompanyReference;
	/** GUID of the group. */
	readonly id: string;
	readonly name: string;
}

/** A fixed asset group: assets that are depreciated together, with a stop value per year and regime. */
export interface FixedAssetGroup {
	readonly company: CompanyReference;
	/** GUID of the group. */
	readonly id: string;
	readonly name: string;
	readonly startYear: number;
	/** Stop value per year and regime, e.g. `group.stopValues[2026]?.fiscal`. */
	readonly stopValues: Readonly<Record<number, Readonly<Partial<Record<FixedAssetRegime, string>>>>>;
	readonly version: number;
}

/** @internal */
export function fixedAssetSummaryFromJson(json: JsonReader, company: CompanyReference): FixedAssetSummary {
	const balances = json.object('youngestBalances');

	return {
		company,
		id: json.uuid('id'),
		code: json.string('code'),
		description: json.string('description'),
		status: json.enum('status', FIXED_ASSET_STATUSES),
		postingErrorMessage: json.nullableString('postingErrorMessage'),
		lastDepreciatedPeriod: nullablePeriod(json, 'lastDepreciatedPeriod'),
		investmentDate: json.date('investmentDate'),
		firstUseDate: json.date('firstUseDate'),
		disposeDate: json.nullableDate('disposeDate'),
		disposePrice: json.amount('disposePrice'),
		netBookValue: balances.amount('netBookValue'),
		purchaseValue: balances.amount('purchaseValue'),
		groupId: json.nullableUuid('groupId'),
		version: json.int('version'),
	};
}

/** @internal */
export function fixedAssetFromJson(json: JsonReader, company: CompanyReference): FixedAsset {
	const labels = json.object('labels');
	const balances = json.object('youngestBalances');
	const account = json.object('purchaseValueAccount');
	const currentPeriodNumbers: Partial<Record<FixedAssetRegime, number>> = {};
	const groups: Record<string, number> = {};

	for (const current of json.list('currentPeriodNumbers')) {
		currentPeriodNumbers[current.enum('regime', REGIMES)] = current.int('periodNumber');
	}

	for (const group of json.list('groups')) {
		groups[group.uuid('id')] = group.int('yearFrom');
	}

	return {
		company,
		id: json.uuid('id'),
		code: json.string('code'),
		description: json.string('description'),
		status: json.enum('status', FIXED_ASSET_STATUSES),
		currency: json.string('currency'),
		supplierId: json.nullableUuid('supplierId'),
		projectId: json.nullableUuid('projectId'),
		transactionIds: json.list('transactions').map((transaction) => transaction.uuid('id')),
		nextPeriodToDepreciate: nullablePeriod(json, 'nextPeriodToDepreciate'),
		depreciationSettings: json.list('depreciationSettings').map(depreciationSettingsFromJson),
		investmentDate: labels.date('investmentDate'),
		firstUseDate: labels.date('firstUseDate'),
		freeTexts: [
			labels.nullableString('free1'),
			labels.nullableString('free2'),
			labels.nullableString('free3'),
			labels.nullableString('free4'),
			labels.nullableString('free5'),
		],
		licensePlate: labels.nullableString('licensePlate'),
		serialNumber: labels.nullableString('serialNumber'),
		taxReasonId: labels.nullableUuid('taxReasonId'),
		taxReasonAmount: labels.nullableAmount('taxReasonAmount'),
		locations: labels.list('locations').map(timeRelatedFromJson),
		partners: labels.list('partners').map((partner) => ({ id: partner.uuid('id'), from: partner.date('date') })),
		assetTypes: labels.list('assetTypes').map((types) => ({
			year: types.int('year'),
			type1Id: types.uuid('assetType1Id'),
			type2Id: types.nullableUuid('assetType2Id'),
			type2Required: types.bool('assetType2IsRequired'),
			type3Id: types.nullableUuid('assetType3Id'),
			type3Required: types.bool('assetType3IsRequired'),
		})),
		attachmentIds: json.strings('attachmentIds'),
		currentPeriodNumbers,
		purchaseValues: json.list('purchaseValues').map((value) => ({
			regime: value.enum('regime', REGIMES),
			amount: value.amount('amount'),
			fromPeriodNumber: value.int('periodFrom'),
			origin: value.string('origin'),
		})),
		classes: json.list('classes').map((item) => ({ id: item.uuid('id'), year: item.int('year') })),
		costCenters: json.list('costCenters').map(timeRelatedFromJson),
		groups,
		isImportedWithMimicHistory: json.bool('isImportedWithMimicHistory'),
		lastMimicPeriod: nullablePeriod(json, 'lastMimicPeriod'),
		lastRevaluationPeriod: nullablePeriod(json, 'lastRevaluationPeriod'),
		parents: json.list('parentFixedAssets').map(linkFromJson),
		children: json.list('childFixedAssets').map(linkFromJson),
		targetCompany: json.nullableString('targetCompany'),
		sourceCompany: json.nullableString('sourceCompany'),
		purchaseValueAccount: { id: account.uuid('id'), code: account.string('code'), name: account.string('name') },
		netBookValue: balances.amount('netBookValue'),
		purchaseValue: balances.amount('purchaseValue'),
		version: json.int('version'),
	};
}

/** @internal */
export function fixedAssetActionFromJson(json: JsonReader): FixedAssetAction {
	return {
		type: json.enum('action', ACTION_TYPES),
		timestamp: json.timestamp('timestamp'),
		user: json.string('user'),
		transactions: json.list('transactions').map((transaction) => {
			const number = transaction.string('number');

			if (!/^\d+$/.test(number)) {
				throw transaction.invalid('number', 'a transaction number');
			}

			return { dayBook: transaction.string('type'), number: Number(number) };
		}),
	};
}

/** @internal */
export function fixedAssetClassSummaryFromJson(json: JsonReader, company: CompanyReference): FixedAssetClassSummary {
	return {
		company,
		id: json.uuid('id'),
		name: json.string('name'),
		method: json.enum('method', DEPRECIATION_METHODS),
		lifetimeType: json.enum('lifetimeType', LIFETIME_TYPES),
		lifetime: json.decimal('lifetime'),
		used: json.bool('used'),
		version: json.int('version'),
	};
}

/** @internal */
export function fixedAssetClassFromJson(json: JsonReader, company: CompanyReference): FixedAssetClass {
	return {
		company,
		id: json.uuid('id'),
		code: json.string('code'),
		name: json.string('name'),
		activationStatus: json.enum('activationStatus', ['toBeActivated', 'active']),
		used: json.bool('used'),
		depreciationSettings: json.list('depreciationSettings').map((settings) => ({
			regime: settings.enum('regime', REGIMES),
			method: settings.enum('depreciationMethod', DEPRECIATION_METHODS),
			lifetimeType: settings.enum('lifetimeType', LIFETIME_TYPES),
			lifetime: settings.decimal('lifetime'),
		})),
		purchaseValueAccountId: json.uuid('purchaseValueAccountId'),
		depreciationBalanceAccountId: json.uuid('depreciationBalanceAccountId'),
		depreciationProfitAndLossAccountId: json.uuid('depreciationProfitAndLossAccountId'),
		disposalBalanceAccountId: json.uuid('disposalBalanceAccountId'),
		disposalResultAccountId: json.uuid('disposalResultAccountId'),
		revaluationBalanceAccountId: json.uuid('revaluationBalanceAccountId'),
		revaluationProfitAndLossAccountId: json.uuid('revaluationProfitAndLossAccountId'),
		revaluationDepreciationBalanceAccountId: json.uuid('revaluationDepreciationBalanceAccountId'),
		revaluationDepreciationProfitAndLossAccountId: json.uuid('revaluationDepreciationProfitAndLossAccountId'),
		version: json.int('version'),
	};
}

/** @internal */
export function fixedAssetGroupSummaryFromJson(json: JsonReader, company: CompanyReference): FixedAssetGroupSummary {
	return { company, id: json.uuid('id'), name: json.string('name') };
}

/** @internal */
export function fixedAssetGroupFromJson(json: JsonReader, company: CompanyReference): FixedAssetGroup {
	const stopValues: Record<number, Partial<Record<FixedAssetRegime, string>>> = {};

	for (const stopValue of json.list('stopValues')) {
		const year = stopValue.int('year');
		const values: Partial<Record<FixedAssetRegime, string>> = stopValues[year] ?? {};

		stopValues[year] = values;

		for (const value of stopValue.object('valuesPerRegime').list('values')) {
			values[value.enum('regime', REGIMES)] = value.amount('value');
		}
	}

	return {
		company,
		id: json.uuid('id'),
		name: json.string('name'),
		startYear: json.int('startYear'),
		stopValues,
		version: json.int('version'),
	};
}

function depreciationSettingsFromJson(json: JsonReader): DepreciationSettings {
	return {
		regime: json.enum('regime', REGIMES),
		startPeriod: periodFromJson(json.object('startYearPeriod')),
		startDate: json.date('startDate'),
		remainderValue: json.amount('remainderValue'),
		isRemainderValueImplicit: json.nullableBool('isRemainderValueImplicit'),
		stopValue: json.amount('stopValue'),
		methods: json.list('methods').map((method) => ({
			method: method.enum('depreciationMethod', DEPRECIATION_METHODS),
			lifetimeType: method.enum('lifetimeType', LIFETIME_TYPES),
			lifetime: method.decimal('lifetime'),
			from: periodFromJson(method.object('period')),
		})),
	};
}

/** `{"id": "…", "year": 2021, "periodNumber": 12}`. */
function timeRelatedFromJson(json: JsonReader): TimeRelatedReference {
	return { id: json.uuid('id'), from: periodFromJson(json) };
}

function linkFromJson(json: JsonReader): FixedAssetLink {
	return {
		id: json.uuid('id'),
		description: json.string('assetDescription'),
		relation: json.enum('fixedAssetAction', ['split', 'merge']),
	};
}

/** `{"year": 2021, "periodNumber": 4}`. */
function periodFromJson(json: JsonReader): Period {
	const year = json.int('year');
	const number = json.int('periodNumber');

	try {
		return periodOf(year, number);
	} catch {
		throw json.invalid('periodNumber', `a period of ${year}`);
	}
}

function nullablePeriod(json: JsonReader, name: string): Period | null {
	const period = json.nullableObject(name);

	return period === null ? null : periodFromJson(period);
}
