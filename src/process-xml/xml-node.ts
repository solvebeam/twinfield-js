import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { escapeXml, isXmlCharacter } from '../soap/xml.js';

/**
 * An element of an XML document, with its attributes and its children in document order. Text (also CDATA) is a
 * string; comments and processing instructions are left out.
 *
 * Unlike the SOAP responses, ProcessXml responses need attributes (`result`, `msg`, `name`, …) and the order of
 * elements (for the paths of messages), so they are parsed into this tree.
 */
export interface XmlNode {
	/** The name as written, with a namespace prefix if it has one. */
	readonly name: string;
	readonly attributes: Readonly<Record<string, string>>;
	readonly children: readonly XmlChild[];
}

export type XmlChild = XmlNode | string;

export function isXmlNode(child: XmlChild | undefined): child is XmlNode {
	return typeof child === 'object';
}

/** The name without namespace prefix. */
export function localName(node: XmlNode): string {
	const colon = node.name.indexOf(':');

	return colon === -1 ? node.name : node.name.slice(colon + 1);
}

/** All text of the element and its descendants, like DOM's `textContent`. */
export function textContent(node: XmlNode): string {
	return node.children.map((child) => (isXmlNode(child) ? textContent(child) : child)).join('');
}

/** The child elements, without text. */
export function childElements(node: XmlNode): XmlNode[] {
	return node.children.filter(isXmlNode);
}

/** Whether `node` is `ancestor` or one of its descendants. */
export function containsNode(ancestor: XmlNode, node: XmlNode): boolean {
	return ancestor === node || childElements(ancestor).some((child) => containsNode(child, node));
}

/** Serializes the element, without XML declaration. Text and attribute values are escaped. */
export function serializeXml(node: XmlNode): string {
	const attributes = Object.entries(node.attributes)
		.map(([name, value]) => ` ${name}="${escapeXml(value)}"`)
		.join('');

	if (node.children.length === 0) {
		return `<${node.name}${attributes}/>`;
	}

	const content = node.children.map((child) => (isXmlNode(child) ? serializeXml(child) : escapeXml(child))).join('');

	return `<${node.name}${attributes}>${content}</${node.name}>`;
}

const orderedParser = new XMLParser({
	preserveOrder: true,
	ignoreAttributes: false,
	attributeNamePrefix: '',
	parseTagValue: false,
	parseAttributeValue: false,
	trimValues: false,
	processEntities: true,
	// Also decodes numeric character references such as `&#233;`; `parseXmlDocument()` refuses the HTML entities
	// this would decode too, such as `&nbsp;`.
	htmlEntities: true,
	commentPropName: '#comment',
	cdataPropName: '#cdata',
	ignoreDeclaration: true,
	ignorePiTags: true,
});

/**
 * Parses an XML document into its root element. Throws a `SyntaxError` with the reason when the text is not
 * well-formed XML with one root element.
 */
export function parseXmlDocument(xml: string): XmlNode {
	if (xml.trim() === '') {
		throw new SyntaxError('the document is empty');
	}

	const validation = XMLValidator.validate(xml);

	if (validation !== true) {
		throw new SyntaxError(`${validation.err.msg} (line ${validation.err.line}, column ${validation.err.col})`);
	}

	// XML only knows five named entities; like libxml in twinfield-php, refuse others instead of decoding `&nbsp;`.
	const withoutCdata = xml.replaceAll(/<!\[CDATA\[[\s\S]*?\]\]>/g, '');
	const entity = /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[\da-fA-F]+);)[^;\s<]*;?/.exec(withoutCdata);

	if (entity !== null) {
		throw new SyntaxError(`entity ${entity[0]} is not defined in XML`);
	}

	for (const [reference, decimal, hex] of withoutCdata.matchAll(/&#(?:(\d+)|x([\da-fA-F]+));/g)) {
		const codePoint = decimal === undefined ? Number.parseInt(hex ?? '', 16) : Number(decimal);

		if (codePoint > 0x10ffff || !isXmlCharacter(String.fromCodePoint(codePoint))) {
			throw new SyntaxError(`character reference ${reference} is not a character XML allows`);
		}
	}

	const parsed: unknown = orderedParser.parse(xml);
	const children = toChildren(parsed);
	const roots = children.filter(isXmlNode);

	if (roots.length !== 1) {
		throw new SyntaxError(`expected one root element, found ${roots.length}`);
	}

	if (children.some((child) => typeof child === 'string' && child.trim() !== '')) {
		throw new SyntaxError('text outside the root element');
	}

	const [root] = roots;

	if (root === undefined) {
		throw new SyntaxError('expected one root element, found 0');
	}

	return root;
}

/** Converts the `preserveOrder` output of fast-xml-parser: a list of `{ name: children, ':@': attributes }`. */
function toChildren(entries: unknown): XmlChild[] {
	if (!Array.isArray(entries)) {
		throw new SyntaxError('unexpected parser output');
	}

	const children: XmlChild[] = [];

	for (const entry of entries as unknown[]) {
		if (typeof entry !== 'object' || entry === null) {
			throw new SyntaxError('unexpected parser output');
		}

		const record = entry as Record<string, unknown>;
		const name = Object.keys(record).find((key) => key !== ':@');

		if (name === undefined || name === '#comment') {
			continue;
		}

		if (name === '#text') {
			children.push(String(record[name]));
			continue;
		}

		if (name === '#cdata') {
			children.push(...toChildren(record[name]).filter((child) => typeof child === 'string'));
			continue;
		}

		children.push({ name, attributes: toAttributes(record[':@']), children: toChildren(record[name]) });
	}

	return children;
}

function toAttributes(value: unknown): Record<string, string> {
	if (typeof value !== 'object' || value === null) {
		return {};
	}

	return Object.fromEntries(Object.entries(value).map(([name, attribute]) => [name, String(attribute)]));
}
