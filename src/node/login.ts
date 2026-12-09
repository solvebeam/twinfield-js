/// <reference types="node" />
import { spawn } from 'node:child_process';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createInterface } from 'node:readline/promises';
import type { AccessTokenValidation } from '../auth/access-token-validation.js';
import type { OAuthClient } from '../auth/oauth-client.js';
import { OAuthError } from '../auth/oauth-error.js';
import type { TokenSet } from '../auth/token-set.js';
import { CredentialsError } from './errors.js';

/** The redirect URI of `twf login`, the same as the PHP CLI. */
export const REDIRECT_URI = 'http://localhost:8765/callback';

const TIMEOUT = 300_000;

export interface LoopbackLoginOptions {
	scopes?: readonly string[] | undefined;
	/** Print the URL and ask for the redirected URL instead of listening on localhost, e.g. over SSH. */
	manual?: boolean | undefined;
	/** Open the login in the browser. Default true. */
	openBrowser?: boolean | undefined;
	/** Where progress goes. Defaults to `console.error`, so standard output stays clean. */
	log?: ((line: string) => void) | undefined;
}

export interface LoopbackLoginResult {
	tokens: TokenSet;
	validation: AccessTokenValidation;
}

/**
 * Browser login for the command line: opens the Twinfield login, catches the redirect on the redirect URI of the
 * client (a `localhost` URL) and exchanges the code for tokens.
 */
export async function loopbackLogin(
	oauth: OAuthClient,
	options: LoopbackLoginOptions = {},
): Promise<LoopbackLoginResult> {
	const log = options.log ?? ((line: string) => console.error(line));
	const { url, state, codeVerifier } = await oauth.createAuthorizationUrl({ scopes: options.scopes });
	let query: URLSearchParams;

	if (options.manual) {
		log(`Open the Twinfield login in your browser: ${url}`);
		query = await askForRedirect(oauth.redirectUri, log);
	} else {
		const { redirect } = await listenForRedirect(oauth.redirectUri, log);

		log('Opening the Twinfield login in your browser…');
		log(`If it does not open, visit: ${url}`);

		if (options.openBrowser ?? true) {
			openBrowser(url);
		}

		query = await redirect;
	}

	const error = query.get('error');

	if (error !== null) {
		throw new CredentialsError(`Twinfield returned "${error}": ${query.get('error_description') ?? 'no description'}`);
	}

	if (query.get('state') !== state) {
		throw new CredentialsError('The redirect does not belong to this login. Try again.');
	}

	const code = query.get('code');

	if (code === null || code === '') {
		throw new CredentialsError('The redirect does not contain an authorization code.');
	}

	try {
		const tokens = await oauth.exchangeCode(code, { codeVerifier });

		return { tokens, validation: await oauth.validateAccessToken(tokens.accessToken) };
	} catch (error) {
		if (error instanceof OAuthError) {
			throw new CredentialsError(`Token request failed: ${error.message}`, { cause: error });
		}

		throw error;
	}
}

/** Opens a URL in the default browser; does nothing when that fails. */
export function openBrowser(url: string): void {
	const [command, args] =
		process.platform === 'darwin'
			? ['open', [url]]
			: process.platform === 'win32'
				? ['rundll32', ['url.dll,FileProtocolHandler', url]]
				: ['xdg-open', [url]];

	try {
		spawn(command, args, { detached: true, stdio: 'ignore' })
			.on('error', () => {})
			.unref();
	} catch {
		// The URL is printed as well.
	}
}

/**
 * Listens on the redirect URI. Resolves once it listens, with the query parameters of the redirect to come.
 */
async function listenForRedirect(
	redirectUri: string,
	log: (line: string) => void,
): Promise<{ redirect: Promise<URLSearchParams> }> {
	const target = new URL(redirectUri);
	const port = Number(target.port || 80);
	const servers: Server[] = [];
	let received!: (query: URLSearchParams) => void;
	const redirect = new Promise<URLSearchParams>((resolve) => {
		received = resolve;
	});

	const handle = (request: IncomingMessage, response: ServerResponse): void => {
		const url = new URL(request.url ?? '/', redirectUri);

		if (url.pathname !== target.pathname) {
			response.writeHead(404).end();
			return;
		}

		const html = url.searchParams.has('code')
			? '<h1>Logged in to Twinfield</h1><p>You can close this tab and return to the terminal.</p>'
			: '<h1>Twinfield login failed</h1><p>See the terminal for details.</p>';

		response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' }).end(html);
		received(url.searchParams);
	};

	// Browsers may resolve "localhost" to IPv4 or IPv6, so listen on both.
	let lastError: unknown;

	for (const host of ['127.0.0.1', '::1']) {
		const server = createServer(handle);

		try {
			await new Promise<void>((resolve, reject) => {
				server.once('error', reject).listen(port, host, resolve);
			});
			servers.push(server);
		} catch (error) {
			lastError = error;
		}
	}

	if (servers.length === 0) {
		throw new CredentialsError(
			`Cannot listen on port ${port} (${lastError instanceof Error ? lastError.message : 'unknown'}). Try: npx twf login --manual`,
			{ cause: lastError },
		);
	}

	log(`Waiting for the login on ${redirectUri} (max ${TIMEOUT / 1000} seconds)…`);

	let timer: NodeJS.Timeout | undefined;
	const timeout = new Promise<never>((_, reject) => {
		timer = setTimeout(() => reject(new CredentialsError('Timed out waiting for the login.')), TIMEOUT);
	});

	return {
		redirect: Promise.race([redirect, timeout]).finally(() => {
			clearTimeout(timer);

			for (const server of servers) {
				server.close();
				server.closeAllConnections();
			}
		}),
	};
}

async function askForRedirect(redirectUri: string, log: (line: string) => void): Promise<URLSearchParams> {
	log(`After logging in, your browser goes to ${redirectUri} (the page may not load).`);

	const readline = createInterface({ input: process.stdin, output: process.stderr });

	try {
		const answer = (await readline.question('Paste the full URL from the address bar: ')).trim();

		return URL.canParse(answer) ? new URL(answer).searchParams : new URLSearchParams();
	} finally {
		readline.close();
	}
}
