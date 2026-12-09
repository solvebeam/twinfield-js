import type { XmlReader } from '../process-xml/xml-reader.js';
import { element, elementWithAttributes, type XmlFragment } from '../soap/envelope.js';
import { checkMaxLength, emptyToNull, toEmailAddress } from '../values.js';

/** Type of an address of a customer or supplier (`address/@type`). */
export type AddressType = 'invoice' | 'postal' | 'contact';

/**
 * An address of a customer or supplier, as Twinfield returns it. Every field except the type is optional in
 * Twinfield, so each one is `null` when not set; even the name can be empty.
 *
 * `field1`–`field6` are free fields; their labels are set per dimension type. By default they are: 1 attention of
 * ("T.a.v."), 2 and 3 address lines, 4 VAT number, 5 chamber of commerce number. Twinfield only accepts valid VAT
 * numbers in field 4.
 */
export interface Address {
	/** Sequence number within the customer or supplier, e.g. `1`. */
	readonly id: number;
	readonly type: AddressType;
	/** `true` for the default address; there is at most one. */
	readonly default: boolean;
	/** Company name. */
	readonly name: string | null;
	/** ISO 3166-1 alpha-2 country code, e.g. `NL`. */
	readonly country: string | null;
	readonly city: string | null;
	readonly postcode: string | null;
	readonly telephone: string | null;
	readonly telefax: string | null;
	readonly email: string | null;
	/** Attention of, by default, e.g. `T.a.v. J. Jansen`. */
	readonly field1: string | null;
	/** First address line, by default, e.g. `Main street 1`. */
	readonly field2: string | null;
	/** Second address line, by default. */
	readonly field3: string | null;
	/** VAT number, by default, e.g. `NL001234567B01`. */
	readonly field4: string | null;
	/** Chamber of commerce number, by default, e.g. `12345678`. */
	readonly field5: string | null;
	readonly field6: string | null;
}

/**
 * An address to send. With the `id` of an existing address Twinfield changes that address, without it adds one. A
 * field you leave out or set to `null` is sent empty, which clears it: an address is always sent whole.
 */
export interface AddressInput {
	/** Sequence number of an existing address; leave it out for a new one. */
	readonly id?: number | null | undefined;
	readonly type: AddressType;
	readonly default?: boolean | undefined;
	/** At most 80 characters. */
	readonly name?: string | null | undefined;
	/** ISO 3166-1 alpha-2, e.g. `NL`. */
	readonly country?: string | null | undefined;
	/** At most 40 characters. */
	readonly city?: string | null | undefined;
	/** At most 16 characters. */
	readonly postcode?: string | null | undefined;
	/** At most 25 characters. */
	readonly telephone?: string | null | undefined;
	/** At most 25 characters. */
	readonly telefax?: string | null | undefined;
	/** One email address as Twinfield validates it, at most 200 characters. */
	readonly email?: string | null | undefined;
	/** Free fields, at most 128 characters each; see {@link Address}. */
	readonly field1?: string | null | undefined;
	readonly field2?: string | null | undefined;
	readonly field3?: string | null | undefined;
	readonly field4?: string | null | undefined;
	readonly field5?: string | null | undefined;
	readonly field6?: string | null | undefined;
}

const ADDRESS_TYPES: readonly AddressType[] = ['invoice', 'postal', 'contact'];

/** The text fields of an address in the order of the XML, with their maximum length. */
const ADDRESS_FIELDS = [
	['name', 80],
	['country', 2],
	['city', 40],
	['postcode', 16],
	['telephone', 25],
	['telefax', 25],
	['email', 200],
	['field1', 128],
	['field2', 128],
	['field3', 128],
	['field4', 128],
	['field5', 128],
	['field6', 128],
] as const;

/** @internal */
export function addressFromXml(address: XmlReader): Address {
	const id = address.intAttribute('id');

	if (id < 1) {
		throw address.invalid('an address with id 1 or more');
	}

	// Empty elements, e.g. <telefax/>, when a value is not set.
	return {
		id,
		type: address.enumAttribute('type', ADDRESS_TYPES),
		default: address.boolAttribute('default'),
		name: address.nullableString('name'),
		country: address.nullableString('country'),
		city: address.nullableString('city'),
		postcode: address.nullableString('postcode'),
		telephone: address.nullableString('telephone'),
		telefax: address.nullableString('telefax'),
		email: address.nullableString('email'),
		field1: address.nullableString('field1'),
		field2: address.nullableString('field2'),
		field3: address.nullableString('field3'),
		field4: address.nullableString('field4'),
		field5: address.nullableString('field5'),
		field6: address.nullableString('field6'),
	};
}

/**
 * The `<address>` element.
 *
 * @throws TypeError For an invalid id, country code, email address or a field that is too long.
 * @internal
 */
export function addressXml(address: AddressInput): XmlFragment {
	const id = address.id ?? null;

	if (id !== null && (!Number.isSafeInteger(id) || id < 1)) {
		throw new TypeError(`Address id must be 1 or more, ${id} given.`);
	}

	if (!ADDRESS_TYPES.includes(address.type)) {
		throw new TypeError(`Address type must be one of ${ADDRESS_TYPES.join(', ')}, "${address.type}" given.`);
	}

	const fields = ADDRESS_FIELDS.map(([name, max]) => {
		let value = emptyToNull(address[name]);

		if (value !== null && name === 'country' && !/^[A-Z]{2}$/.test(value)) {
			throw new TypeError(`"${value}" is not a country code: use ISO 3166-1 alpha-2, e.g. "NL".`);
		}

		if (value !== null && name === 'email') {
			value = toEmailAddress(value);
		}

		if (value !== null) {
			checkMaxLength(`Address ${name.replace('field', 'field ')}`, value, max);
		}

		// Empty elements clear a value.
		return element(name, value ?? '');
	});

	return elementWithAttributes(
		'address',
		{ id: id === null ? undefined : String(id), type: address.type, default: String(address.default ?? false) },
		fields,
	);
}
