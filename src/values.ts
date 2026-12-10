/**
 * A code of at most 16 characters: A-Z, 0-9, `_`, `-` and `+`, e.g. of a bank book or day book.
 *
 * @throws TypeError For anything else.
 */
export function checkCode(code: string): string {
	if (!/^[A-Z0-9_+-]{1,16}$/.test(code)) {
		throw new TypeError(`"${code}" is not a code: 1-16 times A-Z, 0-9, _, - or +.`);
	}

	return code;
}

/**
 * An amount as a string with two decimals: `'121'` → `'121.00'`, `'-12.1'` → `'-12.10'`. Amounts are strings,
 * so no float ever reaches Twinfield.
 *
 * @throws TypeError For anything else, such as `'1,50'`, `'1e3'` or `'0.125'`.
 */
export function toAmount(amount: string): string {
	const normalized = parseAmount(amount);

	if (normalized === null) {
		throw new TypeError(`"${amount}" is not an amount: use a string with at most 2 decimals, e.g. "121.00".`);
	}

	return normalized;
}

/**
 * An amount with two decimals, or `null` when `amount` is not one: `-007.5` → `'-7.50'`, `-0` → `'0.00'`.
 *
 * @internal
 */
export function parseAmount(amount: string): string | null {
	const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(amount);

	if (match === null) {
		return null;
	}

	const [, sign = '', whole = '', decimals = ''] = match;
	const normalized = `${whole.replace(/^0+(?=\d)/, '')}.${decimals.padEnd(2, '0')}`;

	// Like twinfield-php: there is no negative zero.
	return sign === '' || normalized === '0.00' ? normalized : `-${normalized}`;
}

/**
 * A price per unit as a string with four decimals: `'0.15'` → `'0.1500'`. Twinfield keeps the prices of sales
 * articles and rates with four decimals, amounts with two.
 *
 * @throws TypeError For anything else, such as `'0,15'`, `'1e3'`, `'-1'` or `'0.12345'`.
 */
export function toUnitPrice(price: string): string {
	const match = /^(\d+)(?:\.(\d{1,4}))?$/.exec(price);

	if (match === null) {
		throw new TypeError(
			`"${price}" is not a unit price: use a string of 0 or more with at most 4 decimals, e.g. "0.15".`,
		);
	}

	const [, whole = '', decimals = ''] = match;

	return `${whole.replace(/^0+(?=\d)/, '')}.${decimals.padEnd(4, '0')}`;
}

/** ISO 13616: 2 letters, 2 check digits, up to 30 letters and digits; mod 97 of the rearranged number is 1. */
export function isValidIban(iban: string): boolean {
	if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) {
		return false;
	}

	// Letters become 10-35; the pattern above allows only A-Z and 0-9.
	const digits = `${iban.slice(4)}${iban.slice(0, 4)}`.replace(/[A-Z]/g, (letter) => String(letter.charCodeAt(0) - 55));
	let remainder = 0;

	for (let index = 0; index < digits.length; index += 7) {
		remainder = Number(`${remainder}${digits.slice(index, index + 7)}`) % 97;
	}

	return remainder === 1;
}

/** `undefined` and `''` become `null`: the value to leave out of a command, or to send as nil. */
export function emptyToNull(value: string | null | undefined): string | null {
	return value === undefined || value === '' ? null : value;
}

/**
 * Checks a whole number in a range.
 *
 * @throws RangeError E.g. `Limit must be a whole number of 1 or more, 0 given.`
 */
export function checkInteger(value: number, label: string, min: number, max = Number.POSITIVE_INFINITY): void {
	if (!Number.isSafeInteger(value) || value < min || value > max) {
		const range = max === Number.POSITIVE_INFINITY ? `of ${min} or more` : `from ${min} to ${max}`;

		throw new RangeError(`${label} must be a whole number ${range}, ${value} given.`);
	}
}

/** Leaves out the properties that are `undefined`, so a spread does not overwrite a current value with them. */
export function definedOnly<T extends object>(changes: T): Partial<T> {
	return Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined)) as Partial<T>;
}

/** An amount string with two decimals (see {@link toAmount}) in cents, to add amounts without floats. */
export function amountToCents(amount: string): bigint {
	const normalized = toAmount(amount);

	return BigInt(normalized.replace('.', ''));
}

/** Cents as an amount string with two decimals, e.g. `-750n` → `'-7.50'`. */
export function centsToAmount(cents: bigint): string {
	const sign = cents < 0n ? '-' : '';
	const digits = (cents < 0n ? -cents : cents).toString().padStart(3, '0');

	return `${sign}${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

/**
 * A VAT code: a code (see {@link checkCode}), or `#`, the VAT code "no VAT" (Geen btw) of Twinfield.
 *
 * @throws TypeError For anything else.
 */
export function checkVatCode(vatCode: string): string {
	return vatCode === '#' ? vatCode : checkCode(vatCode);
}

/**
 * A text of at most `max` characters (code points, as Twinfield counts them), e.g. `string(80)` in the
 * documentation. `what` names the field in the error, e.g. `Cost center name`.
 *
 * @throws TypeError When the text is longer.
 */
export function checkMaxLength(what: string, value: string, max: number): string {
	// A surrogate pair is one character.
	const length = value.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, '_').length;

	if (length > max) {
		throw new TypeError(`${what} must be at most ${max} characters, ${length} given: "${value}".`);
	}

	return value;
}

const EMAIL_LOCAL_CHARACTER = "[A-Za-z0-9!#$%&'*+\\-/=?^_`{|}~]";
const EMAIL_DOMAIN_LABEL = '[A-Za-z0-9_-]+';
const EMAIL_ADDRESS = new RegExp(
	`^${EMAIL_LOCAL_CHARACTER}(?:(?:${EMAIL_LOCAL_CHARACTER}|\\.)*${EMAIL_LOCAL_CHARACTER})?@${EMAIL_DOMAIN_LABEL}(?:\\.${EMAIL_DOMAIN_LABEL})*$`,
);

/**
 * Whether Twinfield accepts this as one email address, e.g. of an address of a customer. Twinfield has its own rules,
 * which differ from the RFCs: the local part takes letters, digits and ``! # $ % & ' * + - / = ? ^ _ ` { | } ~``, and
 * a `.` that is not the first or last character; the domain takes letters, digits, `-` and `_`, separated by single
 * dots. A quoted local part such as `"John Doe"@example.com` is refused. White space around it is allowed.
 *
 * @see https://developers.twinfield.com/documentation/api/types/guidelines#e-mail-address-validation
 */
export function isValidEmailAddress(email: string): boolean {
	return EMAIL_ADDRESS.test(email.trim());
}

/**
 * The email address without white space around it.
 *
 * @throws TypeError When Twinfield would refuse it, see {@link isValidEmailAddress}.
 */
export function toEmailAddress(email: string): string {
	if (!isValidEmailAddress(email)) {
		throw new TypeError(`"${email}" is not an email address.`);
	}

	return email.trim();
}
