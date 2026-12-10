import type { GeneralLedgerAccountType } from '../general-ledger-account/general-ledger-account.js';
import { element, type XmlFragment } from '../soap/envelope.js';
import {
	ACCESS_TYPES,
	BALANCE_TYPES,
	type Hierarchy,
	type HierarchyAccessType,
	type HierarchyBalanceType,
	type HierarchyNode,
} from './hierarchy.js';

/** A general ledger account to bind, e.g. `{ type: 'BAS', code: '1100' }`. */
export interface HierarchyAccountInput {
	readonly type: GeneralLedgerAccountType;
	readonly code: string;
	/** Default `balance`. */
	readonly balanceType?: HierarchyBalanceType;
}

/** A node to save with a reporting structure. */
export interface HierarchyNodeInput {
	/** Left out for a new node: Twinfield gives it an ID. Keep it for an existing node, so Twinfield updates it. */
	readonly id?: number;
	readonly code: string;
	readonly name: string;
	/** Left out, `null` or empty: none. */
	readonly description?: string | null;
	/** To change the accounts without saving the whole structure, use `bind()` and `unbind()`. */
	readonly accounts?: readonly HierarchyAccountInput[];
	readonly children?: readonly HierarchyNodeInput[];
	/** The `touched` value read with the node; 0 (the default) for a new node. */
	readonly touched?: number;
}

/**
 * An access right to save with a reporting structure: for a user, a role or a company, or for everyone else when all
 * codes are left out.
 */
export interface HierarchyAccessInput {
	readonly type: HierarchyAccessType;
	readonly officeCode?: string | null;
	readonly roleCode?: string | null;
	readonly userCode?: string | null;
}

/**
 * A reporting structure to save, with all its nodes and access rights: Save replaces the whole structure.
 *
 * ```ts
 * let input: HierarchyInput = {
 *   code: 'MGMT',
 *   name: 'Management report',
 *   accessRights: [{ type: 'edit', userCode: 'SUPER' }, { type: 'use' }],
 * };
 * input = addHierarchyNode(input, { code: 'R', name: 'Revenue', accounts: [{ type: 'PNL', code: '8000' }] });
 * input = addHierarchyNode(input, { code: 'C', name: 'Costs' });
 * input = addHierarchyNode(input, { code: 'C1', name: 'Staff' }, 'C');
 * ```
 *
 * For an existing reporting structure, start from `hierarchyInput(hierarchy)` (or use `update()`), so the nodes keep
 * their IDs and all current values are kept.
 */
export interface HierarchyInput {
	readonly code: string;
	readonly name: string;
	readonly description?: string | null;
	/** Default: a node with the code and name of the structure, as in the structures Twinfield returns. */
	readonly rootNode?: HierarchyNodeInput;
	/** Default: none. */
	readonly accessRights?: readonly HierarchyAccessInput[];
	/** The `touched` value read with the reporting structure; 0 (the default) for a new one. */
	readonly touched?: number;
}

/**
 * Input with all values of a reporting structure, to change and save. Keeps the node IDs and `touched` values, so
 * Twinfield updates the nodes and refuses the save when someone else changed the structure in the meantime.
 */
export function hierarchyInput(hierarchy: Hierarchy): HierarchyInput {
	return {
		code: hierarchy.code,
		name: hierarchy.name,
		description: hierarchy.description,
		rootNode: nodeInput(hierarchy.rootNode),
		accessRights: hierarchy.accessRights.map(({ type, officeCode, roleCode, userCode }) => ({
			type,
			officeCode,
			roleCode,
			userCode,
		})),
		touched: hierarchy.touched,
	};
}

/**
 * Adds a node at the end of the child nodes of `parent` (by code; default the root node).
 *
 * @throws RangeError When there is no node `parent`.
 */
export function addHierarchyNode(input: HierarchyInput, node: HierarchyNodeInput, parent?: string): HierarchyInput {
	return changeHierarchyNode(input, parent ?? rootNodeOf(input).code, (parentNode) => ({
		...parentNode,
		children: [...(parentNode.children ?? []), node],
	}));
}

/**
 * Applies `change` to the node with this code, the root node included:
 *
 * ```ts
 * input = changeHierarchyNode(input, 'A1', (node) => ({ ...node, name: 'Bank' }));
 * ```
 *
 * The name of the reporting structure and of its root node are separate: change both to rename it.
 *
 * @throws RangeError When there is no node with this code.
 */
export function changeHierarchyNode(
	input: HierarchyInput,
	code: string,
	change: (node: HierarchyNodeInput) => HierarchyNodeInput,
): HierarchyInput {
	const root = rootNodeOf(input);
	const changed = (node: HierarchyNodeInput): HierarchyNodeInput | undefined => {
		if (node.code === code) {
			return change(node);
		}

		const children = node.children ?? [];

		for (const [index, child] of children.entries()) {
			const result = changed(child);

			if (result !== undefined) {
				return { ...node, children: children.map((other, at) => (at === index ? result : other)) };
			}
		}

		return undefined;
	};
	const rootNode = changed(root);

	if (rootNode === undefined) {
		throw new RangeError(`There is no node ${code} below node ${root.code}.`);
	}

	return { ...input, rootNode };
}

/**
 * Removes the node with this code, with its child nodes.
 *
 * @throws RangeError When there is no node with this code below the root node.
 */
