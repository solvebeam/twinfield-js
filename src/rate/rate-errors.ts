import { TwinfieldError } from '../errors.js';
import type { ProcessXmlError } from '../process-xml/process-xml.js';
import { localName } from '../process-xml/xml-node.js';

/** The rate does not exist in the company. */
export class RateNotFoundError extends TwinfieldError {
	override name = 'RateNotFoundError';

	readonly rateCode: string;
	/** The message of Twinfield, in the language of the user. */
	readonly reason: string;

	constructor(rateCode: string, reason: string, options?: ErrorOptions) {
		super(`Rate ${rateCode} not found: ${reason}`, options);
		this.rateCode = rateCode;
		this.reason = reason;
	}

	/**
	 * The not-found error when Twinfield refused a request because the rate does not exist, or `undefined` for any
	 * other error.
	 *
	 * Twinfield then answers with only office and code, and one error on the root element:
	 * `<projectrate msgtype="error" msg="Tarief T999 bestaat niet." result="0">`. The message is in the language of
	 * the user, so the structure decides, not the text.
	 *
	 * @internal
	 */
	static fromProcessXml(error: ProcessXmlError, code: string): RateNotFoundError | undefined {
		const errors = error.result.errors();
		const [first] = errors;

		if (
			localName(error.result.root) !== 'projectrate' ||
			errors.length !== 1 ||
			first?.path !== 'projectrate' ||
			error.result.reader().nullableChild('name') !== null
		) {
			return undefined;
		}

		return new RateNotFoundError(code, first.text, { cause: error });
	}
}

/** `create()` was called for a code that already exists. Use `update()` or `save()` to change it. */
export class RateAlreadyExistsError extends TwinfieldError {
	override name = 'RateAlreadyExistsError';

	readonly rateCode: string;

	constructor(rateCode: string, options?: ErrorOptions) {
		super(`Rate ${rateCode} already exists.`, options);
		this.rateCode = rateCode;
	}
}
