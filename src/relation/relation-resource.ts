import { type DeleteResult, DimensionRequests } from '../dimension/dimension.js';
import { DimensionAlreadyExistsError, DimensionNotFoundError } from '../dimension/dimension-errors.js';
import type { CodeNameSearch } from '../finder/code-name-search.js';
import { type CodeNameSummary, codeNameSummaryMapper } from '../finder/code-name-summary.js';
import type { Organisation } from '../organisation.js';
import type { XmlReader } from '../process-xml/xml-reader.js';
import type { XmlFragment } from '../soap/envelope.js';
import type { Twinfield } from '../twinfield.js';
import { emptyToNull } from '../values.js';
import type { Relation, RelationInput } from './relation.js';
import { type DimensionChangeSearch, dimensionChangeSearch } from './relation.js';

/** How a resource reads, writes and merges its kind of relation. */
export interface RelationKind<TRelation extends Relation, TInput extends RelationInput, TChanges> {
	/** Dimension type, e.g. `DEB`. */
	readonly type: string;
	/** E.g. `Customer`. */
	readonly what: string;
	/** E.g. `Customers`. */
	readonly plural: string;
	/** REST path of the changes, e.g. `/organisations/{organisationId}/companies/{companyId}/sales/customers/changes`. */
	readonly changesPath: string;
	fromXml(dimension: XmlReader, organisation: Organisation): TRelation;
	toXml(input: TInput, company: string, current?: TRelation): XmlFragment;
	merge(current: TRelation, changes: TChanges): TInput;
}

/**
 * The resource of customers and suppliers: the same requests, with their own fields.
 *
 * @internal
 */
export abstract class RelationResource<TRelation extends Relation, TInput extends RelationInput, TChanges> {
	readonly #twinfield: Twinfield;
	readonly #requests: DimensionRequests;
	readonly #kind: RelationKind<TRelation, TInput, TChanges>;

	protected constructor(twinfield: Twinfield, kind: RelationKind<TRelation, TInput, TChanges>) {
		this.#twinfield = twinfield;
		this.#requests = new DimensionRequests(twinfield, kind.type, kind.what, kind.plural);
		this.#kind = kind;
	}

	/**
	 * By code and name (the default), e.g. `search('*Example*').inName().get()`, or on bank account
	 * (`inBankAccount()`) or address fields (`inAddress()`). `*` matches anything, `?` one character.
	 */
	search(pattern = '*'): CodeNameSearch<CodeNameSummary> {
		return this.#requests.search(pattern, codeNameSummaryMapper(this.#kind.what.toLowerCase()));
	}

	/** @throws DimensionNotFoundError When there is none with this code. */
	async get(code: string, signal?: AbortSignal): Promise<TRelation> {
		const dimension = await this.#requests.read(code, signal);

		return this.#kind.fromXml(dimension, await this.#requests.organisation(signal));
	}

	/** `undefined` when there is none with this code. */
	async find(code: string, signal?: AbortSignal): Promise<TRelation | undefined> {
		try {
			return await this.get(code, signal);
		} catch (error) {
			if (error instanceof DimensionNotFoundError) {
				return undefined;
			}

			throw error;
		}
	}

	/**
	 * Creates it. Without a code, Twinfield gives the next free code; with a code, this reads first, so an existing
	 * one is never overwritten. Only what you set is sent: anything else gets the default of the dimension type.
	 *
	 * @throws DimensionAlreadyExistsError When the code is already in use.
	 */
	async create(input: TInput, signal?: AbortSignal): Promise<TRelation> {
		this.#kind.toXml(input, this.#requests.companyCode());

		const code = emptyToNull(input.code);

		if (code !== null && (await this.find(code, signal)) !== undefined) {
			throw new DimensionAlreadyExistsError(this.#kind.type, code);
		}

		return this.save(input, signal);
	}

	/**
	 * Changes it. Reads first and sends every current value with the changes, so a value you leave out keeps its
	 * current value and `null` clears it. A list you pass (addresses, bank accounts, groups, posting rules, payment
	 * conditions) replaces the current one: give an existing address or bank account its `id` to keep it, and an
	 * existing posting rule you leave out is deleted.
	 *
	 * @throws DimensionNotFoundError When there is none with this code.
	 */
	async update(code: string, changes: TChanges, signal?: AbortSignal): Promise<TRelation> {
		const current = await this.get(code, signal);
		const request = this.#kind.toXml(this.#kind.merge(current, changes), this.#requests.companyCode(), current);

		return this.#kind.fromXml(await this.#requests.save(request, signal), await this.#requests.organisation(signal));
	}

	/**
	 * Creates it, or changes it when the code exists (one request, no check). Only what you set is sent; on an
	 * existing one the rest stays as it is.
	 */
	async save(input: TInput, signal?: AbortSignal): Promise<TRelation> {
		const dimension = await this.#requests.save(this.#kind.toXml(input, this.#requests.companyCode()), signal);

		return this.#kind.fromXml(dimension, await this.#requests.organisation(signal));
	}

	/**
	 * Deletes it. When it is used in a transaction, Twinfield hides it instead.
	 *
	 * @throws DimensionNotFoundError When there is none with this code.
	 */
	delete(code: string, signal?: AbortSignal): Promise<DeleteResult> {
		return this.#requests.delete(code, signal);
	}

	/**
	 * Makes a deleted or hidden one active again.
	 *
	 * @throws DimensionNotFoundError When there is none with this code.
	 */
	activate(code: string, signal?: AbortSignal): Promise<void> {
		return this.#requests.activate(code, signal);
	}

	/**
	 * The ones changed on or after this moment (REST API), also deleted and archived ones, with their GUID (the `uid`
	 * of the dimension). Use it to keep a copy in sync: `for await (const change of customers.changes(since))`.
	 *
	 * @param since A `Date`, or `yyyy-mm-ddThh:mm:ss` with `Z` or an offset.
	 */
	changes(since: string | Date): DimensionChangeSearch {
		return dimensionChangeSearch(this.#twinfield, this.#kind.changesPath, since);
	}
}
