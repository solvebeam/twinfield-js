import { ResultReader } from '../command-query/result-reader.js';
import { CompanyError } from '../company-error.js';
import { UnexpectedResponseError } from '../errors.js';
import { CodeNameSearch } from '../finder/code-name-search.js';
import { FinderType } from '../finder/finder-type.js';
import { element, type XmlFragment } from '../soap/envelope.js';
import type { Twinfield } from '../twinfield.js';
import {
	type Hierarchy,
	type HierarchyNode,
	type HierarchyNodeSummary,
	type HierarchySummary,
	hierarchyFromXml,
	hierarchyNodeSummaryFromRow,
	hierarchySummaryFromRow,
} from './hierarchy.js';
import { HierarchyError, type HierarchyMessage, HierarchyNotFoundError, MESSAGE_CODES } from './hierarchy-errors.js';
import {
	accountsXml,
	type HierarchyAccountInput,
	type HierarchyInput,
	hierarchyInput,
	hierarchyXml,
} from './hierarchy-input.js';

type Operation = 'Load' | 'Save' | 'Bind' | 'Unbind' | 'Hide' | 'Delete';

/** The kind of messages in `<Operation>Result`; Hide and Delete use the messages of Load. */
const RESULT_MESSAGES: Readonly<Record<Operation, keyof typeof MESSAGE_CODES>> = {
	Load: 'MessageOfHierarchyLoadMessage',
	Save: 'MessageOfHierarchySaveMessage',
	Bind: 'MessageOfHierarchyBindMessage',
	Unbind: 'MessageOfHierarchyUnbindMessage',
	Hide: 'MessageOfHierarchyLoadMessage',
	Delete: 'MessageOfHierarchyLoadMessage',
};

/**
 * Reporting structures (rapportagestructuren, `hierarchies.asmx`): search, read, save, bind and unbind general
 * ledger accounts, hide and delete.
 *
 * ```ts
 * const hierarchies = twinfield.company('1000').hierarchies;
 *
 * for await (const summary of hierarchies.search()) console.log(summary.code, summary.name);
 *
 * const hierarchy = await hierarchies.get('RGS');
 * console.log(hierarchyTree(hierarchy).join('\n'));
 *
 * const node = findHierarchyNode(hierarchy, 'A1');
 * if (node) await hierarchies.bind(node, [{ type: 'BAS', code: '1100' }]);
 * await hierarchies.update('MGMT', (input) => changeHierarchyNode(input, 'R', (node) => ({ ...node, name: 'Sales' })));
 * ```
 *
 * Reporting structures belong to the organisation: every company has the same nodes. The accounts bound to the
 * nodes differ per company: `get()`, `bind()` and `unbind()` work on the accounts of the company of the client,
 * which is required.
 *
 * Twinfield refusals are thrown as `HierarchyError`, an unknown code as `HierarchyNotFoundError`.
 *
 * @see https://developers.twinfield.com/documentation/api/miscellaneous/hierarchy/
 */
export class HierarchyResource {
	readonly #twinfield: Twinfield;

	constructor(twinfield: Twinfield) {
		this.#twinfield = twinfield;
	}

	/**
	 * Reporting structures by code and name, e.g. `search('RGS*').toArray()`. Finder type `HIE`; every company of the
	 * organisation gives the same ones.
	 */
	search(pattern = '*'): CodeNameSearch<HierarchySummary> {
		this.#companyCode();

		return CodeNameSearch.forOrganisation(
			this.#twinfield.finder(FinderType.Hierarchies).pattern(pattern),
			hierarchySummaryFromRow,
		);
	}

