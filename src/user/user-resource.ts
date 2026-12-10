import { CompanyError } from '../company-error.js';
import type { DeleteResult } from '../dimension/dimension.js';
import { UnexpectedResponseError } from '../errors.js';
import { CodeNameSearch } from '../finder/code-name-search.js';
import { FinderType } from '../finder/finder-type.js';
import type { Organisation } from '../organisation.js';
import { ProcessXmlError, type ProcessXmlResult } from '../process-xml/process-xml.js';
import { element, elementWithAttributes, type XmlFragment } from '../soap/envelope.js';
import type { Twinfield } from '../twinfield.js';
import { checkMaxLength } from '../values.js';
import { type User, type UserStatus, type UserSummary, userFromXml, userStatusFromXml } from './user.js';
import { UserAlreadyExistsError, UserNotFoundError } from './user-errors.js';
import {
	deleteReasonCode,
	mergeUser,
	type UserChanges,
	type UserDeleteReason,
	type UserInput,
	userXml,
} from './user-input.js';

/**
 * Users of the organisation: who may log in, with which role, and to which companies.
 *
 * ```ts
 * const users = twinfield.company('1000').users;
 *
 * for (const summary of await users.list()) console.log(summary.code, summary.name);
 *
 * const me = await users.current(); // the user of the access token
 * await users.update('JDOE', { weekHours: 32, grantAccessTo: ['1001'] });
 * await users.delete('JDOE', { reason: 'noLongerOperative', comment: 'Left the company' });
 * ```
 *
 * Users belong to the organisation, not to a company, but Twinfield needs a company in the request: any company of
 * the client works.
 *
 * Twinfield refusals are thrown as `ProcessXmlError`, with the messages per element.
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/users/
 */
export class UserResource {
	readonly #twinfield: Twinfield;

	constructor(twinfield: Twinfield) {
		this.#twinfield = twinfield;
	}

	/** All users, over all Finder pages. */
	async list(signal?: AbortSignal): Promise<UserSummary[]> {
		return this.search().toArray(signal);
	}

	/**
	 * Users by code and name, e.g. `search('*AI').inCode().get()`. Finder type `USR`; also see
	 * `withMutualCompanies()` and `withoutAccessRules()`.
	 */
	search(pattern = '*'): CodeNameSearch<UserSummary> {
		this.#assertCompany();

		const query = this.#twinfield.finder(FinderType.Users).pattern(pattern);

		return CodeNameSearch.forOrganisation(query, userSummaryFromRow);
	}

	/**
	 * The user with all settings.
	 *
	 * @throws UserNotFoundError When there is no user with this code.
	 */
	async get(code: string, signal?: AbortSignal): Promise<User> {
		const request = element('read', element('type', 'user'), element('code', code));
		const result = await this.#send(request, code, signal);

		return userFromXml(result.reader(), await this.#twinfield.organisation(signal));
	}

	/** The user, or `undefined` when there is no user with this code. */
	async find(code: string, signal?: AbortSignal): Promise<User | undefined> {
		try {
			return await this.get(code, signal);
		} catch (error) {
			if (error instanceof UserNotFoundError) {
				return undefined;
			}

			throw error;
		}
	}

	/** The user of the access token: who the client works as. */
	async current(signal?: AbortSignal): Promise<User> {
		this.#assertCompany();

		return this.get(await this.#twinfield.userCode(signal), signal);
	}

	/**
	 * Creates a user. Reads first, so an existing user is never overwritten.
	 *
	 * @throws UserAlreadyExistsError When the code is already in use.
	 */
	async create(user: UserInput, signal?: AbortSignal): Promise<User> {
		userXml(user);

		if ((await this.find(user.code, signal)) !== undefined) {
			throw new UserAlreadyExistsError(user.code);
		}

		return this.save(user, signal);
	}

	/**
	 * Changes a user. Reads it first and sends its settings with the changes, as `userInput()` gives them.
	 *
	 * @throws UserNotFoundError When there is no user with this code.
	 */
	async update(code: string, changes: UserChanges, signal?: AbortSignal): Promise<User> {
		return this.save(mergeUser(await this.get(code, signal), changes), signal);
	}

	/**
	 * Creates the user, or saves over it when the code exists (no existence check). Reads it back afterwards, so you
	 * always get the complete user.
	 */
	async save(user: UserInput, signal?: AbortSignal): Promise<User> {
		const request = userXml(user);

		this.#assertCompany();
		// Saving creates a missing user, so errors are not mapped to UserNotFoundError.
		await this.#twinfield.processXml(request, signal);

		return this.get(user.code, signal);
	}

	/**
	 * Deletes the user, optionally with the reason and a comment of at most 1000 characters. When the user is used in
	 * transactions, Twinfield hides it instead.
	 *
	 * @throws UserNotFoundError When there is no user with this code.
	 */
	async delete(
		code: string,
		options: {
			readonly reason?: UserDeleteReason | undefined;
			readonly comment?: string | undefined;
			readonly signal?: AbortSignal | undefined;
		} = {},
	): Promise<DeleteResult> {
		const { reason, comment, signal } = options;

		if (comment !== undefined && reason === undefined) {
			throw new TypeError('A delete comment needs a reason.');
		}

		const deleteReason =
			reason === undefined
				? undefined
				: element(
						'deletereason',
						element('code', deleteReasonCode(reason)),
						comment === undefined || comment === ''
							? undefined
							: element('comment', checkMaxLength('Delete comment', comment, 1000)),
					);
		const status = await this.#changeStatus(code, 'deleted', deleteReason, signal);

		if (status === 'active') {
			throw new UnexpectedResponseError(`User ${code} is still active after deleting it.`);
		}

		return status;
	}

	/**
	 * Makes a deleted or hidden user active again.
	 *
	 * @throws UserNotFoundError When there is no user with this code.
	 */
	async activate(code: string, signal?: AbortSignal): Promise<void> {
		await this.#changeStatus(code, 'active', undefined, signal);
	}

	async #changeStatus(
		code: string,
		status: 'active' | 'deleted',
		deleteReason: XmlFragment | undefined,
		signal?: AbortSignal,
	): Promise<UserStatus> {
		const request = elementWithAttributes('user', { status }, element('code', code), deleteReason);

		return userStatusFromXml((await this.#send(request, code, signal)).reader());
	}

	async #send(request: XmlFragment, code: string, signal?: AbortSignal): Promise<ProcessXmlResult> {
		this.#assertCompany();

		try {
			return await this.#twinfield.processXml(request, signal);
		} catch (error) {
			if (error instanceof ProcessXmlError) {
				throw UserNotFoundError.fromProcessXml(error, code) ?? error;
			}

			throw error;
		}
	}

	/** Without company, Twinfield refuses the request (error 359). */
	#assertCompany(): void {
		if (this.#twinfield.companyCode === undefined) {
			throw new CompanyError(
				"Twinfield needs a company for user requests, although users belong to the organisation: use company('1000') first, any company works.",
			);
		}
	}
}

/** A Finder `USR` row: code and name. */
function userSummaryFromRow(row: string[], index: number, organisation: Organisation): UserSummary {
	const [code = '', name = ''] = row;

	if (row.length !== 2 || code === '' || name === '') {
		throw new UnexpectedResponseError(`Finder user row ${index} is not a code and a name: ${JSON.stringify(row)}.`);
	}

	return { organisation, code, name };
}
