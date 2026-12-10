import { isValidDateTime } from '../dates.js';
import { UnexpectedResponseError } from '../errors.js';
import { childElements, localName, textContent, type XmlNode } from './xml-node.js';

/**
 * A strict reader for an element of a ProcessXml response.
 *
 * ```ts
 * const dimension = result.reader();
 * const name = dimension.string('name');
 * const from = dimension.child('projects').nullableDate('validfrom');
 * ```
 *
 * Every reader throws an `UnexpectedResponseError` when an element or attribute is missing or has an invalid
 * value, with the path in the message, e.g. `dimension/projects/quantities/quantity[2]/label is missing.`
 *
 * Methods named `nullable…` return `null` for an empty element; a missing element still throws. Only use them
 * where an empty value is valid Twinfield behaviour.
 */
export class XmlReader {
	readonly node: XmlNode;
	/** E.g. `office/general/address`. */
	readonly path: string;

	constructor(node: XmlNode, path: string = localName(node)) {
		this.node = node;
		this.path = path;
	}

	child(name: string): XmlReader {
		const child = this.nullableChild(name);

		if (child === null) {
			throw new UnexpectedResponseError(`${this.path}/${name} is missing.`);
		}

		return child;
	}

	/** Only use this for elements Twinfield leaves out in valid responses. */
	nullableChild(name: string): XmlReader | null {
		const child = childElements(this.node).find((element) => localName(element) === name);

		return child === undefined ? null : new XmlReader(child, `${this.path}/${name}`);
	}

	/** The text of this element, as it is. */
	text(): string {
		return textContent(this.node);
	}

	/** The text of a child element that must not be empty. */
	string(name: string): string {
		const child = this.child(name);

		if (child.text() === '') {
			throw new UnexpectedResponseError(`${child.path} is empty.`);
		}

		return child.text();
	}

	nullableString(name: string): string | null {
		const text = this.child(name).text();

		return text === '' ? null : text;
	}

	/** `true` or `false`. */
	bool(name: string): boolean {
		return this.child(name).#asBool();
	}

	nullableBool(name: string): boolean | null {
		const child = this.child(name);

		return child.text() === '' ? null : child.#asBool();
	}

	int(name: string): number {
		return this.child(name).#asInt();
	}

	nullableInt(name: string): number | null {
		const child = this.child(name);

		return child.text() === '' ? null : child.#asInt();
	}

	/** An amount, e.g. `12.5` → `'12.50'`: a string with two decimals, so no precision is lost. */
	amount(name: string): string {
		const child = this.child(name);
		const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(child.text());

		if (match === null) {
			throw child.invalid('an amount with at most 2 decimals');
		}

		const [, sign = '', whole = '', decimals = ''] = match;

		return `${sign}${whole.replace(/^0+(?=\d)/, '')}.${decimals.padEnd(2, '0')}`;
	}

	/** A date `yyyymmdd`, as `yyyy-mm-dd`, or `null` for an empty element. */
	nullableDate(name: string): string | null {
		const child = this.child(name);

		if (child.text() === '') {
			return null;
		}

		const date = toIsoDateTime(child.text(), 8);

		if (date === null) {
			throw child.invalid('a date yyyymmdd');
		}

		return date;
	}

	/**
	 * A date and time `yyyymmddhhmmss`, as `yyyy-mm-ddThh:mm:ss`. Twinfield gives no time zone, so neither does
	 * the result: it is the local time of Twinfield.
	 */
	dateTime(name: string): string {
		const child = this.child(name);
		const dateTime = toIsoDateTime(child.text(), 14);

		if (dateTime === null) {
			throw child.invalid('a date and time yyyymmddhhmmss');
		}

		return dateTime;
	}

	nullableDateTime(name: string): string | null {
		return this.child(name).text() === '' ? null : this.dateTime(name);
	}

	/** One of the given values, from the text of a child element. */
	enum<T extends string>(name: string, values: readonly T[]): T {
		const child = this.child(name);
		const value = values.find((candidate) => candidate === child.text());

		if (value === undefined) {
			throw child.invalid(`one of ${values.join(', ')}`);
		}

