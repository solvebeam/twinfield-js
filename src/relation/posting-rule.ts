import type { XmlReader } from '../process-xml/xml-reader.js';
import { element, elementWithAttributes, type XmlFragment } from '../soap/envelope.js';
import { checkCode, checkMaxLength, checkVatCode, emptyToNull, toAmount } from '../values.js';

/**
 * A line of a posting rule: the share (ratio) of the amount that goes to a general ledger account, optionally with a
 * cost center, project and VAT code. A line without ratio only proposes the account, cost center and VAT code: the
 * user enters the amount when booking.
 */
export interface PostingRuleLine {
	/** General ledger account (dimension 1), e.g. `8000`. */
	readonly generalLedgerAccount: string;
	/** Share of the rule, e.g. `'78.4'`; the ratios of a rule add up to 100. `null` for a line without fixed share. */
	readonly ratio: string | null;
	/** Cost center (dimension 2). */
	readonly costCenter: string | null;
	/** Project or asset (dimension 3). */
	readonly project: string | null;
	readonly vatCode: string | null;
	/** At most 40 characters. */
	readonly description: string | null;
	/** Destination company for intercompany postings; `null` for the same company. */
	readonly company: string | null;
}

/** A posting rule of a customer or supplier: how an amount is split over general ledger accounts. */
export interface PostingRule {
	readonly id: number;
	/** Currency code, e.g. `EUR`; `null` for a rule without amount. */
	readonly currency: string | null;
	/** E.g. `'125.00'`; `null` for a rule that only splits, without fixed amount. */
	readonly amount: string | null;
	/** At most 40 characters. */
	readonly description: string | null;
	readonly lines: readonly PostingRuleLine[];
}

/** A line of a posting rule to send. */
export interface PostingRuleLineInput {
	readonly generalLedgerAccount: string;
	/** E.g. `'100'` or `'78.4'`; leave it out for a line without fixed share. */
	readonly ratio?: string | null | undefined;
	readonly costCenter?: string | null | undefined;
	readonly project?: string | null | undefined;
	readonly vatCode?: string | null | undefined;
	readonly description?: string | null | undefined;
	readonly company?: string | null | undefined;
}

/** A posting rule to send. With the `id` of an existing rule Twinfield changes that rule, without it adds one. */
export interface PostingRuleInput {
	readonly id?: number | null | undefined;
	/** E.g. `EUR`. */
	readonly currency?: string | null | undefined;
	/** E.g. `'125.00'`. */
	readonly amount?: string | null | undefined;
	readonly description?: string | null | undefined;
	readonly lines?: readonly PostingRuleLineInput[] | undefined;
	/** `true` to delete the existing rule with this id (status `deleted`). */
	readonly deleted?: boolean | undefined;
}

const RATIO = /^\d+(?:\.\d+)?$/;

/** @internal */
export function postingRuleFromXml(rule: XmlReader): PostingRule {
	const id = rule.intAttribute('id');
	const amount = rule.child('amount');

	if (id < 1) {
		throw rule.invalid('a posting rule with id 1 or more');
	}

	let value: string | null = null;

	// Optional in Twinfield: a rule can have an empty <currency/> and <amount/>.
	if (amount.text() !== '') {
		value = rule.amount('amount');
	}

	return {
		id,
		currency: rule.nullableString('currency'),
		amount: value,
		description: rule.nullableString('description'),
		// Twinfield keeps an empty line (no account, ratio or anything else) in a rule whose lines were cleared; it
		// holds nothing, so it is left out.
		lines: rule
			.child('lines')
			.list('line')
			.filter((line) => line.text().trim() !== '')
			.map(postingRuleLineFromXml),
	};
}

function postingRuleLineFromXml(line: XmlReader): PostingRuleLine {
	const ratio = line.child('ratio');

	// Empty for a line without fixed share, as seen in live posting rules of suppliers.
	if (ratio.text() !== '' && !RATIO.test(ratio.text())) {
		throw ratio.invalid('a ratio');
	}

	// Twinfield leaves out <dimension2> and <dimension3> when they are not set.
	const optional = (name: string): string | null => emptyToNull(line.nullableChild(name)?.text());

	return {
		generalLedgerAccount: line.string('dimension1'),
		ratio: emptyToNull(ratio.text()),
		costCenter: optional('dimension2'),
		project: optional('dimension3'),
		vatCode: line.nullableString('vatcode'),
		description: line.nullableString('description'),
		company: optional('office'),
	};
}

/**
 * A posting rule as input, with its id: what `update()` sends for a rule you do not change.
 *
 * @internal
 */
export function postingRuleToInput(rule: PostingRule): PostingRuleInput {
	return { ...rule };
}

/**
 * The `<postingrule>` element.
 *
 * @throws TypeError For an invalid id, currency, amount, ratio, code or a text that is too long.
 * @internal
 */
export function postingRuleXml(rule: PostingRuleInput): XmlFragment {
	const id = rule.id ?? null;

	if (id !== null && (!Number.isSafeInteger(id) || id < 1)) {
		throw new TypeError(`Posting rule id must be 1 or more, ${id} given.`);
	}

	if (rule.deleted === true && id === null) {
		throw new TypeError('Only an existing posting rule (with an id) can be deleted.');
	}

	const currency = emptyToNull(rule.currency);

	if (currency !== null) {
		checkCode(currency);
	}

	const amount = emptyToNull(rule.amount);
	const description = emptyToNull(rule.description);

	if (description !== null) {
		checkMaxLength('Posting rule description', description, 40);
	}

	return elementWithAttributes(
		'postingrule',
		{ id: id === null ? undefined : String(id), status: rule.deleted === true ? 'deleted' : 'active' },
		element('currency', currency ?? ''),
		element('amount', amount === null ? '' : toAmount(amount)),
		element('description', description ?? ''),
		element('lines', (rule.lines ?? []).map(postingRuleLineXml)),
	);
}

function postingRuleLineXml(line: PostingRuleLineInput): XmlFragment {
	checkCode(line.generalLedgerAccount);

	const ratio = emptyToNull(line.ratio);

	if (ratio !== null && !RATIO.test(ratio)) {
		throw new TypeError(`"${ratio}" is not a ratio: use a positive numeric string with a dot, e.g. "78.4".`);
	}

	const costCenter = emptyToNull(line.costCenter);
	const project = emptyToNull(line.project);
	const vatCode = emptyToNull(line.vatCode);
	const description = emptyToNull(line.description);
	const company = emptyToNull(line.company);

	for (const code of [costCenter, project]) {
		if (code !== null) {
			checkCode(code);
		}
	}

	if (vatCode !== null) {
		checkVatCode(vatCode);
	}

	if (description !== null) {
		checkMaxLength('Posting rule line description', description, 40);
	}

	if (company !== null) {
		checkMaxLength('Posting rule line company', company, 16);
	}

	return element(
		'line',
		element('office', company ?? ''),
		element('dimension1', line.generalLedgerAccount),
		element('dimension2', costCenter ?? ''),
		element('dimension3', project ?? ''),
		element('ratio', ratio ?? ''),
		element('vatcode', vatCode ?? ''),
		element('description', description ?? ''),
	);
}
