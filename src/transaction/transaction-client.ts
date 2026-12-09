import { CompanyError } from '../company-error.js';
import { UnexpectedResponseError } from '../errors.js';
import type { Organisation } from '../organisation.js';
import { ProcessXmlError, type ProcessXmlMessage, type ProcessXmlResult } from '../process-xml/process-xml.js';
import { childElements, localName, type XmlNode } from '../process-xml/xml-node.js';
import type { XmlReader } from '../process-xml/xml-reader.js';
import { element, elementWithAttributes, type XmlFragment } from '../soap/envelope.js';
import type { Twinfield } from '../twinfield.js';
import { checkCode } from '../values.js';
import { TransactionNotFoundError } from './transaction-errors.js';

/** A transaction of `saveMany()` that Twinfield saved. */
export interface SavedTransaction<TTransaction, TInput> {
	readonly saved: true;
	/** Position in the inputs of `saveMany()`, from 0. */
	readonly index: number;
	readonly input: TInput;
	readonly transaction: TTransaction;
	readonly warnings: readonly ProcessXmlMessage[];
}

/** A transaction of `saveMany()` that Twinfield refused. */
export interface FailedTransaction<TInput> {
	readonly saved: false;
	/** Position in the inputs of `saveMany()`, from 0. */
	readonly index: number;
	readonly input: TInput;
	/** At least one; `path` says where, e.g. `transactions/transaction[2]/lines/line[2]/dim2`. */
	readonly errors: readonly ProcessXmlMessage[];
	readonly warnings: readonly ProcessXmlMessage[];
	/** All errors on one line, e.g. for a log: `path: text; path: text`. */
	readonly message: string;
}

/**
 * The result of `saveMany()`: per input, in the same order, a saved or a failed transaction. Twinfield saves the
 * valid transactions even when others fail.
 *
 * ```ts
 * const result = await twinfield.company('1000').journalTransactions.saveMany(inputs);
 *
 * for (const saved of result.saved) console.log('Saved', saved.transaction.number);
 * for (const failed of result.failed) console.log('Failed', failed.index, failed.message);
 * ```
 */
export interface SaveManyResult<TTransaction, TInput> {
	readonly results: readonly (SavedTransaction<TTransaction, TInput> | FailedTransaction<TInput>)[];
	readonly saved: readonly SavedTransaction<TTransaction, TInput>[];
	readonly failed: readonly FailedTransaction<TInput>[];
	readonly allSaved: boolean;
}

/**
 * Reads, saves, posts and deletes transactions on the XML web services; the resource of each kind of transaction
 * uses it with its own model.
 *
 * @internal
 */
export class TransactionClient<TTransaction, TInput> {
	readonly #twinfield: Twinfield;
	readonly #kind: string;
	readonly #map: (transaction: XmlReader, organisation: Organisation) => TTransaction;
	readonly #toXml: (input: TInput, company: string) => XmlFragment;

	/**
	 * @param kind For messages, e.g. `Journal transactions`.
	 * @param map Maps a `<transaction>` element of a response to the model.
	 * @param toXml The `<transaction>` element of a request.
	 */
	constructor(
		twinfield: Twinfield,
		kind: string,
		map: (transaction: XmlReader, organisation: Organisation) => TTransaction,
		toXml: (input: TInput, company: string) => XmlFragment,
	) {
		this.#twinfield = twinfield;
		this.#kind = kind;
		this.#map = map;
		this.#toXml = toXml;
	}

	/** @throws TransactionNotFoundError Also when the transaction was deleted. */
	async get(dayBook: string, number: number, signal?: AbortSignal): Promise<TTransaction> {
		const request = element(
			'read',
			element('type', 'transaction'),
			element('office', this.companyCode()),
			element('code', checkCode(dayBook)),
			element('number', checkNumber(number)),
		);
		let result: ProcessXmlResult;

		try {
			result = await this.#twinfield.processXml(request, signal);
		} catch (error) {
			if (error instanceof ProcessXmlError) {
				throw TransactionNotFoundError.fromProcessXml(error, dayBook, number) ?? error;
			}

			throw error;
		}

		// Not documented: a deleted transaction comes back with location="deleted" and no lines.
		if (result.root.attributes.location === 'deleted') {
			throw TransactionNotFoundError.deletedTransaction(dayBook, number);
		}

		return this.#mapRoot(result, signal);
	}

	async find(dayBook: string, number: number, signal?: AbortSignal): Promise<TTransaction | undefined> {
		try {
			return await this.get(dayBook, number, signal);
		} catch (error) {
			if (error instanceof TransactionNotFoundError) {
				return undefined;
			}

			throw error;
		}
	}

