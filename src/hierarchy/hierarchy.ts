import type { ResultReader } from '../command-query/result-reader.js';
import { UnexpectedResponseError } from '../errors.js';
import type { GeneralLedgerAccountType } from '../general-ledger-account/general-ledger-account.js';
import type { CompanyReference, Organisation } from '../organisation.js';

/**
 * Which balance of a general ledger account a node shows: the balance, or only a debit or only a credit balance. An
 * account with `debit` is usually also bound to another node with `credit`, e.g. a bank account that can be
 * overdrawn.
 */
export type HierarchyBalanceType = 'balance' | 'debit' | 'credit';

/** Access to a reporting structure: none, use it in reports, bind accounts to it, or edit it. */
export type HierarchyAccessType = 'none' | 'use' | 'bind' | 'edit';

/** @internal Wire values. */
export const BALANCE_TYPES: Readonly<Record<HierarchyBalanceType, string>> = {
	balance: 'Balance',
	debit: 'Debit',
	credit: 'Credit',
};

/** @internal Wire values. */
export const ACCESS_TYPES: Readonly<Record<HierarchyAccessType, string>> = {
	none: 'None',
	use: 'Use',
	bind: 'Bind',
	edit: 'Edit',
};

/** A general ledger account bound to a node of a reporting structure. */
export interface HierarchyAccount {
	/** Balance sheet (`BAS`) or profit and loss (`PNL`). */
	readonly type: GeneralLedgerAccountType;
	/** Code of the general ledger account, e.g. `1100`. */
	readonly code: string;
	readonly balanceType: HierarchyBalanceType;
}

/**
 * A node (level) of a reporting structure, with the general ledger accounts bound to it and its child nodes. Live, a
 * node has either accounts or child nodes, never both.
 */
export interface HierarchyNode {
	/** Internal ID of the node, for `bind()` and `unbind()`. */
	readonly id: number;
	/** Unique within the reporting structure. The root node has the code of the structure. */
	readonly code: string;
	readonly name: string;
	/** `null` when empty. */
	readonly description: string | null;
	/** Accounts of the company the reporting structure was read for. */
	readonly accounts: readonly HierarchyAccount[];
	readonly children: readonly HierarchyNode[];
	/** The number of times the node was changed; Twinfield checks it on save. */
	readonly touched: number;
}

/**
 * Access right to a reporting structure for a user, a role or a company, or (all `null`) for everyone else. Live, a
 * reporting structure has one access right per user and a last one for everyone else.
 */
export interface HierarchyAccess {
	readonly type: HierarchyAccessType;
	/** `null` when the access right is not for one company. */
	readonly officeCode: string | null;
	/** `null` when the access right is not for a role. */
	readonly roleCode: string | null;
	/** `null` when the access right is not for a user. */
	readonly userCode: string | null;
	/**
	 * Twinfield's `AccessRightTabAccesible`, undocumented. Live, `true` for the access rights of a user and `false`
	 * for the one of everyone else.
	 */
	readonly accessRightTabAccessible: boolean;
}

/**
 * A reporting structure (rapportagestructuur): a tree of nodes with general ledger accounts, e.g. RGS. The nodes are
 * the same for every company of the organisation; the accounts bound to them are those of `company`.
 */
export interface Hierarchy {
	/** Company the accounts belong to, with its organisation. */
	readonly company: CompanyReference;
	readonly code: string;
	readonly name: string;
	/** `null` when empty. */
	readonly description: string | null;
	/** The top node, with the code and name of the reporting structure. */
	readonly rootNode: HierarchyNode;
	readonly accessRights: readonly HierarchyAccess[];
	/** The number of times the reporting structure was changed; Twinfield checks it on save. */
	readonly touched: number;
}

/** A reporting structure in search results. Use `get()` for the nodes and accounts. */
export interface HierarchySummary {
	/** Reporting structures belong to the organisation: every company has the same ones. */
	readonly organisation: Organisation;
	readonly code: string;
	readonly name: string;
}

/** A node in search results, without the node ID: use `get()` and `findHierarchyNode()` for that. */
export interface HierarchyNodeSummary {
	readonly organisation: Organisation;
	/** Code of the reporting structure the node belongs to. */
	readonly hierarchyCode: string;
	readonly code: string;
	readonly name: string;
}

/** The node with this code, the root node included; `undefined` when there is none. */
export function findHierarchyNode(from: Hierarchy | HierarchyNode, code: string): HierarchyNode | undefined {
	return allHierarchyNodes(from).find((node) => node.code === code);
}

/** The root node (or the given node) and all nodes below it, in tree order (depth first). */
export function allHierarchyNodes(from: Hierarchy | HierarchyNode): HierarchyNode[] {
	const node = 'rootNode' in from ? from.rootNode : from;

	return [node, ...node.children.flatMap((child) => allHierarchyNodes(child))];
}

