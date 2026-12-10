import { isValidDateTime } from '../dates.js';
import { UnexpectedResponseError } from '../errors.js';
import { childElements, localName, parseXmlDocument, textContent, type XmlNode } from '../process-xml/xml-node.js';
import type { SoapPayload } from '../soap/soap-client.js';
import { toAmount } from '../values.js';
import { XSI_NAMESPACE } from './command-query.js';

/** Namespace URIs by prefix, from the `xmlns:…` attributes in scope. */
type NamespaceScope = ReadonlyMap<string, string>;

function scopeOf(node: XmlNode, parent: NamespaceScope): NamespaceScope {
	const declarations = Object.entries(node.attributes).filter(([name]) => name.startsWith('xmlns:'));

	if (declarations.length === 0) {
		return parent;
	}

	const scope = new Map(parent);

	for (const [name, uri] of declarations) {
		scope.set(name.slice('xmlns:'.length), uri);
	}

	return scope;
}

/**
 * A strict reader for the result of a Command & Query web service.
 *
 * ```ts
 * const result = await twinfield.company('1000').query('PeriodService', { type: 'GetYears' }, 'GetYearsResult');
 * const years = result.ints('Years');
 * ```
 *
 * Every reader throws an `UnexpectedResponseError` when the element is missing, nil (`i:nil="true"`) or has an
 * invalid value, with the path in the message. Methods named `nullable…` return `null` for nil (and for empty
 * text, where noted); a missing element still throws.
 */
export class ResultReader {
	readonly node: XmlNode;
	/** E.g. `GetBankStatementsResult/BankStatements/BankStatement[1]`. */
	readonly path: string;
	readonly #scope: NamespaceScope;

	private constructor(node: XmlNode, path: string, scope: NamespaceScope) {
		this.node = node;
		this.path = path;
		this.#scope = scopeOf(node, scope);
	}

