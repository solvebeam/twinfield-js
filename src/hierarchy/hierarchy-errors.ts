import { TwinfieldError } from '../errors.js';

/** Message codes of Load, Hide and Delete (`HierarchyLoadMessage` in the WSDL). */
export type HierarchyLoadMessage = 'InvalidCode' | 'UserRoleNotAllowedToPerformThisAction';

/** Message codes of Save for the structure as a whole (`HierarchySaveMessage` in the WSDL). */
export type HierarchySaveMessage =
	| 'Touched'
	| 'InvalidCode'
	| 'InvalidName'
	| 'InvalidDescription'
	| 'InvalidNodes'
	| 'InvalidAccessRights'
	| 'AccessDenied'
	| 'DefaultInOffice';

/** Message codes of a node in a saved structure (`HierarchyNodeMessage` in the WSDL). */
export type HierarchyNodeMessage =
	| 'Touched'
	| 'InvalidCode'
	| 'InvalidName'
	| 'InvalidDescription'
	| 'NodeConflict'
	| 'NodeNotUnique'
	| 'BindingConflict'
	| 'BindingNotUnique'
	| 'ReadOnly'
	| 'MaximumDepthExceeded'
	| 'BindingInvalid';

/** Message codes of an access right in a saved structure (`HierarchyAccessMessage` in the WSDL). */
export type HierarchyAccessMessage =
	| 'InvalidOffice'
	| 'InvalidRole'
	| 'InvalidUser'
	| 'Redundant'
	| 'InvalidRoleUser'
	| 'InvalidRoleAccess'
	| 'InvalidUserAccess'
	| 'DefaultInOffice'
	| 'InvalidRoleEditAccess'
	| 'InvalidUserEditAccess';

/** Message codes of Bind (`HierarchyBindMessage` in the WSDL). */
export type HierarchyBindMessage =
	| 'BindingConflict'
	| 'BindingNotUnique'
	| 'InvalidNode'
	| 'ReadOnly'
	| 'BindingInvalid';

/** Message codes of Unbind (`HierarchyUnbindMessage` in the WSDL). */
export type HierarchyUnbindMessage = 'InvalidNode';

/** @internal The codes per kind of message, as in the WSDL. */
export const MESSAGE_CODES = {
	MessageOfHierarchyLoadMessage: ['InvalidCode', 'UserRoleNotAllowedToPerformThisAction'],
	MessageOfHierarchySaveMessage: [
		'Touched',
		'InvalidCode',
		'InvalidName',
		'InvalidDescription',
		'InvalidNodes',
		'InvalidAccessRights',
		'AccessDenied',
		'DefaultInOffice',
	],
	MessageOfHierarchyNodeMessage: [
		'Touched',
		'InvalidCode',
		'InvalidName',
		'InvalidDescription',
		'NodeConflict',
		'NodeNotUnique',
		'BindingConflict',
		'BindingNotUnique',
		'ReadOnly',
		'MaximumDepthExceeded',
		'BindingInvalid',
	],
	MessageOfHierarchyAccessMessage: [
		'InvalidOffice',
		'InvalidRole',
		'InvalidUser',
		'Redundant',
		'InvalidRoleUser',
		'InvalidRoleAccess',
		'InvalidUserAccess',
		'DefaultInOffice',
		'InvalidRoleEditAccess',
		'InvalidUserEditAccess',
	],
	MessageOfHierarchyBindMessage: ['BindingConflict', 'BindingNotUnique', 'InvalidNode', 'ReadOnly', 'BindingInvalid'],
	MessageOfHierarchyUnbindMessage: ['InvalidNode'],
} as const satisfies Record<string, readonly HierarchyMessageCode[]>;

export type HierarchyMessageCode =
	| HierarchyLoadMessage
	| HierarchySaveMessage
	| HierarchyNodeMessage
	| HierarchyAccessMessage
	| HierarchyBindMessage
	| HierarchyUnbindMessage;

/**
 * A message in the result of a hierarchies request, e.g.
 * `Error InvalidCode: De rapportagestructuur DOESNOTEXIST bestaat niet.`
 */
export interface HierarchyMessage {
	readonly type: 'Error' | 'Warning' | 'Informational';
	/** Use this to act on a message; each operation has its own codes. */
	readonly code: HierarchyMessageCode;
	/** In the language of the user. Only for logging or showing to the user. */
	readonly text: string;
	/** E.g. `['1100', null]`; `null` for `<string xsi:nil="true"/>`. */
	readonly parameters: readonly (string | null)[];
	/** Code of the node the message is about (a node message of Save), else `null`. */
	readonly node: string | null;
}

/**
 * Twinfield refused a hierarchies request with one or more error messages. An unknown reporting structure code is
 * `HierarchyNotFoundError`.
 *
 * ```ts
 * try {
 *   await hierarchies.save(input);
 * } catch (error) {
 *   if (error instanceof HierarchyError && error.messages[0]?.code === 'Touched') { … }
 * }
 * ```
 */
export class HierarchyError extends TwinfieldError {
	override name = 'HierarchyError';

	/** E.g. `Save`. */
	readonly operation: string;
	/** The error messages; at least one. */
	readonly messages: readonly HierarchyMessage[];

	constructor(operation: string, messages: readonly HierarchyMessage[], options?: ErrorOptions) {
		const [first] = messages;

		if (first === undefined) {
			throw new TypeError('A hierarchy error needs at least one message.');
		}

		const node = first.node === null ? '' : `node ${first.node}: `;
		const more = messages.length > 1 ? ` (and ${messages.length - 1} more errors)` : '';

		super(`${operation}: ${node}${first.text} (${first.code})${more}`, options);
		this.operation = operation;
		this.messages = messages;
	}
}

/** There is no reporting structure with this code in the organisation (message code `InvalidCode`). */
export class HierarchyNotFoundError extends TwinfieldError {
	override name = 'HierarchyNotFoundError';

	readonly hierarchyCode: string;
	/** The message of Twinfield, in the language of the user. */
	readonly reason: string;

	constructor(hierarchyCode: string, reason: string, options?: ErrorOptions) {
		super(`Reporting structure ${hierarchyCode} not found: ${reason}`, options);
		this.hierarchyCode = hierarchyCode;
		this.reason = reason;
	}
}
