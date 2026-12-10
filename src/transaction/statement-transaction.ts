import type { Organisation } from '../organisation.js';
import type { XmlReader } from '../process-xml/xml-reader.js';
import { element, elementWithAttributes, optionalElement, type XmlFragment } from '../soap/envelope.js';
import { amountToCents, centsToAmount, toAmount } from '../values.js';
import {
	type DebitCreditSide,
	type DetailLine,
	optionalAmount,
	optionalInt,
	requireTotal,
	type TotalLine,
	type TransactionBase,
	transactionBaseFromXml,
	transactionLinesFromXml,
	type VatLine,
} from './transaction.js';
import {
	checkDimension,
	type DetailLineInput,
	detailLineToInput,
	optionalText,
	type TransactionInputBase,
	transactionBaseToInput,
	transactionXml,
} from './transaction-input.js';

/**
 * A bank or cash transaction as Twinfield returns it: one statement, with a total line on the bank or cash account and
 * detail (and VAT) lines for what the money is for.
 */
export interface StatementTransaction extends TransactionBase {
	/** Number of the bank or cash statement (not the transaction number); `null` when not set. */
	readonly statementNumber: number | null;
	/** Opening balance; `0.00` when not set. */
	readonly startValue: string;
	/** Closing balance; `0.00` when not set. */
	readonly closeValue: string;
	/** The line on the bank or cash account, with the total including VAT. */
	readonly total: TotalLine;
	readonly details: readonly DetailLine[];
	readonly vat: readonly VatLine[];
	/** Total including VAT, signed: positive when money came in, negative when it went out. */
	readonly balance: string;
}

/** A detail line of a bank or cash transaction: `credit` when money is received, `debit` when it is paid. */
export interface StatementLineInput extends DetailLineInput {
	readonly debitCredit: DebitCreditSide;
}

/**
 * A bank or cash transaction to create: one statement.
 *
 * ```ts
 * {
 *   dayBook: 'BNK',
 *   account: '1010',
 *   date: '2026-11-03',
 *   statementNumber: 245,
 *   startValue: '1000.00',
 *   lines: [
 *     { debitCredit: 'credit', dim1: '1300', dim2: '1000', value: '121.00', invoiceNumber: '2026-0042' },
 *     { debitCredit: 'debit', dim1: '4500', value: '10.00', vatCode: 'IH', vatValue: '2.10' },
 *   ],
 * }
 * ```
 *
 * The SDK calculates the total line on the bank or cash account (debit when money came in on balance, credit
 * otherwise) and, with an opening balance, the closing balance, so the transaction always balances.
 */
export interface StatementTransactionInput extends TransactionInputBase {
	/**
	 * The bank or cash account (`dim1` of the total line), e.g. `1010`: the `generalLedgerAccount` of the bank or cash
	 * book.
	 */
	readonly account: string;
	/** Number of the bank or cash statement (not the transaction number); 0 or more. */
	readonly statementNumber?: number | null | undefined;
	/**
	 * Opening balance, e.g. `'1000.00'`; may be negative. With it, the closing balance is calculated; without it,
	 * Twinfield sets both to zero.
	 */
	readonly startValue?: string | null | undefined;
	/** Description of the total line, at most 40 characters. */
	readonly description?: string | null | undefined;
	readonly lines: readonly StatementLineInput[];
}

/** @internal */
export function statementTransactionFromXml(transaction: XmlReader, organisation: Organisation): StatementTransaction {
	const header = transaction.child('header');
	const lines = transactionLinesFromXml(transaction);
	const total = requireTotal(transaction, lines);

	return {
		...transactionBaseFromXml(transaction, organisation),
		statementNumber: optionalInt(header, 'statementnumber'),
		startValue: optionalAmount(header, 'startvalue') ?? '0.00',
		closeValue: optionalAmount(header, 'closevalue') ?? '0.00',
		total,
		details: lines.details,
		vat: lines.vat,
		balance: total.debitCredit === 'debit' || total.value === '0.00' ? total.value : `-${total.value}`,
	};
}

/** The input with all values of the transaction, to change and pass to `save()`. @internal */
export function statementTransactionToInput(
	transaction: StatementTransaction,
): StatementTransactionInput & { readonly number: number } {
	return {
		...transactionBaseToInput(transaction, transaction.vat),
		number: transaction.number,
		account: transaction.total.dim1.code,
		statementNumber: transaction.statementNumber,
		startValue: transaction.startValue,
		description: transaction.total.description,
		lines: transaction.details.map((line) => ({ ...detailLineToInput(line), debitCredit: line.debitCredit })),
	};
}

/** @internal */
export function statementTransactionXml(input: StatementTransactionInput, company: string, name: string): XmlFragment {
	const account = checkDimension('Account (dim1 of the total line)', input.account);
	const statementNumber = input.statementNumber ?? undefined;

	if (statementNumber !== undefined && (!Number.isInteger(statementNumber) || statementNumber < 0)) {
		throw new RangeError(`Statement number must be 0 or more, ${statementNumber} given.`);
	}

	const startValue =
		input.startValue === null || input.startValue === undefined || input.startValue === ''
			? undefined
			: toAmount(input.startValue);

	return transactionXml(input, company, {
		name,
		defaultSide: () => undefined,
		validate: () => undefined,
		// Credit positive: money came in.
		header: (_input, balance) => [
			optionalElement('statementnumber', statementNumber),
			optionalElement('startvalue', startValue),
			optionalElement(
				'closevalue',
				startValue === undefined ? undefined : centsToAmount(amountToCents(startValue) + balance),
			),
		],
		totalLine: (_input, balance) =>
			elementWithAttributes(
				'line',
				{ type: 'total', id: '1' },
				element('dim1', account),
				element('debitcredit', balance < 0n ? 'credit' : 'debit'),
				element('value', centsToAmount(balance < 0n ? -balance : balance)),
				optionalElement('description', optionalText('Total line description', input.description, 40)),
			),
	});
}
