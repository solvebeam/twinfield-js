import type { XmlReader } from '../process-xml/xml-reader.js';
import { element, elementWithAttributes, optionalElement, type XmlFragment } from '../soap/envelope.js';
import { checkMaxLength, emptyToNull, isValidIban } from '../values.js';

/**
 * How a supplier is paid to this bank account (`bank/wayofpayment`): `normal` (`0`), `cheque` (`1`) or `basis`
 * (`2`). Only for the payment type BTL91 (foreign payments).
 */
export type WayOfPayment = 'normal' | 'cheque' | 'basis';

/** Where a cheque is sent (`bank/payaddress`): `bankPayer` (`1`), `payer` (`2`) or `beneficiary` (`3`). */
export type PayAddress = 'bankPayer' | 'payer' | 'beneficiary';

const WAYS_OF_PAYMENT: readonly WayOfPayment[] = ['normal', 'cheque', 'basis'];
const PAY_ADDRESSES: readonly PayAddress[] = ['bankPayer', 'payer', 'beneficiary'];

/** A bank account of a customer or supplier, as Twinfield returns it. Every field is `null` when not set. */
export interface Bank {
	/** Sequence number within the customer or supplier, e.g. `1`. */
	readonly id: number;
	/** `true` for the default bank account; there is at most one. */
	readonly default: boolean;
	/**
	 * `true` when the account is blocked. Read-only; `null` when Twinfield leaves it out: it is not in the documented
	 * responses, but in every live one.
	 */
	readonly blocked: boolean | null;
	/** Account holder, e.g. `Example B.V.`. */
	readonly ascription: string | null;
	/** Account number, e.g. `417164300`. */
	readonly accountNumber: string | null;
	/** E.g. `NL91ABNA0417164300`. */
	readonly iban: string | null;
	/** E.g. `ABNANL2A`. */
	readonly bic: string | null;
	readonly nationalBankCode: string | null;
	/** E.g. `ABN AMRO`. */
	readonly bankName: string | null;
	/** Address of the bank. */
	readonly bankAddress: string | null;
	/** House number of the bank address. */
	readonly bankAddressNumber: string | null;
	readonly postcode: string | null;
	readonly city: string | null;
	readonly state: string | null;
	/** ISO 3166-1 alpha-2 country code, e.g. `NL`. */
	readonly country: string | null;
	/** Suppliers, payment type BTL91 only. */
	readonly wayOfPayment: WayOfPayment | null;
	/** Suppliers, with way of payment `cheque` only. */
	readonly payAddress: PayAddress | null;
}

/**
 * A bank account to send. With the `id` of an existing account Twinfield changes that account, without it adds one.
 * A field you leave out or set to `null` is sent empty, which clears it: an account is always sent whole.
 */
export interface BankInput {
	/** Sequence number of an existing bank account; leave it out for a new one. */
	readonly id?: number | null | undefined;
	readonly default?: boolean | undefined;
	/** Account holder, at most 40 characters. */
	readonly ascription?: string | null | undefined;
	/** At most 40 characters. */
	readonly accountNumber?: string | null | undefined;
	/** E.g. `NL91 ABNA 0417 1643 00`: spaces are removed and letters made upper case. The check digits are checked. */
	readonly iban?: string | null | undefined;
	/** E.g. `ABNANL2A`, made upper case. */
	readonly bic?: string | null | undefined;
	/** At most 20 characters. */
	readonly nationalBankCode?: string | null | undefined;
	/** At most 40 characters. */
	readonly bankName?: string | null | undefined;
	/** At most 128 characters. */
	readonly bankAddress?: string | null | undefined;
	/** At most 128 characters. */
	readonly bankAddressNumber?: string | null | undefined;
	/** At most 16 characters. */
	readonly postcode?: string | null | undefined;
	/** At most 40 characters. */
	readonly city?: string | null | undefined;
	/** At most 40 characters. */
	readonly state?: string | null | undefined;
	/** ISO 3166-1 alpha-2, e.g. `NL`. */
	readonly country?: string | null | undefined;
	/** Suppliers, payment type BTL91 only; not sent when left out. */
	readonly wayOfPayment?: WayOfPayment | null | undefined;
	/** Suppliers, with way of payment `cheque` only. */
	readonly payAddress?: PayAddress | null | undefined;
}

