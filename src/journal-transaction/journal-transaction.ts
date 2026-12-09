import type { Regime } from '../budget/budget.js';
import type { Organisation } from '../organisation.js';
import type { XmlReader } from '../process-xml/xml-reader.js';
import { optionalElement, type XmlFragment } from '../soap/envelope.js';
import {
	type DebitCreditSide,
	type DetailLine,
	requireNoTotal,
	sumAmounts,
	type TransactionBase,
	transactionBaseFromXml,
	transactionLinesFromXml,
	type VatLine,
} from '../transaction/transaction.js';
import {
	type DetailLineInput,
	detailLineToInput,
	type TransactionInputBase,
	transactionBaseToInput,
	transactionXml,
} from '../transaction/transaction-input.js';
import { centsToAmount } from '../values.js';

/**
 * A journal transaction as Twinfield returns it: a memorial booking without total line.
 *
 * @see https://developers.twinfield.com/documentation/api/transaction-data/journal-transactions/
 */
export interface JournalTransaction extends TransactionBase {
	/** Regime the transaction is booked in; `Generic` is visible in all regimes. */
	readonly regime: Regime;
	readonly details: readonly DetailLine[];
	/** The VAT of detail lines with a VAT code, booked by Twinfield on the VAT accounts. */
	readonly vat: readonly VatLine[];
	/** Sum of the debit lines (detail and VAT); equal to `credit`, because the transaction balances. */
	readonly debit: string;
	/** Sum of the credit lines (detail and VAT). */
	readonly credit: string;
}

/** A detail line of a journal transaction: the side is required. */
export interface JournalLineInput extends DetailLineInput {
	readonly debitCredit: DebitCreditSide;
}

/**
 * A journal transaction to create: a memorial booking, e.g. a correction, a reclassification, the wages or the
 * opening balance.
 *
 * ```ts
 * {
 *   dayBook: 'MEMO',
 *   date: '2026-11-30',
 *   lines: [
 *     { debitCredit: 'debit', dim1: '4008', value: '435.55' },
 *     { debitCredit: 'credit', dim1: '1300', dim2: '1000', value: '435.55', invoiceNumber: '11001770' },
 *   ],
 * }
 * ```
 *
 * A journal transaction has no total line: the lines must balance, which is checked before anything is sent. A line
 * with a VAT code needs the VAT amount: Twinfield books it on the VAT account, on the same side as the line. The kind
 * of journal (memorial, wages, opening balance, year end) is the day book; an opening balance goes in period 0, a
 * year end booking in period 55.
 */
export interface JournalTransactionInput extends TransactionInputBase {
	/** Without it, Twinfield uses `Generic`: visible in all regimes. */
	readonly regime?: Regime | null | undefined;
	/** At least two lines (with the VAT lines) that balance. */
	readonly lines: readonly JournalLineInput[];
}

/** Changes for `update()`: a value you leave out keeps its current value; `lines` and `vatLines` replace all lines. */
export type JournalTransactionChanges = Partial<Omit<JournalTransactionInput, 'dayBook' | 'number'>>;

const REGIMES = ['Generic', 'Fiscal', 'Commercial', 'Economic'] as const;

/** @internal */
export function journalTransactionFromXml(transaction: XmlReader, organisation: Organisation): JournalTransaction {
	const lines = transactionLinesFromXml(transaction);

	requireNoTotal(transaction, lines);

	const all = [...lines.details, ...lines.vat];
	const sum = (side: DebitCreditSide): string =>
		sumAmounts(all.filter((line) => line.debitCredit === side).map((line) => line.value));

	return {
		...transactionBaseFromXml(transaction, organisation),
		// Not in the documented response, but in every live response.
		regime: transaction.child('header').enum('regime', REGIMES),
		details: lines.details,
		vat: lines.vat,
		debit: sum('debit'),
		credit: sum('credit'),
	};
}

/**
 * The input with all values of the transaction, to change and pass to `save()`. `update()` does this for you.
 *
 * ```ts
 * const input = journalTransactionToInput(await journal.get('MEMO', 202600003));
 * await journal.save({ ...input, freeText1: 'Correction' });
 * ```
 */
export function journalTransactionToInput(transaction: JournalTransaction): JournalTransactionInput & {
	readonly number: number;
} {
	return {
		...transactionBaseToInput(transaction, transaction.vat),
		number: transaction.number,
		regime: transaction.regime,
		lines: transaction.details.map((line) => ({ ...detailLineToInput(line), debitCredit: line.debitCredit })),
	};
}

/** @internal */
export function journalTransactionXml(input: JournalTransactionInput, company: string): XmlFragment {
	return transactionXml(input, company, {
		name: 'Journal transaction',
		defaultSide: () => undefined,
		validate(input, linesTotal, lineCount) {
			if (lineCount < 2) {
				throw new TypeError(
					`Journal transaction in day book ${input.dayBook} has one line: it needs at least two that balance.`,
				);
			}

			if (linesTotal !== 0n) {
				const difference = centsToAmount(linesTotal < 0n ? -linesTotal : linesTotal);

				throw new TypeError(
					`Journal transaction in day book ${input.dayBook} does not balance: the credit lines are ` +
						`${difference} ${linesTotal < 0n ? 'less' : 'more'} than the debit lines.`,
				);
			}
		},
		header: (input) => [optionalElement('regime', input.regime ?? undefined)],
		totalLine: () => undefined,
	});
}
