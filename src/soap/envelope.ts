import { escapeXml } from './xml.js';

export const SOAP_NAMESPACE = 'http://schemas.xmlsoap.org/soap/envelope/';
export const TWINFIELD_NAMESPACE = 'http://www.twinfield.com/';

/** A piece of XML that is already serialized and escaped. Build it with {@link element}. */
export interface XmlFragment {
	readonly xml: string;
}

/** Element content: text (escaped for you), numbers, nested fragments, or nothing. */
export type XmlContent = string | number | XmlFragment | null | undefined | readonly XmlContent[];

/**
 * Builds an element. Text is escaped. A `null` or `undefined` child is left out, so optional
 * elements can be written inline: `element('Search', element('options', options && …))`.
 */
export function element(name: string, ...content: XmlContent[]): XmlFragment {
	const inner = serialize(content, name);

	return { xml: inner === '' ? `<${name}/>` : `<${name}>${inner}</${name}>` };
}

/**
 * Builds an element with attributes, e.g. `elementWithAttributes('statements', { importduplicate: '0' }, …)`. An
 * attribute that is `undefined` or `null` is left out; values are escaped.
 */
export function elementWithAttributes(
	name: string,
	attributes: Readonly<Record<string, string | null | undefined>>,
	...content: XmlContent[]
): XmlFragment {
	const attributesXml = Object.entries(attributes)
		.filter((entry): entry is [string, string] => entry[1] !== undefined && entry[1] !== null)
		.map(([attribute, value]) => ` ${attribute}="${escapeXml(value, `Attribute ${attribute} of <${name}>`)}"`)
		.join('');
	const inner = serialize(content, name);

	return { xml: inner === '' ? `<${name}${attributesXml}/>` : `<${name}${attributesXml}>${inner}</${name}>` };
}

/** Like {@link element}, but returns `undefined` for an `undefined` or `null` value, so the element is left out. */
export function optionalElement(name: string, value: XmlContent): XmlFragment | undefined {
	return value === undefined || value === null ? undefined : element(name, value);
}

function serialize(content: XmlContent, name: string): string {
	if (content === null || content === undefined) {
		return '';
	}

	if (typeof content === 'string') {
		return escapeXml(content, `<${name}>`);
	}

	if (typeof content === 'number') {
		return String(content);
	}

	if (isFragmentList(content)) {
		return content.map((item) => serialize(item, name)).join('');
	}

	return content.xml;
}

function isFragmentList(content: XmlContent): content is readonly XmlContent[] {
	return Array.isArray(content);
}

/** The Twinfield SOAP header. `CompanyCode` is left out when not set, e.g. to list all offices. */
export interface SoapHeader {
	accessToken: string;
	companyCode?: string | undefined;
}

/**
 * Builds a SOAP 1.1 envelope. Twinfield elements are unprefixed in the default namespace
 * `http://www.twinfield.com/`: Twinfield answers HTTP 400 to prefixed ones such as `<tns:Search>`.
 */
export function buildEnvelope(body: XmlFragment, header?: SoapHeader): string {
	const headerXml = header
		? element(
				'soap:Header',
				element(
					'Header',
					element('AccessToken', header.accessToken),
					optionalElement('CompanyCode', header.companyCode),
				),
			).xml
		: '';

	return (
		'<?xml version="1.0" encoding="UTF-8"?>' +
		`<soap:Envelope xmlns:soap="${SOAP_NAMESPACE}" xmlns="${TWINFIELD_NAMESPACE}">` +
		headerXml +
		element('soap:Body', body).xml +
		'</soap:Envelope>'
	);
}

/** `<ArrayOfString><string>a</string>…</ArrayOfString>` */
export function arrayOfString(values: readonly string[]): XmlFragment {
	return element(
		'ArrayOfString',
		values.map((value) => element('string', value)),
	);
}
