import { TwinfieldError } from '../errors.js';
import type { ProcessXmlError } from '../process-xml/process-xml.js';
import { childElements, localName } from '../process-xml/xml-node.js';

/**
 * The transaction does not exist in the company, e.g. `MEMO` 202699999. Also thrown when the day book does not exist,
 * because the transaction then cannot exist, and when the transaction was deleted: see {@link deleted}.
 */
export class TransactionNotFoundError extends TwinfieldError {
	override name = 'TransactionNotFoundError';

	readonly dayBook: string;
	readonly number: number;
	/** The message of Twinfield, in the language of the user. */
	readonly reason: string;
	/**
	 * The transaction existed but was deleted. `twinfield.deletedTransactions` has the reason and who deleted it.
	 */
	readonly deleted: boolean;

	constructor(dayBook: string, number: number, reason: string, deleted = false, options?: ErrorOptions) {
		super(`Transaction ${dayBook} ${number} not found: ${reason}`, options);
		this.dayBook = dayBook;
		this.number = number;
		this.reason = reason;
		this.deleted = deleted;
	}

	/**
	 * The transaction was deleted. Twinfield still returns it, with `location="deleted"`, the header and no lines.
	 *
	 * @internal
	 */
	static deletedTransaction(dayBook: string, number: number): TransactionNotFoundError {
		return new TransactionNotFoundError(dayBook, number, 'the transaction was deleted.', true);
	}

	/**
	 * The not-found error when Twinfield refused a read because the transaction does not exist, or `undefined` for any
	 * other error.
	 *
	 * Twinfield then answers with an empty transaction with the error on it:
	 * `<transaction msgtype="error" msg="De boeking bestaat niet." result="0" />`. The message is in the language of
	 * the user, so the structure decides, not the text.
	 *
	 * @internal
	 */
	static fromProcessXml(error: ProcessXmlError, dayBook: string, number: number): TransactionNotFoundError | undefined {
		const root = error.result.root;
		const [first] = error.result.errors();
		const hasLines = childElements(root).some((child) => localName(child) === 'lines');

		if (localName(root) !== 'transaction' || hasLines || first === undefined) {
			return undefined;
		}

		return new TransactionNotFoundError(dayBook, number, first.text, false, { cause: error });
	}
}
