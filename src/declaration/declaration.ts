import type { ResultReader } from '../command-query/result-reader.js';
import { TwinfieldError, UnexpectedResponseError } from '../errors.js';
import type { CompanyReference, Organisation } from '../organisation.js';
import { childElements, localName, parseXmlDocument, serializeXml, type XmlNode } from '../process-xml/xml-node.js';

/** Kind of return (`DocumentCode`). All five were seen live. */
export const DeclarationType = {
	/** VAT return (btw-aangifte), per month, quarter or year. */
	VatTurnover: 'VATTURNOVER',
	/** ICT return (opgaaf intracommunautaire prestaties, ICP). */
	Ict: 'VATICT',
	/** Yearly supplementary VAT return (suppletie). */
	YearlySupplementation: 'YEARLYSUPPLETION',
	/** VAT return of a tax group (fiscale eenheid). */
	TaxGroup: 'TAXGROUP',
	/** Yearly supplementary VAT return of a tax group. */
	TaxGroupYearlySupplementation: 'TXGRPYRSP',
} as const;

export type DeclarationType = (typeof DeclarationType)[keyof typeof DeclarationType];

/** Status of a return, from `Status/StepIndex` 1 to 8. Live, only `created` and `approved` were seen. */
export type DeclarationStatusStep =
	| 'created'
	| 'modified'
	| 'sending'
	| 'errorWhileSending'
	| 'sent'
	| 'rejected'
	| 'approved'
	| 'authorized';

const STEPS: readonly DeclarationStatusStep[] = [
	'created',
	'modified',
	'sending',
	'errorWhileSending',
	'sent',
	'rejected',
	'approved',
	'authorized',
];

export interface DeclarationStatus {
	readonly step: DeclarationStatusStep;
	/** In the language of the user, e.g. `Goedgekeurd`. Only for showing to the user. */
	readonly description: string;
	/** `null` when empty or left out, as in all returns seen live. */
	readonly extraInformation: string | null;
}

/** A VAT, ICT or tax group return, as listed by `declarations.all()` and `list()`. */
export interface DeclarationSummary {
	/** Document ID, to download the return or change its status. */
	readonly id: number;
	readonly type: DeclarationType;
	/** E.g. `Btw-aangifte 2026 Kwartaal jan t/m mrt`, in the language of the user. */
	readonly name: string;
	readonly year: number;
	/** E.g. `jan`, `Kwartaal jan t/m mrt` or `Jaaropgave`, in the language of the user. */
	readonly period: string;
	readonly status: DeclarationStatus;
	/** The user the return is assigned to. */
	readonly assignee: { readonly code: string; readonly name: string };
	/** The company of the return; for the whole organisation this is not the company of the client. */
	readonly company: CompanyReference;
	readonly companyName: string;
}

export type DeclarationMessageType = 'Error' | 'Warning' | 'Informational';

/**
 * Code of a message from a query (`LoadMessage`). `ParameterIsRequired` and `ParametersAreRequired` are in the
 * WSDL, not in the documentation.
 */
export type DeclarationLoadMessage =
	| 'NoAccess'
	/** E.g. `*` as the company code of GetNumberOfDeclarations. */
	| 'InvalidCode'
	/** E.g. a negative start index. */
	| 'InvalidParameter'
	| 'NotSupported'
	/** E.g. the payment reference of an ICT return. */
	| 'InvalidDocumentType'
	| 'ParameterIsRequired'
	| 'ParametersAreRequired';

/** Code of a message from a status command (`SetStatusMessages`). */
export type DeclarationStatusMessage =
	| 'NoAccess'
	| 'DocumentDoesNotExist'
	/** The return is not in a status from which this change is possible. Twinfield's spelling. */
	| 'StartStatusInCorrectForTransition'
	| 'UnableToPerformTransition';

const LOAD_MESSAGES: readonly DeclarationLoadMessage[] = [
	'NoAccess',
	'InvalidCode',
	'InvalidParameter',
	'NotSupported',
	'InvalidDocumentType',
	'ParameterIsRequired',
	'ParametersAreRequired',
];