/** @internal */
export function bankFromXml(bank: XmlReader): Bank {
	const id = bank.intAttribute('id');

	if (id < 1) {
		throw bank.invalid('a bank account with id 1 or more');
	}

	const address = bank.child('address');

	// Empty elements, e.g. <natbiccode/>, when a value is not set.
	return {
		id,
		default: bank.boolAttribute('default'),
		blocked: bank.hasAttribute('blocked') ? bank.boolAttribute('blocked') : null,
		ascription: bank.nullableString('ascription'),
		accountNumber: bank.nullableString('accountnumber'),
		iban: bank.nullableString('iban'),
		bic: bank.nullableString('biccode'),
		nationalBankCode: bank.nullableString('natbiccode'),
		bankName: bank.nullableString('bankname'),
		bankAddress: address.nullableString('field2'),
		bankAddressNumber: address.nullableString('field3'),
		postcode: bank.nullableString('postcode'),
		city: bank.nullableString('city'),
		state: bank.nullableString('state'),
		country: bank.nullableString('country'),
		// Documented for suppliers, but left out of every live response seen so far.
		wayOfPayment: codedFromXml(bank, 'wayofpayment', WAYS_OF_PAYMENT, 0),
		payAddress: codedFromXml(bank, 'payaddress', PAY_ADDRESSES, 1),
	};
}

/** A value written as its position in the list, counted from `first`: `0` → `normal`, `1` → `bankPayer`. */
function codedFromXml<T extends string>(bank: XmlReader, name: string, values: readonly T[], first: number): T | null {
	const child = bank.nullableChild(name);

	if (child === null || child.text() === '') {
		return null;
	}

	const value = values[Number(child.text()) - first];

	if (!/^\d$/.test(child.text()) || value === undefined) {
		throw child.invalid(values.map((_, index) => String(index + first)).join(', '));
	}

	return value;
}

/**
 * The `<bank>` element.
 *
 * @param storedIban An IBAN that Twinfield already holds for this account: it is sent as it is, without the check
 *     digit check, as Twinfield may hold one that no longer passes it.
 * @throws TypeError For an invalid id, IBAN, country code, pay address or a field that is too long.
 * @internal
 */
export function bankXml(bank: BankInput, storedIban?: string | null): XmlFragment {
	const id = bank.id ?? null;

	if (id !== null && (!Number.isSafeInteger(id) || id < 1)) {
		throw new TypeError(`Bank id must be 1 or more, ${id} given.`);
	}

	const iban = normalizeIban(emptyToNull(bank.iban), storedIban);
	const bic = emptyToNull(bank.bic)?.toUpperCase() ?? null;
	const country = emptyToNull(bank.country);

	if (country !== null && !/^[A-Z]{2}$/.test(country)) {
		throw new TypeError(`"${country}" is not a country code: use ISO 3166-1 alpha-2, e.g. "NL".`);
	}

	const wayOfPayment = bank.wayOfPayment ?? null;
	const payAddress = bank.payAddress ?? null;

	if (payAddress !== null && wayOfPayment !== 'cheque') {
		throw new TypeError("A pay address is only for payment by cheque (wayOfPayment 'cheque').");
	}

	return elementWithAttributes(
		'bank',
		{ id: id === null ? undefined : String(id), default: String(bank.default ?? false) },
		checked('Bank ascription', 'ascription', bank.ascription, 40),
		checked('Bank account number', 'accountnumber', bank.accountNumber, 40),
		element(
			'address',
			checked('Bank address', 'field2', bank.bankAddress, 128),
			checked('Bank address number', 'field3', bank.bankAddressNumber, 128),
		),
		checked('Bank name', 'bankname', bank.bankName, 40),
		checked('BIC', 'biccode', bic, 16),
		checked('Bank city', 'city', bank.city, 40),
		element('country', country ?? ''),
		checked('IBAN', 'iban', iban, 40),
		checked('National bank code', 'natbiccode', bank.nationalBankCode, 20),
		checked('Bank postcode', 'postcode', bank.postcode, 16),
		checked('Bank state', 'state', bank.state, 40),
		// Only sent when set: these are for suppliers with payment type BTL91.
		optionalElement('wayofpayment', wayOfPayment === null ? null : String(WAYS_OF_PAYMENT.indexOf(wayOfPayment))),
		optionalElement('payaddress', payAddress === null ? null : String(PAY_ADDRESSES.indexOf(payAddress) + 1)),
	);
}

/** A text element; empty clears the value. */
function checked(what: string, name: string, value: string | null | undefined, max: number): XmlFragment {
	const normalized = emptyToNull(value);

	if (normalized !== null) {
		checkMaxLength(what, normalized, max);
	}

	return element(name, normalized ?? '');
}

/** Without spaces, upper case and with valid check digits; a stored IBAN is sent as it is. */
function normalizeIban(iban: string | null, storedIban: string | null | undefined): string | null {
	if (iban === null || iban === storedIban) {
		return iban;
	}

	const normalized = iban.replaceAll(' ', '').toUpperCase();

	if (!isValidIban(normalized)) {
		throw new TypeError(`"${iban}" is not a valid IBAN.`);
	}

	return normalized;
}
