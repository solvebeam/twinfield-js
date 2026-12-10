/**
 * `signal`, combined with a timeout of `timeout` milliseconds when one is given. When the timeout passes, the request
 * fails with a `DOMException` named `TimeoutError`.
 *
 * @internal
 */
export function withTimeout(signal: AbortSignal | undefined, timeout: number | undefined): AbortSignal | undefined {
	if (timeout === undefined) {
		return signal;
	}

	const timeoutSignal = AbortSignal.timeout(timeout);

	return signal === undefined ? timeoutSignal : AbortSignal.any([signal, timeoutSignal]);
}

/**
 * A timeout in milliseconds: a whole number of 1 or more, or `undefined` for none.
 *
 * @throws RangeError For anything else.
 * @internal
 */
export function checkTimeout(timeout: number | undefined): number | undefined {
	if (timeout !== undefined && (!Number.isSafeInteger(timeout) || timeout < 1)) {
		throw new RangeError(`Timeout must be a whole number of milliseconds of 1 or more, ${timeout} given.`);
	}

	return timeout;
}

/** Waits for `promise`, but rejects with the reason of `signal` as soon as it aborts. @internal */
export async function untilAborted<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
	if (signal === undefined) {
		return promise;
	}

	signal.throwIfAborted();

	let onAbort: (() => void) | undefined;

	try {
		return await Promise.race([
			promise,
			new Promise<never>((_, reject) => {
				onAbort = () => reject(signal.reason);
				signal.addEventListener('abort', onAbort, { once: true });
			}),
		]);
	} finally {
		if (onAbort !== undefined) {
			signal.removeEventListener('abort', onAbort);
		}
	}
}