const STATUS_MESSAGES: readonly DeclarationStatusMessage[] = [
	'NoAccess',
	'DocumentDoesNotExist',
	'StartStatusInCorrectForTransition',
	'UnableToPerformTransition',
];

/**
 * A message in the result of a declarations request, e.g.
 * `Error InvalidDocumentType: Het document type van dit Document word niet ondersteund door deze functie`.
 */
export interface DeclarationMessage {
	readonly type: DeclarationMessageType;
	/** Use this to act on a message. */
	readonly code: DeclarationLoadMessage | DeclarationStatusMessage;
	/** In the language of the user. Only for logging or showing to the user. */
	readonly text: string;
	/** E.g. `['modifiedSince']`; `null` for `<string xsi:nil="true"/>`. */
	readonly parameters: readonly (string | null)[];
}

/**
 * Twinfield refused a declarations request with one or more error messages. An unknown document ID is not a
 * message but a SOAP fault (`ClassicServiceFaultError`).
 *
 * ```ts
 * try {
 *   await declarations.vatReturnPaymentReference(id);
 * } catch (error) {
 *   if (error instanceof DeclarationError && error.messages[0]?.code === 'InvalidDocumentType') { … }
 * }
 * ```
 */
export class DeclarationError extends TwinfieldError {
	override name = 'DeclarationError';

	/** E.g. `GetAllSummaries`. */
	readonly operation: string;
	/** The error messages; at least one. */
	readonly messages: readonly DeclarationMessage[];

	constructor(operation: string, messages: readonly DeclarationMessage[], options?: ErrorOptions) {
		const [first] = messages;

		if (first === undefined) {
			throw new TypeError('A declaration error needs at least one message.');
		}

		const more = messages.length > 1 ? ` (and ${messages.length - 1} more errors)` : '';

		super(`${operation}: ${first.text} (${first.code})${more}`, options);
		this.operation = operation;
		this.messages = messages;
	}
}

/**
 * The messages in `<Operation>Result` of the `<Operation>Response`: `MessageOfSetStatusMessages` for the `SetTo…`
 * commands, `MessageOfLoadMessage` for the queries.
 *
 * @internal
 */
export function declarationMessagesFromXml(response: ResultReader, operation: string): DeclarationMessage[] {
	const status = operation.startsWith('SetTo');
	const itemName = status ? 'MessageOfSetStatusMessages' : 'MessageOfLoadMessage';
	const codes: readonly (DeclarationLoadMessage | DeclarationStatusMessage)[] = status
		? STATUS_MESSAGES
		: LOAD_MESSAGES;

	return response.list(`${operation}Result`, itemName).map((message) => ({
		type: message.enum('Type', ['Error', 'Warning', 'Informational']),
		code: message.enum('Code', codes),
		text: message.string('Text'),
		parameters: message.list('Parameters', 'string').map((parameter) => (parameter.isNil() ? null : parameter.text())),
	}));
}

/**
 * From a `<DeclarationSummary>`.
 *
 * @internal
 */
export function declarationSummaryFromXml(item: ResultReader, organisation: Organisation): DeclarationSummary {
	const timeFrame = item.child('DocumentTimeFrame');
	const status = item.child('Status');
	const assignee = item.child('Assignee');
	const company = item.child('Company');
	const stepIndex = status.child('StepIndex');
	const step = STEPS[Number(stepIndex.text()) - 1];

	if (step === undefined || !/^[1-8]$/.test(stepIndex.text())) {
		throw stepIndex.invalid('a status step from 1 to 8');
	}

	return {
		id: item.int('Id'),
		type: item.enum('DocumentCode', Object.values(DeclarationType)),
		name: nonEmpty(item, 'Name'),
		year: timeFrame.int('Year'),
		period: nonEmpty(timeFrame, 'Period'),
		status: {
			step,
			description: nonEmpty(status, 'Description'),
			// Empty in recent returns, left out in the oldest ones (2010, 2011).
			extraInformation:
				status.nullableChild('ExtraInformation') === null ? null : status.nullableString('ExtraInformation'),
		},
		assignee: { code: nonEmpty(assignee, 'Code'), name: nonEmpty(assignee, 'Name') },
		company: { organisation, code: nonEmpty(company, 'Code') },
		companyName: nonEmpty(company, 'Name'),
	};
}

