import type { AccessTokenProvider, Session } from './auth/access-token-provider.js';
import { FinderQuery, type FinderTransport } from './finder/finder.js';
import type { FinderType } from './finder/finder-type.js';
import { OfficeResource } from './office/office-resource.js';
import type { XmlFragment } from './soap/envelope.js';
import type { RateLimit } from './soap/rate-limit.js';
import { SoapClient, type SoapPayload } from './soap/soap-client.js';

export interface TwinfieldOptions {
	/** Where access tokens come from, e.g. a {@link RefreshTokenProvider}. */
	tokens: AccessTokenProvider;
	/** Defaults to the global `fetch`. Pass one to add logging, retries or a test double. */
	fetch?: typeof fetch | undefined;
}

/**
 * The Twinfield client. Every call asks the token provider for a session, so a long-lived client keeps working
 * when tokens are refreshed.
 *
 * ```ts
 * const twinfield = new Twinfield({ tokens: new RefreshTokenProvider({ oauth, refreshToken }) });
 * const offices = await twinfield.offices.list();
 * ```
 */
export class Twinfield {
	readonly offices: OfficeResource;
	readonly #tokens: AccessTokenProvider;
	readonly #soap: SoapClient;
	readonly #transport: FinderTransport;
	#lastRateLimit: RateLimit | undefined;

	constructor(options: TwinfieldOptions) {
		this.#tokens = options.tokens;
		this.#soap = new SoapClient({
			fetch: options.fetch,
			onRateLimit: (rateLimit) => {
				this.#lastRateLimit = rateLimit;
			},
		});
		this.#transport = {
			call: (service, action, body, signal) => this.call(service, action, body, signal),
			session: (signal) => this.#tokens.getSession(signal),
		};
		this.offices = new OfficeResource(this.#transport);
	}

	/** The rate-limit headers of the last response that had them. */
	get lastRateLimit(): RateLimit | undefined {
		return this.#lastRateLimit;
	}

	/** The current session: access token, cluster URL, user code and organisation. */
	session(signal?: AbortSignal): Promise<Session> {
		return this.#tokens.getSession(signal);
	}

	/** A Finder search of any type, for what has no resource yet. */
	finder(type: FinderType): FinderQuery {
		return new FinderQuery(this.#transport, type);
	}

	/**
	 * Calls a SOAP web service of the cluster, e.g. `call('finder', 'http://www.twinfield.com/Search', body)`.
	 * Low level: prefer the resources.
	 */
	async call(service: string, action: string, body: XmlFragment, signal?: AbortSignal): Promise<SoapPayload> {
		const session = await this.#tokens.getSession(signal);

		return this.#soap.send({
			url: `${session.clusterUrl}/webservices/${service}.asmx`,
			action,
			body,
			header: { accessToken: session.accessToken },
			signal,
		});
	}
}
