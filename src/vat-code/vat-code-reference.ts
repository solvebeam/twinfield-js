import { UnexpectedResponseError } from '../errors.js';
import type { XmlReader } from '../process-xml/xml-reader.js';

/** Whether a VAT code is for purchases or sales (`vatcode/@type`). */
export type VatCodeType = 'purchase' | 'sales';

/**
 * A VAT code with the name and type Twinfield adds to it, e.g.
 * `<vatcode name="BTW 21%" shortname="VH" type="sales" fixed="false">VH</vatcode>`.
 */
export interface VatCodeReference {
	/** VAT code, e.g. `VH`. */
	readonly code: string;
	readonly name: string;
	/** `null` when not set. */
	readonly shortName: string | null;
	readonly type: VatCodeType;
}

/**
 * From a `<vatcode>` element; `null` when it is empty (`<vatcode fixed="false" />`), which is how Twinfield returns
 * an account without a default VAT code.
 *
 * @internal
 */
export function vatCodeReferenceFromXml(vatCode: XmlReader): VatCodeReference | null {
	const code = vatCode.text();

	if (code === '') {
		return null;
	}

	const name = vatCode.attribute('name');

	if (name === '') {
		throw new UnexpectedResponseError(`${vatCode.path}/@name is empty.`);
	}

	const shortName = vatCode.attribute('shortname');

	return {
		code,
		name,
		shortName: shortName === '' ? null : shortName,
		type: vatCode.enumAttribute('type', ['purchase', 'sales']),
	};
}
