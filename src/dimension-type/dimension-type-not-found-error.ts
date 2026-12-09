import { TwinfieldError } from '../errors.js';
import type { ProcessXmlError } from '../process-xml/process-xml.js';
import { localName } from '../process-xml/xml-node.js';

/** The dimension type does not exist in the company, e.g. `XYZ`. */
export class DimensionTypeNotFoundError extends TwinfieldError {
	override name = 'DimensionTypeNotFoundError';

	readonly dimensionTypeCode: string;
	/** The message of Twinfield, in the language of the user. */
	readonly reason: string;

	constructor(dimensionTypeCode: string, reason: string, options?: ErrorOptions) {
		super(`Dimension type ${dimensionTypeCode} not found: ${reason}`, options);
		this.dimensionTypeCode = dimensionTypeCode;
		this.reason = reason;
	}

	/**
	 * The not-found error when Twinfield refused a request because the dimension type does not exist, or `undefined`
	 * for any other error.
	 *
	 * Twinfield then answers with a placeholder type and one error on the root element:
	 * `<dimensiontype msgtype="error" msg="Dimensietype XYZ bestaat niet." result="0">`, with the code as name and
	 * every level 0. Every existing type has a financial level, so the structure decides, not the message (which is
	 * in the language of the user).
	 *
	 * @internal
	 */
	static fromProcessXml(error: ProcessXmlError, code: string): DimensionTypeNotFoundError | undefined {
		const errors = error.result.errors();
		const [first] = errors;
		const financialLevel = error.result.reader().nullableChild('levels')?.nullableChild('financials')?.text();

		if (
			localName(error.result.root) !== 'dimensiontype' ||
			errors.length !== 1 ||
			first?.path !== 'dimensiontype' ||
			financialLevel !== '0'
		) {
			return undefined;
		}

		return new DimensionTypeNotFoundError(code, first.text, { cause: error });
	}
}
