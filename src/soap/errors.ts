import { TwinfieldError } from '../errors.js';
import type { RateLimit } from './rate-limit.js';
import { child, isElement, text, type XmlValue } from './xml.js';

/** A SOAP fault from Twinfield that is neither a classic nor a Command & Query service fault. */
export class SoapFaultError extends TwinfieldError {
	override name = 'SoapFaultError';

	/** `faultcode` (SOAP 1.1) or `Code/Value` (SOAP 1.2), e.g. `soap:Client`. */
	readonly faultCode: string | undefined;
	/** `faultstring` (SOAP 1.1) or `Reason/Text` (SOAP 1.2). */
	readonly faultString: string | undefined;

	constructor(message: string, faultCode: string | undefined, faultString: string | undefined) {
		super(message);
		this.faultCode = faultCode;
		this.faultString = faultString;
	}
}

/** A fault of the classic web services (ProcessXml, Finder, …): `<detail><code/><message/><source/></detail>`. */
export class ClassicServiceFaultError extends SoapFaultError {
	override name = 'ClassicServiceFaultError';

	/** A numeric code as string, see {@link ErrorCode}. */
	readonly errorCode: string;
	readonly errorMessage: string;
	readonly source: string | undefined;

	constructor(
		message: string,
		faultCode: string | undefined,
		faultString: string | undefined,
		errorCode: string,
		errorMessage: string,
		source: string | undefined,
	) {
		super(message, faultCode, faultString);
		this.errorCode = errorCode;
		this.errorMessage = errorMessage;
		this.source = source;
	}
}

/** A fault of the Command & Query services: `<detail><PeriodServiceFault><Code/><Message/></…></detail>`. */
export class CommandQueryFaultError extends SoapFaultError {
	override name = 'CommandQueryFaultError';

	/** The fault element, e.g. `PeriodServiceFault`. */
	readonly type: string;
	/** E.g. `YearNotFound`. */
	readonly errorCode: string;
	readonly errorMessage: string;

	constructor(
		message: string,
		faultCode: string | undefined,
		faultString: string | undefined,
		type: string,
		errorCode: string,
		errorMessage: string,
	) {
		super(message, faultCode, faultString);
		this.type = type;
		this.errorCode = errorCode;
		this.errorMessage = errorMessage;
	}
}

/** Twinfield answered HTTP 401 or 403 without a SOAP envelope, e.g. for an expired or invalid access token. */
export class AccessDeniedError extends TwinfieldError {
	override name = 'AccessDeniedError';

	readonly status: number;
	/** The `WWW-Authenticate` challenge, e.g. `Bearer error="invalid_token"`. */
	readonly wwwAuthenticate: string | undefined;

	/** @param hint What to check, added to the message, e.g. the scope of a REST operation. */
	constructor(status: number, statusText: string, wwwAuthenticate: string | undefined, hint?: string) {
		let message = `Twinfield denied access (HTTP ${`${status} ${statusText}`.trim()}).`;

		if (wwwAuthenticate) {
			message += ` ${wwwAuthenticate}`;
		}

		if (hint !== undefined) {
			message += ` ${hint}`;
		}

		super(message);
		this.status = status;
		this.wwwAuthenticate = wwwAuthenticate;
	}
}

/** Twinfield answered HTTP 429: too many requests, or too many at the same time. */
export class RateLimitExceededError extends TwinfieldError {
	override name = 'RateLimitExceededError';

	readonly status = 429;
	/** `Retry-After` in seconds, when Twinfield sent it as a number. */
	readonly retryAfterSeconds: number | undefined;
	readonly rateLimit: RateLimit;
	/** The response body said "Concurrency limit exceeded": send fewer requests at the same time. */
	readonly concurrencyLimitExceeded: boolean;

	constructor(retryAfterSeconds: number | undefined, rateLimit: RateLimit, concurrencyLimitExceeded: boolean) {
		super(
			concurrencyLimitExceeded
				? 'Twinfield concurrency limit exceeded (HTTP 429). Send fewer requests at the same time.'
				: retryAfterSeconds === undefined
					? 'Twinfield rate limit exceeded (HTTP 429). Wait a moment and try again.'
					: `Twinfield rate limit exceeded (HTTP 429). Retry after ${retryAfterSeconds} seconds.`,
		);
		this.retryAfterSeconds = retryAfterSeconds;
		this.rateLimit = rateLimit;
		this.concurrencyLimitExceeded = concurrencyLimitExceeded;
	}
}

/** Classifies a `<Fault>` element (SOAP 1.1 or 1.2) into the most specific error. */
export function faultToError(fault: XmlValue): SoapFaultError {
	const faultCode = optionalText(child(fault, 'faultcode') ?? child(child(fault, 'Code'), 'Value'));
	const faultString = optionalText(child(fault, 'faultstring') ?? child(child(fault, 'Reason'), 'Text'));
	const fields = lowerCaseChildren(child(fault, 'detail') ?? child(fault, 'Detail'));
	const entries = Object.values(fields);

	// Command & Query: the detail holds one typed fault element, e.g. <PeriodServiceFault>.
	if (!('code' in fields) && !('message' in fields) && entries.length === 1 && entries[0] !== undefined) {
		const { name: type, value: typedFault } = entries[0];
		const typed = lowerCaseChildren(typedFault);
		const code = optionalText(typed.code?.value);
		const message = optionalText(typed.message?.value);

		if (code !== undefined && message !== undefined) {
			return new CommandQueryFaultError(
				formatMessage(faultCode, faultString ?? message, [type, `code ${code}`]),
				faultCode,
				faultString,
				type,
				code,
				message,
			);
		}
	}

	const code = optionalText(fields.code?.value);
	const message = optionalText(fields.message?.value);
	const source = optionalText(fields.source?.value);

	if (code !== undefined && message !== undefined) {
		return new ClassicServiceFaultError(
			formatMessage(faultCode, faultString ?? message, [`code ${code}`, source && `source ${source}`]),
			faultCode,
			faultString,
			code,
			message,
			source,
		);
	}

	return new SoapFaultError(formatMessage(faultCode, faultString ?? 'Unknown SOAP fault', []), faultCode, faultString);
}

function formatMessage(faultCode: string | undefined, text: string, details: (string | undefined)[]): string {
	const parts = details.filter((detail) => detail !== undefined && detail !== '');
	const suffix = parts.length > 0 ? ` (${parts.join(', ')})` : '';

	return `${faultCode ?? 'SOAP-FAULT'}: ${text}${suffix}`;
}

/** Child elements keyed by lower-cased local name, with their original name; the first wins. */
function lowerCaseChildren(parent: XmlValue | undefined): Record<string, { name: string; value: XmlValue }> {
	const result: Record<string, { name: string; value: XmlValue }> = {};

	if (!isElement(parent)) {
		return result;
	}

	for (const [name, value] of Object.entries(parent)) {
		const key = name.toLowerCase();

		if (name === '#text' || key in result) {
			continue;
		}

		const first = Array.isArray(value) ? value[0] : value;

		if (first !== undefined) {
			result[key] = { name, value: first };
		}
	}

	return result;
}

function optionalText(value: XmlValue | undefined): string | undefined {
	const result = text(value);

	return result === '' ? undefined : result;
}