	/**
	 * The nodes of a reporting structure by code and name, the root node included. The results are not in tree order
	 * and have no node ID and no accounts: use `get()` for those. Finder type `HND`; an unknown reporting structure
	 * gives no results.
	 */
	searchNodes(hierarchyCode: string, pattern = '*'): CodeNameSearch<HierarchyNodeSummary> {
		this.#companyCode();

		const query = this.#twinfield.finder(FinderType.HierarchyNodes).pattern(pattern).option('hierarchy', hierarchyCode);

		return CodeNameSearch.forOrganisation(query, (row, index, organisation) =>
			hierarchyNodeSummaryFromRow(row, index, organisation, hierarchyCode),
		);
	}

	/**
	 * The reporting structure with all nodes, and the accounts of the company of the client.
	 *
	 * @throws HierarchyNotFoundError When there is no reporting structure with this code.
	 */
	async get(code: string, signal?: AbortSignal): Promise<Hierarchy> {
		const response = await this.#send('Load', [element('hierarchyCode', code)], code, signal);

		return hierarchyFromXml(response.child('hierarchy'), await this.#twinfield.companyReference(signal));
	}

	/** The reporting structure, or `undefined` when there is none with this code. */
	async find(code: string, signal?: AbortSignal): Promise<Hierarchy | undefined> {
		try {
			return await this.get(code, signal);
		} catch (error) {
			if (error instanceof HierarchyNotFoundError) {
				return undefined;
			}

			throw error;
		}
	}

	/**
	 * Creates or replaces a reporting structure, with all nodes and access rights, and returns it as Twinfield saved
	 * it. Start from `hierarchyInput(hierarchy)`, or use `update()`, to change an existing one.
	 *
	 * @throws HierarchyError With the messages of the structure, its nodes (`message.node`) and access rights, e.g.
	 *   `Touched` when someone else saved it in the meantime.
	 */
	async save(input: HierarchyInput, signal?: AbortSignal): Promise<Hierarchy> {
		const response = await this.#send('Save', [hierarchyXml(input)], undefined, signal);
		const saved = response.nullableChild('hierarchy');

		if (saved === null) {
			throw new UnexpectedResponseError('SaveResponse has no hierarchy and no error message.');
		}

		return hierarchyFromXml(saved, await this.#twinfield.companyReference(signal));
	}

	/**
	 * Reads the reporting structure, applies `change` to its input and saves it. The nodes keep their IDs.
	 *
	 * ```ts
	 * await hierarchies.update('MGMT', (input) => ({ ...input, description: 'For the board' }));
	 * ```
	 *
	 * @throws HierarchyNotFoundError When there is no reporting structure with this code.
	 */
	async update(
		code: string,
		change: (input: HierarchyInput) => HierarchyInput,
		signal?: AbortSignal,
	): Promise<Hierarchy> {
		return this.save(change(hierarchyInput(await this.get(code, signal))), signal);
	}

	/**
	 * Binds general ledger accounts of the company of the client to a node, e.g.
	 * `bind(node, [{ type: 'BAS', code: '1110', balanceType: 'debit' }])`.
	 *
	 * @param node The node, or its ID.
	 * @throws HierarchyError E.g. `BindingNotUnique` when an account is already bound to another node.
	 */
	async bind(
		node: HierarchyNode | number,
		accounts: readonly HierarchyAccountInput[],
		signal?: AbortSignal,
	): Promise<void> {
		await this.#send('Bind', this.#bindContent(node, accounts), undefined, signal);
	}

	/**
	 * Unbinds general ledger accounts of the company of the client from a node.
	 *
	 * @param node The node, or its ID.
	 */
	async unbind(
		node: HierarchyNode | number,
		accounts: readonly HierarchyAccountInput[],
		signal?: AbortSignal,
	): Promise<void> {
		await this.#send('Unbind', this.#bindContent(node, accounts), undefined, signal);
	}

	/** Hides the reporting structure. @throws HierarchyNotFoundError */
	async hide(code: string, signal?: AbortSignal): Promise<void> {
		await this.#send('Hide', [element('hierarchyCode', code)], code, signal);
	}

	/** Deletes the reporting structure; Delete is in the WSDL, not in the documentation. @throws HierarchyNotFoundError */
	async delete(code: string, signal?: AbortSignal): Promise<void> {
		await this.#send('Delete', [element('hierarchyCode', code)], code, signal);
	}

	#bindContent(node: HierarchyNode | number, accounts: readonly HierarchyAccountInput[]): XmlFragment[] {
		const id = typeof node === 'number' ? node : node.id;

		if (!Number.isInteger(id) || id < 1) {
			throw new RangeError(`A node ID must be a whole number from 1, ${id} given.`);
		}

		return [element('node', String(id)), element('office', this.#companyCode()), accountsXml('accounts', accounts)];
	}

	/**
	 * Sends the request and returns the `<Operation>Response`, after throwing the error messages in
	 * `<Operation>Result` (and for Save, those of the nodes and access rights).
	 *
	 * @param hierarchyCode For Load, Hide and Delete: `InvalidCode` means not found.
	 */
	async #send(
		operation: Operation,
		content: XmlFragment[],
		hierarchyCode: string | undefined,
		signal: AbortSignal | undefined,
	): Promise<ResultReader> {
		this.#companyCode();

		const expected = `${operation}Response`;
		const payload = await this.#twinfield.call(
			'hierarchies',
			`http://www.twinfield.com/${operation}`,
			element(operation, ...content),
			signal,
		);

		if (payload.name !== expected) {
			throw new UnexpectedResponseError(`Expected <${expected}>, got <${payload.name}>.`);
		}

		const response = ResultReader.fromSoapPayload(payload);
		const itemName = RESULT_MESSAGES[operation];
		let errors = errorsOf(response.list(`${operation}Result`, itemName).map((item) => message(item, itemName)));
		const saved = operation === 'Save' ? response.nullableChild('hierarchy') : null;

		if (saved !== null) {
			// The messages of the nodes and access rights are in the returned reporting structure.
			errors = [...errors, ...nodeErrors(saved.child('RootNode')), ...accessErrors(saved)];
		}

		const [first] = errors;

		if (first === undefined) {
			return response;
		}

		if (hierarchyCode !== undefined && first.code === 'InvalidCode') {
			throw new HierarchyNotFoundError(hierarchyCode, first.text);
		}

		throw new HierarchyError(operation, errors);
	}

	#companyCode(): string {
		const code = this.#twinfield.companyCode;

		if (code === undefined) {
			throw new CompanyError("Reporting structures need a company in the request header: use company('1000') first.");
		}

		return code;
	}
}

