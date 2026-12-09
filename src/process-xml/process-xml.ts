import { TwinfieldError, UnexpectedResponseError } from '../errors.js';
import type { XmlFragment } from '../soap/envelope.js';
import { childElements, isXmlNode, localName, parseXmlDocument, serializeXml, type XmlNode } from './xml-node.js';
import { XmlReader } from './xml-reader.js';

/**
 * Prepares a ProcessXml request as Twinfield asks for it: one root element, without XML declaration, comments or
 * whitespace between elements.
 *
 * @throws TypeError When the request is not well-formed XML, or has the deprecated `<general>` root element.
 */
export function normalizeProcessXmlRequest(request: string | XmlFragment): string {
	let root: XmlNode;

	try {
		root = parseXmlDocument(typeof request === 'string' ? request : request.xml);
	} catch (error) {
		throw new TypeError(
			`The ProcessXml request is not valid XML: ${error instanceof Error ? error.message : String(error)}.`,
			{ cause: error },
		);
	}

	if (localName(root) === 'general') {
		throw new TypeError(
			'The <general> root element is deprecated by Twinfield: send one request per type instead, ' +
				'e.g. <transactions> or <dimensions>.',
		);
	}

	return serializeXml(withoutWhitespaceBetweenElements(root));
}

/** Removes text that is only whitespace from elements that also have child elements. */
function withoutWhitespaceBetweenElements(node: XmlNode): XmlNode {
	const hasElements = node.children.some(isXmlNode);

	return {
		...node,
		children: node.children
			.filter((child) => isXmlNode(child) || !hasElements || !/^[ \t\r\n]*$/.test(child))
			.map((child) => (isXmlNode(child) ? withoutWhitespaceBetweenElements(child) : child)),
	};
}

/** The `msgtype` attribute of a ProcessXml response element. */
export type ProcessXmlMessageType = 'error' | 'warning';

const MESSAGE_TYPES: readonly ProcessXmlMessageType[] = ['error', 'warning'];

/** An error or warning on an element of a ProcessXml response (`msg` and `msgtype` attributes). */
export interface ProcessXmlMessage {
	readonly type: ProcessXmlMessageType;
	/** In the language of the user. */
	readonly text: string;
	/** Where the message is, e.g. `transactions/transaction[2]/header/period`. */
	readonly path: string;
	readonly node: XmlNode;
}

/**
 * The response of a ProcessXml request.
 *
 * Twinfield adds attributes to the elements of the response: `result` (`1` or `0`), `msg` and `msgtype` for errors
 * and warnings, and `name`, `shortname` and `type` on elements with the code of another entity, e.g.
 * `<currency name="Euro" shortname="€">EUR</currency>`.
 *
 * Read it with {@link reader} (strict, with paths in its errors), walk {@link root}, or parse {@link xml} yourself.
 */
export class ProcessXmlResult {
	/** The response as Twinfield returned it (the content of `ProcessXmlStringResult`). */
	readonly xml: string;
	readonly root: XmlNode;
	/** `result="1"` on the root element. */
	readonly successful: boolean;

	private constructor(xml: string, root: XmlNode, successful: boolean) {
		this.xml = xml;
		this.root = root;
		this.successful = successful;
	}

	/** @throws UnexpectedResponseError When the XML is not valid or has no `result` attribute of `0` or `1`. */
	static fromXml(xml: string): ProcessXmlResult {
		let root: XmlNode;

		try {
			root = parseXmlDocument(xml);
		} catch (error) {
			throw new UnexpectedResponseError('ProcessXmlStringResult does not contain valid XML.', { cause: error });
		}

		const result = root.attributes.result;

		if (result !== '0' && result !== '1') {
			throw new UnexpectedResponseError(
				`The <${localName(root)}> response has no valid result attribute: "${result ?? ''}".`,
			);
		}

		return new ProcessXmlResult(xml, root, result === '1');
	}

	/** A strict reader for the root element. */
	reader(): XmlReader {
		return new XmlReader(this.root);
	}

	/** All errors and warnings, in document order. */
	messages(): ProcessXmlMessage[] {
		const messages: ProcessXmlMessage[] = [];

		const visit = (node: XmlNode, path: string): void => {
			const text = node.attributes.msg;

			if (text !== undefined) {
				const msgtype = node.attributes.msgtype ?? '';
				const type = MESSAGE_TYPES.find((candidate) => candidate === msgtype);

				if (type === undefined) {
					throw new UnexpectedResponseError(`${path} has a message with an unknown msgtype "${msgtype}": ${text}`);
				}

				messages.push({ type, text, path, node });
			}

			const elements = childElements(node);

			for (const child of elements) {
				const name = localName(child);
				const sameName = elements.filter((element) => localName(element) === name);
				const step = sameName.length > 1 ? `${name}[${sameName.indexOf(child) + 1}]` : name;

				visit(child, `${path}/${step}`);
			}
		};

		visit(this.root, localName(this.root));

		return messages;
	}

	errors(): ProcessXmlMessage[] {
		return this.messages().filter((message) => message.type === 'error');
	}

	warnings(): ProcessXmlMessage[] {
		return this.messages().filter((message) => message.type === 'warning');
	}

	/** @throws ProcessXmlError When the root element has `result="0"`. */
	throwIfFailed(): this {
		if (!this.successful) {
			throw new ProcessXmlError(this);
		}

		return this;
	}
}

/**
 * Twinfield did not process (all of) the request: the root element has `result="0"`.
 *
 * In a bulk request other elements may have been processed; see {@link result}.
 */
export class ProcessXmlError extends TwinfieldError {
	override name = 'ProcessXmlError';

	readonly result: ProcessXmlResult;

	constructor(result: ProcessXmlResult, options?: ErrorOptions) {
		const errors = result.errors();
		const [first] = errors;
		let message: string;

		if (first === undefined) {
			message = `Twinfield did not process the <${localName(result.root)}> request and gave no message.`;
		} else {
			message = `${first.path}: ${first.text}`;

			if (errors.length > 1) {
				message += ` (and ${errors.length - 1} more errors)`;
			}
		}

		super(message, options);
		this.result = result;
	}
}