		return value;
	}

	nullableEnum<T extends string>(name: string, values: readonly T[]): T | null {
		return this.child(name).text() === '' ? null : this.enum(name, values);
	}

	hasAttribute(name: string): boolean {
		return Object.hasOwn(this.node.attributes, name);
	}

	attribute(name: string): string {
		const value = this.node.attributes[name];

		if (value === undefined) {
			throw new UnexpectedResponseError(`${this.path}/@${name} is missing.`);
		}

		return value;
	}

	/** A date and time `yyyymmddhhmmss` from an attribute, as `yyyy-mm-ddThh:mm:ss`, or `null` when it is empty. */
	nullableDateTimeAttribute(name: string): string | null {
		const value = this.attribute(name);

		if (value === '') {
			return null;
		}

		const dateTime = toIsoDateTime(value, 14);

		if (dateTime === null) {
			throw this.#invalidAttribute(name, 'a date and time yyyymmddhhmmss');
		}

		return dateTime;
	}

	intAttribute(name: string): number {
		const value = this.attribute(name);

		if (!/^-?\d+$/.test(value)) {
			throw this.#invalidAttribute(name, 'an integer');
		}

		return Number(value);
	}

	boolAttribute(name: string): boolean {
		switch (this.attribute(name)) {
			case 'true':
				return true;
			case 'false':
				return false;
			default:
				throw this.#invalidAttribute(name, 'a boolean (true or false)');
		}
	}

	/** One of the given values, from an attribute of this element. */
	enumAttribute<T extends string>(name: string, values: readonly T[]): T {
		const value = this.attribute(name);
		const match = values.find((candidate) => candidate === value);

		if (match === undefined) {
			throw this.#invalidAttribute(name, `one of ${values.join(', ')}`);
		}

		return match;
	}

	/**
	 * The child elements of a list element, e.g. `child('quantities').list('quantity')`. Throws on any other child
	 * element.
	 */
	list(itemName: string): XmlReader[] {
		const items = childElements(this.node);

		for (const item of items) {
			if (localName(item) !== itemName) {
				throw new UnexpectedResponseError(`${this.path} contains <${localName(item)}>, expected <${itemName}>.`);
			}
		}

		return items.map(
			(item, index) =>
				new XmlReader(item, items.length > 1 ? `${this.path}/${itemName}[${index + 1}]` : `${this.path}/${itemName}`),
		);
	}

	/** An error for this element: `path is "text", expected …`. */
	invalid(expected: string): UnexpectedResponseError {
		return new UnexpectedResponseError(`${this.path} is "${this.text()}", expected ${expected}.`);
	}

	#asBool(): boolean {
		switch (this.text()) {
			case 'true':
				return true;
			case 'false':
				return false;
			default:
				throw this.invalid('a boolean (true or false)');
		}
	}

	#asInt(): number {
		if (!/^-?\d+$/.test(this.text())) {
			throw this.invalid('an integer');
		}

		return Number(this.text());
	}

	#invalidAttribute(name: string, expected: string): UnexpectedResponseError {
		return new UnexpectedResponseError(`${this.path}/@${name} is "${this.attribute(name)}", expected ${expected}.`);
	}
}

/** `yyyymmdd` or `yyyymmddhhmmss` as ISO 8601 without time zone, or `null` when it is no valid date (and time). */
function toIsoDateTime(value: string, length: 8 | 14): string | null {
	if (value.length !== length || !/^\d+$/.test(value)) {
		return null;
	}

	const part = (start: number, size: number): string => value.slice(start, start + size);
	const fields = [part(0, 4), part(4, 2), part(6, 2), part(8, 2), part(10, 2), part(12, 2)];
	const [year = '', month = '', day = '', hour = '00', minute = '00', second = '00'] = fields.map((field) =>
		field === '' ? '00' : field,
	);

	if (!isValidDateTime(Number(year), Number(month), Number(day), Number(hour), Number(minute), Number(second))) {
		return null;
	}

	const date = `${year}-${month}-${day}`;

	return length === 8 ? date : `${date}T${hour}:${minute}:${second}`;
}