/** The accounts of the root node (or the given node) and of all nodes below it, in tree order. */
export function allHierarchyAccounts(from: Hierarchy | HierarchyNode): HierarchyAccount[] {
	return allHierarchyNodes(from).flatMap((node) => node.accounts);
}

/**
 * The tree as lines of text, e.g. for a console:
 *
 * ```text
 * \-MGMT Management report
 *   |-1 Activa
 *   | \-1100 (BAS, balance)
 *   \-2 Resultaat
 * ```
 *
 * A reporting structure is drawn from its root node; a node without itself, from its accounts and child nodes.
 *
 * @param options.accounts `false` draws the nodes only.
 */
export function hierarchyTree(from: Hierarchy | HierarchyNode, options: { accounts?: boolean } = {}): string[] {
	const accounts = options.accounts ?? true;
	const items = (node: HierarchyNode): (HierarchyNode | HierarchyAccount)[] =>
		accounts ? [...node.accounts, ...node.children] : [...node.children];
	const lines: string[] = [];
	const draw = (list: readonly (HierarchyNode | HierarchyAccount)[], prefix: string): void => {
		list.forEach((item, index) => {
			const last = index === list.length - 1;

			if ('children' in item) {
				lines.push(`${prefix}${last ? '\\-' : '|-'}${item.code} ${item.name}`);
				draw(items(item), `${prefix}${last ? '  ' : '| '}`);
			} else {
				lines.push(`${prefix}${last ? '\\-' : '|-'}${item.code} (${item.type}, ${item.balanceType})`);
			}
		});
	};

	draw('rootNode' in from ? [from.rootNode] : items(from), '');

	return lines;
}

/** @internal The `<hierarchy>` of a Load or Save response. */
export function hierarchyFromXml(hierarchy: ResultReader, company: CompanyReference): Hierarchy {
	return {
		company,
		code: nonEmpty(hierarchy, 'Code'),
		name: nonEmpty(hierarchy, 'Name'),
		description: hierarchy.nullableString('Description'),
		rootNode: nodeFromXml(hierarchy.child('RootNode')),
		accessRights: hierarchy.list('AccessRights', 'HierarchyAccess').map(accessFromXml),
		touched: hierarchy.int('Touched'),
	};
}

/** @internal A Finder row of `HIE`: code and name. */
export function hierarchySummaryFromRow(row: string[], index: number, organisation: Organisation): HierarchySummary {
	const [code, name] = codeAndName(row, index, 'reporting structure');

	return { organisation, code, name };
}

/** @internal A Finder row of `HND`: code and name. */
export function hierarchyNodeSummaryFromRow(
	row: string[],
	index: number,
	organisation: Organisation,
	hierarchyCode: string,
): HierarchyNodeSummary {
	const [code, name] = codeAndName(row, index, 'reporting structure node');

	return { organisation, hierarchyCode, code, name };
}

function codeAndName(row: string[], index: number, what: string): [string, string] {
	const [code = '', name = ''] = row;

	if (code === '' || name === '') {
		throw new UnexpectedResponseError(`Finder ${what} row ${index} has no code or name: ${JSON.stringify(row)}.`);
	}

	return [code, name];
}

function nodeFromXml(node: ResultReader): HierarchyNode {
	return {
		id: node.int('Id'),
		code: nonEmpty(node, 'Code'),
		name: nonEmpty(node, 'Name'),
		description: node.nullableString('Description'),
		accounts: node.list('Accounts', 'HierarchyAccount').map(accountFromXml),
		children: node.list('ChildNodes', 'HierarchyNode').map(nodeFromXml),
		touched: node.int('Touched'),
	};
}

function accountFromXml(account: ResultReader): HierarchyAccount {
	return {
		type: account.enum('Type', ['BAS', 'PNL']),
		code: nonEmpty(account, 'Code'),
		balanceType: fromWire(account, 'BalanceType', BALANCE_TYPES),
	};
}

function accessFromXml(access: ResultReader): HierarchyAccess {
	return {
		type: fromWire(access, 'Type', ACCESS_TYPES),
		// Empty elements: the access right is not for a company, role or user.
		officeCode: access.nullableString('OfficeCode'),
		roleCode: access.nullableString('RoleCode'),
		userCode: access.nullableString('UserCode'),
		accessRightTabAccessible: access.bool('AccessRightTabAccesible'),
	};
}

/** The readable value of a wire value, e.g. `Balance` → `balance`. */
function fromWire<T extends string>(reader: ResultReader, name: string, values: Readonly<Record<T, string>>): T {
	const wire = reader.enum(name, Object.values<string>(values));

	return (Object.keys(values) as T[]).find((key) => values[key] === wire) as T;
}

function nonEmpty(reader: ResultReader, name: string): string {
	const value = reader.string(name);

	if (value === '') {
		throw new UnexpectedResponseError(`${reader.path}/${name} is empty.`);
	}

	return value;
}
