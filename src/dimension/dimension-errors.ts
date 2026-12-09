import { TwinfieldError } from '../errors.js';
import type { ProcessXmlError } from '../process-xml/process-xml.js';
import { localName } from '../process-xml/xml-node.js';

/**
 * The dimension does not exist in the company, e.g. activity `A999`.
 *
 * Also thrown for a code that does not match the code format of the dimension type (such as `A[0-9][0-9][0-9]`),
 * because such a dimension cannot exist.
 */
export class DimensionNotFoundError extends TwinfieldError {
	override name = 'DimensionNotFoundError';

	/** Dimension type, e.g. `ACT`. */
	readonly dimensionType: string;
	readonly dimensionCode: string;
	/** The message of Twinfield, in the language of the user. */
	readonly reason: string;

	constructor(dimensionType: string, dimensionCode: string, reason: string, options?: ErrorOptions) {
		super(`Dimension ${dimensionType} ${dimensionCode} not found: ${reason}`, options);
		this.dimensionType = dimensionType;
		this.dimensionCode = dimensionCode;
		this.reason = reason;
	}

	/**
	 * The not-found error when Twinfield refused a request because the dimension does not exist, or `undefined` for
	 * any other error.
	 *
	 * Twinfield then answers with an empty dimension (no `uid`) and one error on `code`, e.g.
	 * `<code msgtype="error" msg="Dimensie A999 bestaat niet.">A999</code>`. The message is in the language of the
	 * user, so the structure decides, not the text.
	 */
	static fromProcessXml(error: ProcessXmlError, type: string, code: string): DimensionNotFoundError | undefined {
		const errors = error.result.errors();
		const [first] = errors;
		const hasUid = error.result.reader().nullableChild('uid') !== null;

		if (
			localName(error.result.root) !== 'dimension' ||
			errors.length !== 1 ||
			first?.path !== 'dimension/code' ||
			hasUid
		) {
			return undefined;
		}

		return new DimensionNotFoundError(type, code, first.text, { cause: error });
	}
}

/** `create()` was called for a code that already exists. Use `update()` or `save()` to change it. */
export class DimensionAlreadyExistsError extends TwinfieldError {
	override name = 'DimensionAlreadyExistsError';

	/** Dimension type, e.g. `ACT`. */
	readonly dimensionType: string;
	readonly dimensionCode: string;

	constructor(dimensionType: string, dimensionCode: string, options?: ErrorOptions) {
		super(`Dimension ${dimensionType} ${dimensionCode} already exists.`, options);
		this.dimensionType = dimensionType;
		this.dimensionCode = dimensionCode;
	}
}
