import { UnexpectedResponseError } from '../errors.js';
import type { CompanyReference } from '../organisation.js';
import type { XmlReader } from '../process-xml/xml-reader.js';
import {
	sendOnOriginal,
	type TransactionReference,
	transactionReferenceFromXml,
} from '../transaction/transaction-reference.js';
import type { Twinfield } from '../twinfield.js';

/**
 * The reversal of a journal transaction: the original transaction, the reversed transaction Twinfield made for it (a
 * complete reverse, in the reversal day book, e.g. `MEMOTEGENBOEKING`) and the reversal setting.
 */
export interface Reversal {
	readonly original: TransactionReference;
	/**
	 * The reversed transaction, or `null` when there is none (yet), e.g. for a provisional transaction with only
	 * settings.
	 */
	readonly reversed: TransactionReference | null;
	/** The reversed transaction is (to be) posted in the period after the original one. */
	readonly reverseInNextPeriod: boolean;
}

/**
 * Reversals of journal transactions: read, reverse a final transaction, set the reversal of a provisional one, and
 * undo that.
 *
 * ```ts
 * const reversals = twinfield.company('1000').reversalTransactions;
 *
 * const reversal = await reversals.get('MEMO', 202600003);
 *
 * if (reversal.reversed === null) {
 *   const reversed = await reversals.postFinal('MEMO', 202600003);
 * }
 * ```
 *
 * Twinfield makes the reversed transaction itself, as a complete reverse of the original, in the reversal day book of
 * the journal. Read it with `journalTransactions`. Other refusals are thrown as `ProcessXmlError`.
 *
 * @see https://developers.twinfield.com/documentation/api/transaction-data/reversal-transactions/
 */
export class ReversalTransactionResource {
	readonly #twinfield: Twinfield;

	constructor(twinfield: Twinfield) {
		this.#twinfield = twinfield;
	}

	/**
	 * The reversal of a journal transaction; `reversed` is `null` when there is no reversed transaction. Not
	 * documented: a deleted transaction is still found, with `reversed` `null`.
	 *
	 * @param dayBook Journal day book code, e.g. `MEMO`.
	 * @throws TransactionNotFoundError When there is no such journal transaction.
	 */
	async get(dayBook: string, number: number, signal?: AbortSignal): Promise<Reversal> {
		return this.#send('getreversetransactioninfo', dayBook, number, signal);
	}

	/**
	 * Reverses a final journal transaction: Twinfield creates the reversed transaction, posts it as final and links it
	 * to the original.
	 *
	 * @returns The reversed transaction.
	 * @throws ProcessXmlError When Twinfield refuses it, e.g. for a provisional transaction.
	 */
	async postFinal(dayBook: string, number: number, signal?: AbortSignal): Promise<TransactionReference> {
		const { reversed } = await this.#send('postfinal', dayBook, number, signal);

		if (reversed === null) {
			throw new UnexpectedResponseError('reverse/reversed is missing after postfinal.');
		}

		return reversed;
	}

	/**
	 * Saves the reversal settings of a provisional journal transaction; there is no reversed transaction yet.
	 *
	 * @throws ProcessXmlError When Twinfield refuses it, e.g. for a final transaction.
	 */
	postProvisional(dayBook: string, number: number, signal?: AbortSignal): Promise<Reversal> {
		return this.#send('postprovisional', dayBook, number, signal);
	}

	/** Removes the reversal settings of a provisional journal transaction. */
	async undo(dayBook: string, number: number, signal?: AbortSignal): Promise<void> {
		await sendOnOriginal(this.#twinfield, 'Reversals', 'reverse', 'undo', dayBook, number, [], signal);
	}

	async #send(action: string, dayBook: string, number: number, signal?: AbortSignal): Promise<Reversal> {
		const { response, company } = await sendOnOriginal(
			this.#twinfield,
			'Reversals',
			'reverse',
			action,
			dayBook,
			number,
			[],
			signal,
		);

		return reversalFromXml(response, company);
	}
}

function reversalFromXml(reverse: XmlReader, company: CompanyReference): Reversal {
	const reversed = reverse.nullableChild('reversed');

	return {
		original: transactionReferenceFromXml(reverse.child('original'), company),
		reversed: reversed === null ? null : transactionReferenceFromXml(reversed, company),
		reverseInNextPeriod: reverse.child('settings').bool('reverseinnextperiod'),
	};
}
