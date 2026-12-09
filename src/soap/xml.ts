import { XMLParser, XMLValidator } from 'fast-xml-parser';

/**
 * A parsed XML element: child elements by local name (namespace prefixes removed, attributes dropped).
 * A leaf element is its text; an empty element is `''`. Repeated elements become arrays.
 */
export type XmlValue = string | XmlElement | XmlValue[];
export interface XmlElement {
	[localName: string]: XmlValue;
}

/** Element names Twinfield repeats in lists. These always parse as arrays, also when there is one item. */
const ARRAY_ELEMENTS = new Set(['string', 'ArrayOfString', 'MessageOfErrorCodes']);

const parser = new XMLParser({
	ignoreAttributes: true,
	removeNSPrefix: true,
	ignoreDeclaration: true,
	ignorePiTags: true,
	parseTagValue: false,
	trimValues: true,
	processEntities: true,
	// Also decodes numeric character references such as `&#233;`.
	htmlEntities: true,
	isArray: (name) => ARRAY_ELEMENTS.has(name),
});

/** Parses an XML document, or returns `undefined` when the text is not well-formed XML. */
export function parseXml(xml: string): XmlElement | undefined {
	if (xml.trim() === '' || XMLValidator.validate(xml) !== true) {
		return undefined;
	}

	const document: unknown = parser.parse(xml);

	return isElement(document) ? document : undefined;
}

export function isElement(value: unknown): value is XmlElement {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The first child element with this local name. */
export function child(parent: XmlValue | undefined, name: string): XmlValue | undefined {
	if (!isElement(parent)) {
		return undefined;
	}

	const value = parent[name];

	return Array.isArray(value) ? value[0] : value;
}

/** All child elements with this local name, as a list. */
export function children(parent: XmlValue | undefined, name: string): XmlValue[] {
	if (!isElement(parent)) {
		return [];
	}

	const value = parent[name];

	if (value === undefined) {
		return [];
	}

	return Array.isArray(value) ? value : [value];
}

/** The trimmed text content of a leaf element; `''` for an empty or missing element. */
export function text(value: XmlValue | undefined): string {
	if (typeof value === 'string') {
		return value.trim();
	}

	if (isElement(value) && typeof value['#text'] === 'string') {
		return value['#text'].trim();
	}

	return '';
}

/** Escapes text for use in element content and attribute values. */
export function escapeXml(value: string): string {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&apos;');
}
