import { TwinfieldError } from '../errors.js';
import type { ProcessXmlError } from '../process-xml/process-xml.js';
import { localName } from '../process-xml/xml-node.js';

/** The VAT code does not exist in the company. */
export class VatCodeNotFoundError extends TwinfieldError {
	override name = 'VatCodeNotFoundError';

	readonly vatCode: string;
	/** The message of Twinfield, in the language of the user. */
	readonly reason: string;

	constructor(vatCode: string, reason: string, options?: ErrorOptions) {
		super(`VAT code ${vatCode} not found: ${reason}`, options);
		this.vatCode = vatCode;
		this.reason = reason;
	}

	/**
	 * The not-found error when Twinfield refused a request because the VAT code does not exist, or `undefined`
	 * for any other error.
	 *
	 * Twinfield then answers with only the code, and one error on the root element:
	 * `<vat msgtype="error" msg="Btw-code VX bestaat niet." result="0">`. The message is in the language of
	 * the user, so the structure decides, not the text.
	 *
	 * @internal
	 */
	static fromProcessXml(error: ProcessXmlError, code: string): VatCodeNotFoundError | undefined {
		const errors = error.result.errors();
		const [first] = errors;

		if (
			localName(error.result.root) !== 'vat' ||
			errors.length !== 1 ||
			first?.path !== 'vat' ||
			error.result.reader().nullableChild('name') !== null
		) {
			return undefined;
		}

		return new VatCodeNotFoundError(code, first.text, { cause: error });
	}
}

/** `create()` was called for a code that already exists. Use `update()` or `save()` to change it. */
export class VatCodeAlreadyExistsError extends TwinfieldError {
	override name = 'VatCodeAlreadyExistsError';

	readonly vatCode: string;

	constructor(vatCode: string, options?: ErrorOptions) {
		super(`VAT code ${vatCode} already exists.`, options);
		this.vatCode = vatCode;
	}
}