function nonEmpty(reader: ResultReader, name: string): string {
	const value = reader.string(name);

	if (value === '') {
		throw new UnexpectedResponseError(`${reader.path}/${name} is empty.`);
	}

	return value;
}

/**
 * The XML document in `<vatReturn>` of a SOAP response, as a standalone document with an XML declaration. The
 * namespaces it uses from the SOAP envelope are declared on its root; the default namespace of the SOAP response
 * only when an element without prefix is in it.
 *
 * @internal
 */
export function standaloneDocument(xml: string, responseName: string): string {
	const path = ['Envelope', 'Body', responseName, 'vatReturn'];
	let node = parseXmlDocument(xml);
	const scope = new Map<string, string>();

	declare(scope, node);

	for (const name of path.slice(1)) {
		const next = childElements(node).find((child) => localName(child) === name);

		/* v8 ignore next 3 -- the payload was found by the SOAP client */
		if (next === undefined) {
			throw new UnexpectedResponseError(`The SOAP response has no <${name}>.`);
		}

		node = next;
		declare(scope, node);
	}

	const where = `${responseName}/vatReturn`;
	const content = node.children.filter((child) => typeof child !== 'string' || child.trim() !== '');
	const [root] = content;

	if (root === undefined) {
		throw new UnexpectedResponseError(`${where} is empty.`);
	}

	if (typeof root === 'string' || content.length > 1) {
		throw new UnexpectedResponseError(`${where} must contain one XML document, got other content.`);
	}

	const missing = new Map<string, string>();

	collectNamespaces(root, scope, new Set(), missing);

	const attributes = { ...Object.fromEntries(missing), ...root.attributes };

	return `<?xml version="1.0" encoding="UTF-8"?>\n${serializeXml({ ...root, attributes })}\n`;
}

/** Adds the `xmlns` and `xmlns:…` attributes of the element to the scope; `''` is the default namespace. */
function declare(scope: Map<string, string>, node: XmlNode): void {
	for (const [name, uri] of Object.entries(node.attributes)) {
		if (name === 'xmlns') {
			scope.set('', uri);
		} else if (name.startsWith('xmlns:')) {
			scope.set(name.slice('xmlns:'.length), uri);
		}
	}
}

/** The declarations of `outer` the subtree uses but does not declare itself, as attributes. */
function collectNamespaces(
	node: XmlNode,
	outer: ReadonlyMap<string, string>,
	declared: ReadonlySet<string>,
	missing: Map<string, string>,
): void {
	const own = new Set(declared);

	for (const name of Object.keys(node.attributes)) {
		if (name === 'xmlns') {
			own.add('');
		} else if (name.startsWith('xmlns:')) {
			own.add(name.slice('xmlns:'.length));
		}
	}

	const prefixes = [node.name, ...Object.keys(node.attributes).filter((name) => !name.startsWith('xmlns'))].map(
		(name, index) => {
			const colon = name.indexOf(':');

			// An attribute without prefix has no namespace; an element without prefix has the default one.
			return colon === -1 ? (index === 0 ? '' : undefined) : name.slice(0, colon);
		},
	);

	for (const prefix of prefixes) {
		const uri = prefix === undefined || prefix === 'xml' || own.has(prefix) ? undefined : outer.get(prefix);

		if (prefix !== undefined && uri !== undefined) {
			missing.set(prefix === '' ? 'xmlns' : `xmlns:${prefix}`, uri);
		}
	}

	for (const child of childElements(node)) {
		collectNamespaces(child, outer, own, missing);
	}
}
