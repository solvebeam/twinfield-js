import type { Organisation } from '../organisation.js';
import type { XmlReader } from '../process-xml/xml-reader.js';
import type { XmlFragment } from '../soap/envelope.js';
import type { Twinfield } from '../twinfield.js';
import { type SaveManyResult, TransactionClient } from './transaction-client.js';
import { checkNew, mergeInput, type TransactionInputBase } from './transaction-input.js';

/** How a resource reads and writes its kind of transaction. @internal */
export interface TransactionMapping<TTransaction, TInput> {
	/** For messages, e.g. `Journal transactions`. */
	readonly kind: string;
	fromXml(transaction: XmlReader, organisation: Organisation): TTransaction;
	toXml(input: TInput, company: string): XmlFragment;
	toInput(transaction: TTransaction): TInput;
}

/**
 * What the resources of journal, sales and purchase transactions have in common: read, create, change, post and
 * delete. Only provisional transactions can be changed, posted or deleted. Twinfield refusals are thrown as
 * `ProcessXmlError`, with the messages per element.
 */
export abstract class TransactionResource<TTransaction, TInput extends TransactionInputBase, TChanges> {
	/** @internal */
	protected readonly client: TransactionClient<TTransaction, TInput>;
	readonly #toInput: (transaction: TTransaction) => TInput;

	/** @internal */
	constructor(twinfield: Twinfield, mapping: TransactionMapping<TTransaction, TInput>) {
		this.client = new TransactionClient(twinfield, mapping.kind, mapping.fromXml, mapping.toXml);
		this.#toInput = mapping.toInput;
	}

	/**
	 * @param dayBook Day book code, e.g. `MEMO`, `VRK` or `INK`.
	 * @throws TransactionNotFoundError When there is no such transaction, or it was deleted.
	 */
	get(dayBook: string, number: number, signal?: AbortSignal): Promise<TTransaction> {
		return this.client.get(dayBook, number, signal);
	}

	/** The transaction, or `undefined` when it does not exist or was deleted. */
	find(dayBook: string, number: number, signal?: AbortSignal): Promise<TTransaction | undefined> {
		return this.client.find(dayBook, number, signal);
	}

	/**
	 * Creates a new transaction; Twinfield gives it a number. Checks the input before anything is sent.
	 *
	 * @throws TypeError When the input has a number: use `update()` to change a transaction.
	 */
	async create(input: TInput, signal?: AbortSignal): Promise<TTransaction> {
		checkNew(input);

		return this.client.save(input, signal);
	}

	/**
	 * Changes a provisional transaction. Reads it first: a value you leave out keeps its current value, `lines` and
	 * `vatLines` replace all lines.
	 *
	 * @throws TransactionNotFoundError When there is no such transaction.
	 */
	async update(dayBook: string, number: number, changes: TChanges, signal?: AbortSignal): Promise<TTransaction> {
		const current = this.#toInput(await this.get(dayBook, number, signal));

		return this.client.save(mergeInput(current, changes as Partial<TInput>), signal);
	}

	/** Creates the transaction, or replaces it when the input has a number (one request, no check). */
	save(input: TInput, signal?: AbortSignal): Promise<TTransaction> {
		return this.client.save(input, signal);
	}

	/**
	 * Saves several transactions in one request. Twinfield saves the valid ones, so this does not throw when some
	 * fail: check the result.
	 */
	saveMany(inputs: readonly TInput[], signal?: AbortSignal): Promise<SaveManyResult<TTransaction, TInput>> {
		return this.client.saveMany(inputs, signal);
	}

	/** Posts a provisional transaction: it becomes final and can no longer be changed or deleted. */
	post(dayBook: string, number: number, signal?: AbortSignal): Promise<void> {
		return this.client.post(dayBook, number, signal);
	}

	/** Deletes a provisional transaction. Twinfield requires a reason. */
	delete(dayBook: string, number: number, reason: string, signal?: AbortSignal): Promise<void> {
		return this.client.delete(dayBook, number, reason, signal);
	}
}
