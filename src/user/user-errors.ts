import { TwinfieldError } from '../errors.js';
import type { ProcessXmlError } from '../process-xml/process-xml.js';
import { localName } from '../process-xml/xml-node.js';

/** The user does not exist in the organisation. */
export class UserNotFoundError extends TwinfieldError {
	override name = 'UserNotFoundError';

	readonly userCode: string;
	/** The message of Twinfield, in the language of the user. */
	readonly reason: string;

	constructor(userCode: string, reason: string, options?: ErrorOptions) {
		super(`User ${userCode} not found: ${reason}`, options);
		this.userCode = userCode;
		this.reason = reason;
	}

	/**
	 * The not-found error when Twinfield refused a request because the user does not exist, or `undefined` for any
	 * other error.
	 *
	 * Twinfield then answers with only the code, and one error on the root element:
	 * `<user status="default" msgtype="error" msg="Gebruiker JDOE bestaat niet." result="0"><code>JDOE</code></user>`.
	 * The message is in the language of the user, so the structure decides, not the text.
	 *
	 * @internal
	 */
	static fromProcessXml(error: ProcessXmlError, code: string): UserNotFoundError | undefined {
		const errors = error.result.errors();
		const [first] = errors;

		if (
			localName(error.result.root) !== 'user' ||
			errors.length !== 1 ||
			first?.path !== 'user' ||
			error.result.reader().nullableChild('name') !== null
		) {
			return undefined;
		}

		return new UserNotFoundError(code, first.text, { cause: error });
	}
}

/** `create()` was called for a code that already exists. Use `update()` or `save()` to change it. */
export class UserAlreadyExistsError extends TwinfieldError {
	override name = 'UserAlreadyExistsError';

	readonly userCode: string;

	constructor(userCode: string, options?: ErrorOptions) {
		super(`User ${userCode} already exists.`, options);
		this.userCode = userCode;
	}
}