function message(item: ResultReader, kind: keyof typeof MESSAGE_CODES, node: string | null = null): HierarchyMessage {
	return {
		type: item.enum('Type', ['Error', 'Warning', 'Informational']),
		code: item.enum('Code', MESSAGE_CODES[kind]),
		text: item.string('Text'),
		parameters: item.list('Parameters', 'string').map((parameter) => (parameter.isNil() ? null : parameter.text())),
		node,
	};
}

function errorsOf(messages: HierarchyMessage[]): HierarchyMessage[] {
	return messages.filter((item) => item.type === 'Error');
}

/** Error messages of a saved node and the nodes below it. */
function nodeErrors(node: ResultReader): HierarchyMessage[] {
	const code = node.string('Code');
	const kind = 'MessageOfHierarchyNodeMessage';

	return [
		...errorsOf(node.list('Messages', kind).map((item) => message(item, kind, code))),
		...node.list('ChildNodes', 'HierarchyNode').flatMap(nodeErrors),
	];
}

/** Error messages of the access rights of a saved reporting structure. */
function accessErrors(hierarchy: ResultReader): HierarchyMessage[] {
	const kind = 'MessageOfHierarchyAccessMessage';

	return hierarchy
		.list('AccessRights', 'HierarchyAccess')
		.flatMap((access) => errorsOf(access.list('Messages', kind).map((item) => message(item, kind))));
}
