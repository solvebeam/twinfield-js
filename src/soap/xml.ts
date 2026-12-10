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

/** Characters that XML 1.0 does not allow, also escaped: control characters other than tab and newlines, lone surrogates. */
const NOT_IN_XML = /[^\t\n\r\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u;

/** Whether XML 1.0 allows this one character. @internal */
export function isXmlCharacter(character: string): boolean {
	return !NOT_IN_XML.test(character);
}

/**
 * Escapes text for use in element content and attribute values.
 *
 * @param where Where the text goes, for the error, e.g. `<name>`.
 * @throws TypeError When the text has a character that XML does not allow, e.g. U+0001 from a copied text: Twinfield
 *   would refuse the whole request.
 */
export function escapeXml(value: string, where = 'Text'): string {
	const invalid = NOT_IN_XML.exec(value);

	if (invalid !== null) {
		const codePoint = invalid[0].codePointAt(0) ?? 0;

		throw new TypeError(
			`${where} has a character that XML does not allow: U+${codePoint.toString(16).toUpperCase().padStart(4, '0')} ` +
				`at position ${invalid.index} of ${JSON.stringify(value)}.`,
		);
	}

	return value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&apos;');
}
