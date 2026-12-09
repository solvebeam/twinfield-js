import { TwinfieldError } from '../errors.js';
import type { ProcessXmlError } from '../process-xml/process-xml.js';
import { localName } from '../process-xml/xml-node.js';

/** The office does not exist, or the user has no access to it. */
export class OfficeNotFoundError extends TwinfieldError {
	override name = 'OfficeNotFoundError';

	readonly officeCode: string;
	/** The message of Twinfield, in the language of the user. */
	readonly reason: string;

	constructor(officeCode: string, reason: string, options?: ErrorOptions) {
		super(`Office ${officeCode} not found: ${reason}`, options);
		this.officeCode = officeCode;
		this.reason = reason;
	}

	/**
	 * The not-found error when Twinfield refused the read because the office does not exist, or `undefined` for any
	 * other error.
	 *
	 * Twinfield then answers with only the code and one error on the root element:
	 * `<office msgtype="error" msg="Administratie (9999) bestaat niet." result="0"><code>9999</code></office>`.
	 * The message is in the language of the user, so the structure decides, not the text.
	 */
	static fromProcessXml(error: ProcessXmlError, code: string): OfficeNotFoundError | undefined {
		const { root } = error.result;
		const errors = error.result.errors();
		const [first] = errors;
		const hasName = error.result.reader().nullableChild('name') !== null;

		if (localName(root) !== 'office' || errors.length !== 1 || first?.path !== 'office' || hasName) {
			return undefined;
		}

		return new OfficeNotFoundError(code, first.text, { cause: error });
	}
}
