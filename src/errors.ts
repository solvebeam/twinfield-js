/** Base class of every error this SDK throws, so `catch (e) { if (e instanceof TwinfieldError) … }` catches them all. */
export class TwinfieldError extends Error {
	override name = 'TwinfieldError';
}

/**
 * The access token provider gave a cluster URL that the access token must not be sent to: not `https` on
 * `twinfield.com` or a subdomain of it. Pass `isTrustedClusterUrl` to `new Twinfield()` to allow another one.
 */
export class UntrustedClusterUrlError extends TwinfieldError {
	override name = 'UntrustedClusterUrlError';

	readonly clusterUrl: string;

	constructor(clusterUrl: string) {
		super(
			`The access token is not sent to cluster URL "${clusterUrl}": not https on twinfield.com. ` +
				'Pass isTrustedClusterUrl to new Twinfield() to allow it.',
		);
		this.clusterUrl = clusterUrl;
	}
}

/** Twinfield answered with something the SDK cannot use: not XML or JSON, a missing element, a malformed row. */
export class UnexpectedResponseError extends TwinfieldError {
	override name = 'UnexpectedResponseError';
}

/**
 * The value of `promise`, or `undefined` when it rejects with a `notFound` error: the `find()` of a `get()`.
 *
 * @internal
 */
export async function orUndefined<T>(
	promise: Promise<T>,
	notFound: abstract new (...args: never[]) => Error,
): Promise<T | undefined> {
	try {
		return await promise;
	} catch (error) {
		if (error instanceof notFound) {
			return undefined;
		}

		throw error;
	}
}