	async save(input: TInput, signal?: AbortSignal): Promise<TTransaction> {
		const result = await this.#twinfield.processXml(this.#toXml(input, this.companyCode()), signal);

		return this.#mapRoot(result, signal);
	}

	async saveMany(inputs: readonly TInput[], signal?: AbortSignal): Promise<SaveManyResult<TTransaction, TInput>> {
		if (inputs.length === 0) {
			return { results: [], saved: [], failed: [], allSaved: true };
		}

		const company = this.companyCode();
		const request = element(
			'transactions',
			inputs.map((input) => this.#toXml(input, company)),
		);
		let result: ProcessXmlResult;

		try {
			result = await this.#twinfield.processXml(request, signal);
		} catch (error) {
			if (!(error instanceof ProcessXmlError)) {
				throw error;
			}

			// Some transactions may have been saved; the result says which.
			result = error.result;
		}

		const root = result.reader();

		if (localName(root.node) !== 'transactions') {
			throw new UnexpectedResponseError(`Expected a <transactions> response, got <${localName(root.node)}>.`);
		}

		const elements = root.list('transaction');

		if (elements.length !== inputs.length) {
			throw new UnexpectedResponseError(`Sent ${inputs.length} transactions, got ${elements.length} back.`);
		}

		const messages = result.messages();
		const organisation = await this.#twinfield.organisation(signal);
		const results = elements.map(
			(transaction, index): SavedTransaction<TTransaction, TInput> | FailedTransaction<TInput> => {
				const own = messages.filter((message) => contains(transaction.node, message.node));
				const errors = own.filter((message) => message.type === 'error');
				const warnings = own.filter((message) => message.type === 'warning');
				const input = inputs[index] as TInput;

				switch (transaction.attribute('result')) {
					case '1':
						return { saved: true, index, input, transaction: this.#map(transaction, organisation), warnings };
					case '0':
						return {
							saved: false,
							index,
							input,
							errors,
							warnings,
							message: errors.map((error) => `${error.path}: ${error.text}`).join('; '),
						};
					default:
						throw new UnexpectedResponseError(
							`${transaction.path}/@result is "${transaction.attribute('result')}", expected 1 or 0.`,
						);
				}
			},
		);
		const saved = results.filter((item) => item.saved);
		const failed = results.filter((item) => !item.saved);

		return { results, saved, failed, allSaved: failed.length === 0 };
	}

	/** Posts a provisional transaction: it becomes final. */
	async post(dayBook: string, number: number, signal?: AbortSignal): Promise<void> {
		await this.#action('post', dayBook, number, {}, [], signal);
	}

	/** Deletes a provisional transaction. */
	async delete(dayBook: string, number: number, reason: string, signal?: AbortSignal): Promise<void> {
		if (reason.trim() === '') {
			throw new TypeError('Deleting a transaction needs a reason.');
		}

		await this.#action('delete', dayBook, number, { reason }, [], signal);
	}

	/** Includes the transaction in the pay or collect runs of Twinfield, or excludes it (`paystatus` `N`). */
	async changePayStatus(dayBook: string, number: number, include: boolean, signal?: AbortSignal): Promise<void> {
		await this.#action('changepaystatus', dayBook, number, {}, include ? [] : [element('paystatus', 'N')], signal);
	}

	companyCode(): string {
		const code = this.#twinfield.companyCode;

		if (code === undefined) {
			throw new CompanyError(`${this.#kind} belong to a company: use company('1000') first.`);
		}

		return code;
	}

	async #action(
		action: string,
		dayBook: string,
		number: number,
		attributes: Record<string, string>,
		children: XmlFragment[],
		signal: AbortSignal | undefined,
	): Promise<void> {
		const request = elementWithAttributes(
			'transaction',
			{ action, ...attributes },
			element('office', this.companyCode()),
			element('code', checkCode(dayBook)),
			element('number', checkNumber(number)),
			...children,
		);

		await this.#twinfield.processXml(request, signal);
	}

	async #mapRoot(result: ProcessXmlResult, signal: AbortSignal | undefined): Promise<TTransaction> {
		const root = result.reader();

		if (localName(root.node) !== 'transaction') {
			throw new UnexpectedResponseError(`Expected a <transaction> response, got <${localName(root.node)}>.`);
		}

		return this.#map(root, await this.#twinfield.organisation(signal));
	}
}

function checkNumber(number: number): number {
	if (!Number.isInteger(number) || number < 1) {
		throw new RangeError(`Transaction number must be 1 or more, ${number} given.`);
	}

	return number;
}

function contains(ancestor: XmlNode, node: XmlNode): boolean {
	return ancestor === node || childElements(ancestor).some((child) => contains(child, node));
}