	/**
	 * The `<Result>` of a query response, checked against the expected `i:type`, e.g. `GetPeriodsResult`. The
	 * QueryResponse is a WCF message contract, so `<Result>` is directly in the SOAP body.
	 *
	 * @throws UnexpectedResponseError When there is no such result.
	 */
	static fromQueryResponse(xml: string, resultType: string): ResultReader {
		let envelope: XmlNode;

		try {
			envelope = parseXmlDocument(xml);
		} catch (error) {
			throw new UnexpectedResponseError('The query response is not valid XML.', { cause: error });
		}

		const root = new ResultReader(envelope, localName(envelope), new Map());
		const body = root.nullableChild('Body');
		const [payload] = body === null ? [] : childElements(body.node);

		if (body === null || payload === undefined || localName(payload) !== 'Result') {
			throw new UnexpectedResponseError(
				`Expected a query <Result>, received ${payload === undefined ? 'an empty SOAP body' : `<${localName(payload)}>`}.`,
			);
		}

		const result = new ResultReader(payload, resultType, body.#scope);

		if (result.#isNil()) {
			throw new UnexpectedResponseError('Query result is nil.');
		}

		const type = result.#xsiAttribute('type') ?? '';

		if (type.slice(type.lastIndexOf(':') + 1) !== resultType) {
			throw new UnexpectedResponseError(`Expected query result of type "${resultType}", received "${type}".`);
		}

		return result;
	}

	/**
	 * The payload of a SOAP response of a classic web service, e.g. `<GetRunsResponse>` from `twinfield.call()`, read
	 * in document order and with `xsi:nil`.
	 *
	 * @throws UnexpectedResponseError When the response has no such payload.
	 */
	static fromSoapPayload(payload: SoapPayload): ResultReader {
		let envelope: XmlNode;

		try {
			envelope = parseXmlDocument(payload.xml);
		} catch (error) {
			throw new UnexpectedResponseError('The SOAP response is not valid XML.', { cause: error });
		}

		const root = new ResultReader(envelope, localName(envelope), new Map());
		const body = root.nullableChild('Body');
		const element =
			body === null ? undefined : childElements(body.node).find((child) => localName(child) === payload.name);

		if (body === null || element === undefined) {
			throw new UnexpectedResponseError(`The SOAP response has no <${payload.name}>.`);
		}

		return new ResultReader(element, payload.name, body.#scope);
	}

	/** Whether this element is nil (`xsi:nil="true"`). */
	isNil(): boolean {
		return this.#isNil();
	}

	/** A child element that must be there and not nil. */
	child(name: string): ResultReader {
		const child = this.#element(name);

		if (child.#isNil()) {
			throw new UnexpectedResponseError(`${child.path} is nil.`);
		}

		return child;
	}

	/** A child element that may be left out or nil (`null`), e.g. one with `minOccurs="0"`. */
	nullableChild(name: string): ResultReader | null {
		const element = childElements(this.node).find((child) => localName(child) === name);

		if (element === undefined) {
			return null;
		}

		const child = new ResultReader(element, `${this.path}/${name}`, this.#scope);

		return child.#isNil() ? null : child;
	}

	/** The trimmed text of this element. */
	text(): string {
		return textContent(this.node).trim();
	}

	string(name: string): string {
		return this.child(name).text();
	}

	/** Text that may be empty (`<b:Iban/>`) or nil; both give `null`. */
	nullableString(name: string): string | null {
		const child = this.#element(name);

		return child.#isNil() || child.text() === '' ? null : child.text();
	}

	/** One of the given values. */
	enum<T extends string>(name: string, values: readonly T[]): T {
		const child = this.child(name);
		const value = values.find((candidate) => candidate === child.text());

		if (value === undefined) {
			throw child.invalid(`one of ${values.join(', ')}`);
		}

		return value;
	}

	nullableEnum<T extends string>(name: string, values: readonly T[]): T | null {
		return this.#element(name).#isNil() ? null : this.enum(name, values);
	}

	int(name: string): number {
		return this.child(name).#asInt();
	}

	bool(name: string): boolean {
		const child = this.child(name);

		switch (child.text()) {
			case 'true':
				return true;
			case 'false':
				return false;
			default:
				throw child.invalid('a boolean');
		}
	}

	/** An `xs:decimal` as an exact string, as Twinfield returns it, e.g. `474.3600`, `-70.0100` or `0`. */
	decimal(name: string): string {
		const child = this.child(name);

		if (!/^-?\d+(\.\d+)?$/.test(child.text())) {
			throw child.invalid('a decimal');
		}

		return child.text();
	}

	/** An `xs:decimal` that holds a whole number, e.g. a transaction number `202600045` or `202600045.0`. */
	wholeNumber(name: string): number {
		const child = this.child(name);
		const match = /^(-?\d+)(\.0+)?$/.exec(child.text());
		const number = Number(match?.[1]);

		if (match === null || !Number.isSafeInteger(number)) {
			throw child.invalid('a whole number');
		}

		return number;
	}

	nullableWholeNumber(name: string): number | null {
		return this.#element(name).#isNil() ? null : this.wholeNumber(name);
	}

	/**
	 * An `xs:decimal` money amount, as a string with two decimals: `4843.9600` → `'4843.96'`. Only zeros are allowed
	 * after the second decimal, so nothing is rounded.
	 */
	amount(name: string): string {
		const child = this.child(name);
		const [whole = '', fraction = ''] = this.decimal(name).split('.');

		if (fraction.slice(2).replaceAll('0', '') !== '') {
			throw child.invalid('an amount with at most 2 decimals');
		}

		// Twinfield sometimes sends leading zeros, e.g. `-025.1800`.
		return toAmount(`${whole}.${fraction.slice(0, 2).padEnd(2, '0')}`);
	}

	nullableAmount(name: string): string | null {
		return this.#element(name).#isNil() ? null : this.amount(name);
	}

	/**
	 * An `xs:dateTime` such as `2021-02-28T00:00:00`, as Twinfield sends it. Without time zone it is the local time
	 * of Twinfield.
	 */
	dateTime(name: string): string {
		const child = this.child(name);
		const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d+)?(Z|[+-]\d{2}:\d{2})?$/.exec(child.text());
		const fields = match?.slice(1, 7).map(Number) ?? [];
		const [year = 0, month = 0, day = 0, hour = 0, minute = 0, second = 0] = fields;

		if (match === null || !isValidDateTime(year, month, day, hour, minute, second)) {
			throw child.invalid('a date and time');
		}

		return child.text();
	}

	nullableDateTime(name: string): string | null {
		return this.#element(name).#isNil() ? null : this.dateTime(name);
	}

	/** The items of a list element, e.g. `list('Periods', 'Period')`. */
	list(name: string, itemName: string): ResultReader[] {
		const list = this.child(name);

		return childElements(list.node).map((item, index) => {
			if (localName(item) !== itemName) {
				throw new UnexpectedResponseError(`${list.path} contains <${localName(item)}>, expected <${itemName}>.`);
			}

			return new ResultReader(item, `${list.path}/${itemName}[${index + 1}]`, list.#scope);
		});
	}

	/** The items of an `ArrayOfint`, e.g. `ints('Years')`. */
	ints(name: string): number[] {
		return this.list(name, 'int').map((item) => item.#asInt());
	}

	/** An error for this element: `path is not …: "text".` */
	invalid(expected: string): UnexpectedResponseError {
		return new UnexpectedResponseError(`${this.path} is not ${expected}: "${this.text()}".`);
	}

	/** The child element, nil or not; throws when it is missing. */
	#element(name: string): ResultReader {
		const element = childElements(this.node).find((child) => localName(child) === name);

		if (element === undefined) {
			throw new UnexpectedResponseError(`${this.path}/${name} is missing.`);
		}

		return new ResultReader(element, `${this.path}/${name}`, this.#scope);
	}

	#isNil(): boolean {
		return this.#xsiAttribute('nil') === 'true';
	}

	/** An attribute in the XML Schema instance namespace, whatever its prefix (`i:nil`, `xsi:type`). */
	#xsiAttribute(name: string): string | undefined {
		for (const [attribute, value] of Object.entries(this.node.attributes)) {
			const colon = attribute.indexOf(':');

			if (
				colon !== -1 &&
				attribute.slice(colon + 1) === name &&
				this.#scope.get(attribute.slice(0, colon)) === XSI_NAMESPACE
			) {
				return value;
			}
		}

		return undefined;
	}

	#asInt(): number {
		if (!/^-?\d+$/.test(this.text())) {
			throw this.invalid('an integer');
		}

		return Number(this.text());
	}
}
