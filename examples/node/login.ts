/**
 * Logs in with Twinfield in the browser and prints the refresh token.
 *
 *   npm run login
 */
import { createServer } from 'node:http';
import { oauthClient } from './shared.ts';

const oauth = oauthClient();
const redirectUri = new URL(oauth.redirectUri);
const { url, state, codeVerifier } = await oauth.createAuthorizationUrl();

const server = createServer(async (request, response) => {
	const callback = new URL(request.url ?? '/', redirectUri);

	if (callback.pathname !== redirectUri.pathname) {
		response.writeHead(404).end();
		return;
	}

	try {
		const error = callback.searchParams.get('error');

		if (error) {
			throw new Error(`Login failed: ${callback.searchParams.get('error_description') ?? error}`);
		}

		if (callback.searchParams.get('state') !== state) {
			throw new Error('The state does not match: start again.');
		}

		const tokens = await oauth.exchangeCode(callback.searchParams.get('code') ?? '', { codeVerifier });
		const validation = await oauth.validateAccessToken(tokens.accessToken);

		console.log(`Logged in as ${validation.userCode} in ${validation.organisation.code} (${validation.clusterUrl}).`);
		console.log(`\nTWINFIELD_REFRESH_TOKEN=${tokens.refreshToken ?? '(none: request the offline_access scope)'}`);
		response.writeHead(200, { 'Content-Type': 'text/plain' }).end('Logged in, you can close this window.');
	} catch (error) {
		console.error(error);
		response.writeHead(400, { 'Content-Type': 'text/plain' }).end(String(error));
	} finally {
		server.close();
	}
});

server.listen(Number(redirectUri.port || 80), redirectUri.hostname, () => {
	console.log(`Open this URL to log in:\n\n${url}\n`);
});
