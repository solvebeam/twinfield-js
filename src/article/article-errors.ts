import { TwinfieldError } from '../errors.js';
import type { ProcessXmlError } from '../process-xml/process-xml.js';
import { localName } from '../process-xml/xml-node.js';

/** The article does not exist in the company. */
export class ArticleNotFoundError extends TwinfieldError {
	override name = 'ArticleNotFoundError';

	readonly articleCode: string;
	/** The message of Twinfield, in the language of the user. */
	readonly reason: string;

	constructor(articleCode: string, reason: string, options?: ErrorOptions) {
		super(`Article ${articleCode} not found: ${reason}`, options);
		this.articleCode = articleCode;
		this.reason = reason;
	}

	/**
	 * The not-found error when Twinfield refused a request because the article does not exist, or `undefined`
	 * for any other error.
	 *
	 * Twinfield then answers with an empty element and one error on it:
	 * `<article msgtype="error" msg="Artikel X bestaat niet." result="0"/>`. The message is in the language of
	 * the user, so the structure decides, not the text.
	 *
	 * @internal
	 */
	static fromProcessXml(error: ProcessXmlError, code: string): ArticleNotFoundError | undefined {
		const errors = error.result.errors();
		const [first] = errors;

		if (
			localName(error.result.root) !== 'article' ||
			errors.length !== 1 ||
			first?.path !== 'article' ||
			error.result.reader().nullableChild('header') !== null
		) {
			return undefined;
		}

		return new ArticleNotFoundError(code, first.text, { cause: error });
	}
}

/** `create()` was called for a code that already exists. Use `update()` or `save()` to change it. */
export class ArticleAlreadyExistsError extends TwinfieldError {
	override name = 'ArticleAlreadyExistsError';

	readonly articleCode: string;

	constructor(articleCode: string, options?: ErrorOptions) {
		super(`Article ${articleCode} already exists.`, options);
		this.articleCode = articleCode;
	}
}
