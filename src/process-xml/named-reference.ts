import type { NamedReference } from '../office/office.js';
import type { XmlReader } from './xml-reader.js';

/**
 * From an element with a code and optional `name` and `shortname` attributes:
 * `<basecurrency name="Euro" shortname="Euro">EUR</basecurrency>`. An empty or missing name becomes `null`.
 *
 * @throws UnexpectedResponseError When the element has no code.
 * @internal
 */
export function namedReference(element: XmlReader): NamedReference {
	const code = element.text();

	if (code === '') {
		throw element.invalid('a code');
	}

	return { code, name: optionalAttribute(element, 'name'), shortName: optionalAttribute(element, 'shortname') };
}

/**
 * `null` for an empty element: the setting is not set, which is valid in Twinfield.
 *
 * @internal
 */
export function nullableNamedReference(element: XmlReader): NamedReference | null {
	return element.text() === '' ? null : namedReference(element);
}

function optionalAttribute(element: XmlReader, name: string): string | null {
	const value = element.hasAttribute(name) ? element.attribute(name) : '';

	return value === '' ? null : value;
}
