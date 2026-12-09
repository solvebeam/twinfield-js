/** Base class of every error this SDK throws, so `catch (e) { if (e instanceof TwinfieldError) … }` catches them all. */
export class TwinfieldError extends Error {
	override name = 'TwinfieldError';
}

/** Twinfield answered with something the SDK cannot use: not XML or JSON, a missing element, a malformed row. */
export class UnexpectedResponseError extends TwinfieldError {
	override name = 'UnexpectedResponseError';
}
