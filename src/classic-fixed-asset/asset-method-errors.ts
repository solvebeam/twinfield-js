import { TwinfieldError } from '../errors.js';
import type { ProcessXmlError } from '../process-xml/process-xml.js';
import { localName } from '../process-xml/xml-node.js';

/** The asset method does not exist in the company. */
export class AssetMethodNotFoundError extends TwinfieldError {
	override name = 'AssetMethodNotFoundError';

	readonly assetMethodCode: string;
	/** The message of Twinfield, in the language of the user. */
	readonly reason: string;

	constructor(assetMethodCode: string, reason: string, options?: ErrorOptions) {
		super(`Asset method ${assetMethodCode} not found: ${reason}`, options);
		this.assetMethodCode = assetMethodCode;
		this.reason = reason;
	}

	/**
	 * The not-found error when Twinfield refused a request because the asset method does not exist, or `undefined`
	 * for any other error.
	 *
	 * Twinfield then answers with only office and code, and one error on the root element:
	 * `<assetmethod msgtype="error" msg="Methode M999 bestaat niet." result="0">`. The message is in the language of
	 * the user, so the structure decides, not the text.
	 *
	 * @internal
	 */
	static fromProcessXml(error: ProcessXmlError, code: string): AssetMethodNotFoundError | undefined {
		const errors = error.result.errors();
		const [first] = errors;

		if (
			localName(error.result.root) !== 'assetmethod' ||
			errors.length !== 1 ||
			first?.path !== 'assetmethod' ||
			error.result.reader().nullableChild('name') !== null
		) {
			return undefined;
		}

		return new AssetMethodNotFoundError(code, first.text, { cause: error });
	}
}

/** `create()` was called for a code that already exists. Use `update()` or `save()` to change it. */
export class AssetMethodAlreadyExistsError extends TwinfieldError {
	override name = 'AssetMethodAlreadyExistsError';

	readonly assetMethodCode: string;

	constructor(assetMethodCode: string, options?: ErrorOptions) {
		super(`Asset method ${assetMethodCode} already exists.`, options);
		this.assetMethodCode = assetMethodCode;
	}
}
