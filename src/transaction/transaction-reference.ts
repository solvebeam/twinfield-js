import { CompanyError } from '../company-error.js';
import { UnexpectedResponseError } from '../errors.js';
import { type CompanyReference, sameOrganisation } from '../organisation.js';
import { ProcessXmlError } from '../process-xml/process-xml.js';
import { localName } from '../process-xml/xml-node.js';
import type { XmlReader } from '../process-xml/xml-reader.js';
import { element, elementWithAttributes, type XmlContent } from '../soap/envelope.js';
import type { Twinfield } from '../twinfield.js';
import { checkCode } from '../values.js';
import { TransactionNotFoundError } from './transaction-errors.js';

/**
 * Points to a transaction without its contents: the company, day book and number, e.g. the original and the reversed
 * transaction of a reversal. Read the transaction itself with the resource of its kind, e.g.
 * `twinfield.company(reference.company.code).journalTransactions.get(reference.dayBook, reference.number)`.
 */
export interface TransactionReference {
	/** The company (office) with its organisation. */
	readonly company: CompanyReference;
	/** Day book (transaction type) code, e.g. `MEMO`. */
	readonly dayBook: string;
	/** Transaction number, e.g. `202600003`. */
	readonly number: number;
}

/** Whether two references point to the same transaction: the same company, day book and number. */
export function sameTransaction(a: TransactionReference, b: TransactionReference): boolean {
	return (
		sameOrganisation(a.company.organisation, b.company.organisation) &&
		a.company.code === b.company.code &&
		a.dayBook === b.dayBook &&
		a.number === b.number
	);
}

/** From an element with `<office>`, `<code>` and `<number>`, e.g. `<original>` of a reversal. @internal */
export function transactionReferenceFromXml(transaction: XmlReader, company: CompanyReference): TransactionReference {
	const office = transaction.string('office');
	const number = transaction.int('number');

	if (number < 1) {
		throw transaction.child('number').invalid('a transaction number of 1 or more');
	}

	return {
		company: office === company.code ? company : { organisation: company.organisation, code: office },
		dayBook: transaction.string('code'),
		number,
	};
}

/**
 * Sends a request on an original transaction, as reversals and spreads have them:
 * `<root action="…"><original><office/><code/><number/></original>…</root>`. Checks that the response is about the
 * same transaction.
 *
 * @throws TransactionNotFoundError When Twinfield refused it because the transaction does not exist: then the only
 *   error is on `<original>`.
 * @internal
 */
export async function sendOnOriginal(
	twinfield: Twinfield,
	kind: string,
	root: 'reverse' | 'spread',
	action: string,
	dayBook: string,
	number: number,
	content: XmlContent[],
	signal: AbortSignal | undefined,
): Promise<{ readonly response: XmlReader; readonly company: CompanyReference }> {
	if (twinfield.companyCode === undefined) {
		throw new CompanyError(`${kind} belong to a company: use company('1000') first.`);
	}

	checkCode(dayBook);

	if (!Number.isInteger(number) || number < 1) {
		throw new RangeError(`Transaction number must be 1 or more, ${number} given.`);
	}

	const company = await twinfield.companyReference(signal);
	const request = elementWithAttributes(
		root,
		{ action },
		element('original', element('office', company.code), element('code', dayBook), element('number', number)),
		...content,
	);
	let response: XmlReader;

	try {
		response = (await twinfield.processXml(request, signal)).reader();
	} catch (error) {
		if (error instanceof ProcessXmlError) {
			const errors = error.result.errors();
			const [first] = errors;

			// The message is in the language of the user, so the structure decides, not the text.
			if (errors.length === 1 && first?.path === `${root}/original`) {
				throw new TransactionNotFoundError(dayBook, number, first.text, false, { cause: error });
			}
		}

		throw error;
	}

	if (localName(response.node) !== root) {
		throw new UnexpectedResponseError(`Expected a <${root}> response, got <${localName(response.node)}>.`);
	}

	const original = transactionReferenceFromXml(response.child('original'), company);

	if (!sameTransaction(original, { company, dayBook, number })) {
		throw new UnexpectedResponseError(
			`Asked for ${dayBook} ${number} in ${company.code}, got ${original.dayBook} ${original.number} in ` +
				`${original.company.code}.`,
		);
	}

	return { response, company };
}

/**
 * Points to one line of a transaction: the company, day book, number and line number, e.g. the `<key>` of a row in
 * browse data. Together they identify a transaction line, e.g. in a shadow database.
 *
 * Browse data also lists draft transactions, which have no number yet: Twinfield gives them number `-1`, so several
 * drafts in a day book share the same reference. See {@link isDraftLine}.
 */
export interface TransactionLineReference {
	/** The company (office) with its organisation. */
	readonly company: CompanyReference;
	/** Day book (transaction type) code, e.g. `VRK`. */
	readonly dayBook: string;
	/** Transaction number, e.g. `202600003`, or `-1` for a draft transaction. */
	readonly number: number;
	/** Line number within the transaction, from 1. */
	readonly line: number;
}

/** Whether the line is of a draft transaction, which has no number yet (`-1`): then the reference is not unique. */
export function isDraftLine(line: TransactionLineReference): boolean {
	return line.number === -1;
}

/**
 * The transaction of a line, e.g. to read it with `journalTransactions.get()`.
 *
 * @throws TypeError For a line of a draft transaction, which has no number yet.
 */
export function transactionOfLine(line: TransactionLineReference): TransactionReference {
	if (isDraftLine(line)) {
		throw new TypeError(
			`Line ${line.line} of a draft transaction in day book ${line.dayBook} has no transaction number yet.`,
		);
	}

	return { company: line.company, dayBook: line.dayBook, number: line.number };
}

/** Whether two references point to the same line: the same company, day book, number and line number. */
export function sameTransactionLine(a: TransactionLineReference, b: TransactionLineReference): boolean {
	return sameTransaction(a, b) && a.line === b.line;
}