export function removeHierarchyNode(input: HierarchyInput, code: string): HierarchyInput {
	const root = rootNodeOf(input);
	const removed = (node: HierarchyNodeInput): HierarchyNodeInput | undefined => {
		const children = node.children ?? [];

		if (children.some((child) => child.code === code)) {
			return { ...node, children: children.filter((child) => child.code !== code) };
		}

		for (const [index, child] of children.entries()) {
			const result = removed(child);

			if (result !== undefined) {
				return { ...node, children: children.map((other, at) => (at === index ? result : other)) };
			}
		}

		return undefined;
	};
	const rootNode = removed(root);

	if (rootNode === undefined) {
		throw new RangeError(`There is no node ${code} below node ${root.code}.`);
	}

	return { ...input, rootNode };
}

/**
 * @internal The `<hierarchy>` of a Save request, fields in WSDL order.
 *
 * @throws TypeError For an invalid input.
 */
export function hierarchyXml(input: HierarchyInput): XmlFragment {
	if (input.code === '') {
		throw new TypeError('The code of a reporting structure must not be empty.');
	}

	if (input.name === '') {
		throw new TypeError(`The name of reporting structure ${input.code} must not be empty.`);
	}

	return element(
		'hierarchy',
		element('Code', input.code),
		element('Name', input.name),
		description(input.description),
		nodeXml(rootNodeOf(input)),
		element('AccessRights', ...(input.accessRights ?? []).map(accessXml)),
		element('Touched', touched(input.touched)),
	);
}

/** @internal An `ArrayOfHierarchyAccount` for Save, Bind and Unbind. */
export function accountsXml(name: string, accounts: readonly HierarchyAccountInput[]): XmlFragment {
	return element(
		name,
		...accounts.map((account) => {
			if (account.type !== 'BAS' && account.type !== 'PNL') {
				throw new TypeError(`Account type must be BAS or PNL, "${String(account.type)}" given.`);
			}

			if (account.code === '') {
				throw new TypeError('The code of a general ledger account must not be empty.');
			}

			const balanceType = BALANCE_TYPES[account.balanceType ?? 'balance'];

			if (balanceType === undefined) {
				throw new TypeError(`Balance type must be balance, debit or credit, "${String(account.balanceType)}" given.`);
			}

			return element(
				'HierarchyAccount',
				element('Type', account.type),
				element('Code', account.code),
				element('BalanceType', balanceType),
			);
		}),
	);
}

function rootNodeOf(input: HierarchyInput): HierarchyNodeInput {
	return input.rootNode ?? { code: input.code, name: input.name };
}

function nodeInput(node: HierarchyNode): HierarchyNodeInput {
	return {
		id: node.id,
		code: node.code,
		name: node.name,
		description: node.description,
		accounts: node.accounts,
		children: node.children.map(nodeInput),
		touched: node.touched,
	};
}

function nodeXml(node: HierarchyNodeInput, depth = 0): XmlFragment {
	if (node.code === '') {
		throw new TypeError('The code of a reporting structure node must not be empty.');
	}

	if (node.name === '') {
		throw new TypeError(`The name of reporting structure node ${node.code} must not be empty.`);
	}

	if (node.id !== undefined && (!Number.isInteger(node.id) || node.id < 1)) {
		throw new RangeError(`The ID of node ${node.code} must be a whole number from 1, ${node.id} given.`);
	}

	return element(
		depth === 0 ? 'RootNode' : 'HierarchyNode',
		node.id === undefined ? undefined : element('Id', String(node.id)),
		element('Code', node.code),
		element('Name', node.name),
		description(node.description),
		accountsXml('Accounts', node.accounts ?? []),
		element('ChildNodes', ...(node.children ?? []).map((child) => nodeXml(child, depth + 1))),
		element('Touched', touched(node.touched)),
	);
}

function accessXml(access: HierarchyAccessInput): XmlFragment {
	const type = ACCESS_TYPES[access.type];

	if (type === undefined) {
		throw new TypeError(`Access type must be none, use, bind or edit, "${String(access.type)}" given.`);
	}

	const codes = { office: access.officeCode, role: access.roleCode, user: access.userCode };

	for (const [field, code] of Object.entries(codes)) {
		if (code === '') {
			throw new TypeError(`Leave out the ${field} code instead of passing an empty one.`);
		}
	}

	const forSomeone = Object.values(codes).some((code) => code !== undefined && code !== null);
	const optional = (name: string, code: string | null | undefined): XmlFragment | undefined =>
		code === undefined || code === null ? undefined : element(name, code);

	return element(
		'HierarchyAccess',
		element('Type', type),
		optional('OfficeCode', access.officeCode),
		optional('RoleCode', access.roleCode),
		optional('UserCode', access.userCode),
		// Undocumented and required by the WSDL. Live, true for the access rights of a user and false for the one of
		// everyone else; the SDK sends the same.
		element('AccessRightTabAccesible', forSomeone ? 'true' : 'false'),
	);
}

function description(value: string | null | undefined): XmlFragment | undefined {
	return value === undefined || value === null || value === '' ? undefined : element('Description', value);
}

function touched(value: number | undefined): string {
	if (value !== undefined && (!Number.isInteger(value) || value < 0)) {
		throw new RangeError(`Touched must be a whole number from 0, ${value} given.`);
	}

	return String(value ?? 0);
}
