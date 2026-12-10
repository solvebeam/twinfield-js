import { UnexpectedResponseError } from '../errors.js';
import { buildEnvelope, type SoapHeader, type XmlFragment } from './envelope.js';
import { AccessDeniedError, faultToError, RateLimitExceededError } from './errors.js';
import { isRateLimitKnown, type RateLimit, rateLimitFromHeaders, retryAfterSeconds } from './rate-limit.js';
import { child, isElement, parseXml, type XmlValue } from './xml.js';

/**
 * One SOAP call: where to send it, its `SOAPAction`, and its body element with the Twinfield header, or a whole
 * envelope (Command & Query web services have their own).
 */
export type SoapCall = {
	url: string;
	action: string;
	signal?: AbortSignal | undefined;
} & ({ body: XmlFragment; header?: SoapHeader | undefined } | { envelope: string });

/** A SOAP response without fault: its payload, if the body has one, and the XML as received. */
export interface SoapExchange {
	payload: SoapPayload | undefined;
	xml: string;
}

/** The first element of `<soap:Body>` that is not a `<Fault>`, by local name. */
export interface SoapPayload {
	name: string;
	value: XmlValue;
	/** The whole response as received, e.g. to read it in order and with attributes with `ResultReader.fromSoapPayload()`. */
	xml: string;
}

export interface SoapClientOptions {
	fetch?: typeof fetch | undefined;
	/** Called with the rate-limit headers of every response that has them, also before an error is thrown. */
	onRateLimit?: ((rateLimit: RateLimit) => void) | undefined;
}

/** Sends SOAP envelopes with `fetch` and turns faults, 401/403 and 429 responses into typed errors. */
export class SoapClient {
	readonly #fetch: typeof fetch;
	readonly #onRateLimit: ((rateLimit: RateLimit) => void) | undefined;

	constructor(options: SoapClientOptions = {}) {
		this.#fetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
		this.#onRateLimit = options.onRateLimit;
	}

	/** Sends the call and returns the payload; throws when the body is empty. */
	async send(call: SoapCall): Promise<SoapPayload> {
		const { payload } = await this.exchange(call);

		if (payload === undefined) {
			throw new UnexpectedResponseError(`Expected a SOAP payload for ${call.action}, got an empty soap:Body.`);
		}

		return payload;
	}

	/** Sends the call; an empty body is fine, e.g. the answer to a Command & Query command. */
	async exchange(call: SoapCall): Promise<SoapExchange> {
		const response = await this.#fetch(call.url, {
			method: 'POST',
			headers: {
				'Content-Type': 'text/xml; charset=utf-8',
				SOAPAction: call.action,
			},
			body: 'envelope' in call ? call.envelope : buildEnvelope(call.body, call.header),
			signal: call.signal ?? null,
		});

		const rateLimit = rateLimitFromHeaders(response.headers);

		if (isRateLimitKnown(rateLimit)) {
			this.#onRateLimit?.(rateLimit);
		}

		const body = await response.text();

		if (response.status === 429) {
			throw new RateLimitExceededError(
				retryAfterSeconds(response.headers),
				rateLimit,
				/concurrency limit exceeded/i.test(body),
			);
		}

		const envelope = child(parseXml(body), 'Envelope');
		const soapBody = child(envelope, 'Body');

		// An empty <s:Body/>: a command that succeeded.
		if (soapBody === '' && response.ok) {
			return { payload: undefined, xml: body };
		}

		if (!isElement(soapBody)) {
			if (response.status === 401 || response.status === 403) {
				throw new AccessDeniedError(
					response.status,
					response.statusText,
					response.headers.get('WWW-Authenticate') ?? undefined,
				);
			}

			throw new UnexpectedResponseError(
				envelope === undefined
					? `Expected SOAP XML response, received HTTP ${`${response.status} ${response.statusText}`.trim()}.`
					: 'SOAP response does not contain a soap:Body element.',
			);
		}

		const fault = child(soapBody, 'Fault');

		if (fault !== undefined) {
			throw faultToError(fault);
		}

		// An HTTP error without fault is no answer, even with a SOAP body.
		if (!response.ok) {
			throw new UnexpectedResponseError(
				`Twinfield answered HTTP ${`${response.status} ${response.statusText}`.trim()} without SOAP fault.`,
			);
		}

		for (const [name, value] of Object.entries(soapBody)) {
			if (name !== '#text') {
				return { payload: { name, value: Array.isArray(value) ? (value[0] ?? '') : value, xml: body }, xml: body };
			}
		}

		return { payload: undefined, xml: body };
	}
}
