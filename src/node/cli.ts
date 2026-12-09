#!/usr/bin/env node
/// <reference types="node" />
import { parseArgs } from 'node:util';
import { TWINFIELD_CONNECT_URL } from '../auth/oauth-client.js';
import { registerConnectClient } from '../auth/registration.js';
import { IDENTITY_SCOPES, Scope } from '../auth/scopes.js';
import { TwinfieldError } from '../errors.js';
import { Twinfield } from '../twinfield.js';
import { CredentialStore, envValue } from './credential-store.js';
import { defaultCredentials } from './credentials.js';
import { CredentialsError, loginCommand } from './errors.js';
import { loopbackLogin, REDIRECT_URI } from './login.js';
import { hasValidAccessToken, oauthClientFor, sessionOf, withTokens } from './profile.js';

const HELP = `Twinfield from the command line: log in once, then use the login in scripts and tests.

Usage: twf <command> [options]

Commands:
  login           Log in with your browser
  status          Show the logins
  token           Print a valid access token, e.g. for curl
  logout          Remove the login
  office list     List the offices: twf office list [pattern] [--limit=n] [--json]

Options:
  --profile=name  The login to use (default: TWINFIELD_PROFILE or "default")
  -h, --help      Show this help

Options of login:
  --manual                     Paste the redirected URL yourself, e.g. over SSH
  --rest                       Also ask for all REST API scopes
  --scopes="a b"               Ask for exactly these scopes
  --client-id, --client-secret Your own Twinfield client instead of twinfield-connect
  --redirect-uri=url           Default: TWINFIELD_REDIRECT_URI or ${REDIRECT_URI}
  --connect-url=url            A twinfield-connect you run yourself

In JavaScript:
  import { defaultCredentials } from '@solvebeam/twinfield/node';
  const twinfield = new Twinfield({ tokens: await defaultCredentials() });

The login is stored in ~/.config/twinfield/credentials.json, the same file as the PHP twinfield-cli.`;

const { values, positionals } = parseArgs({
	allowPositionals: true,
	options: {
		profile: { type: 'string' },
		help: { type: 'boolean', short: 'h' },
		manual: { type: 'boolean' },
		rest: { type: 'boolean' },
		scopes: { type: 'string' },
		'client-id': { type: 'string' },
		'client-secret': { type: 'string' },
		'redirect-uri': { type: 'string' },
		'connect-url': { type: 'string' },
		limit: { type: 'string', short: 'L' },
		json: { type: 'boolean' },
	},
});

const env = process.env;
const store = CredentialStore.default(env);
const profileName = values.profile ?? envValue(env, 'TWINFIELD_PROFILE') ?? 'default';

async function login(): Promise<void> {
	const redirectUri = values['redirect-uri'] ?? envValue(env, 'TWINFIELD_REDIRECT_URI') ?? REDIRECT_URI;
	let clientId = values['client-id'] ?? envValue(env, 'TWINFIELD_CLIENT_ID');
	let clientSecret: string;
	let connectUrl: string | null = null;

	if (clientId !== undefined) {
		clientSecret =
			values['client-secret'] ??
			envValue(env, 'TWINFIELD_CLIENT_SECRET') ??
			fail('Give the secret of your client with --client-secret.');
	} else if (values['client-secret'] !== undefined) {
		fail('Give the ID of your client with --client-id.');
	} else {
		connectUrl = values['connect-url'] ?? envValue(env, 'TWINFIELD_CONNECT_URL') ?? TWINFIELD_CONNECT_URL;

		let client = await store.connectClient(connectUrl);

		if (client === undefined || client.redirectUri !== redirectUri) {
			console.error(`Registering the Twinfield CLI with Twinfield Connect (${connectUrl})…`);

			const registered = await registerConnectClient({
				clientName: 'Twinfield CLI',
				redirectUris: [redirectUri],
				baseUrl: connectUrl,
			});
			client = { ...registered, redirectUri };

			await store.saveConnectClient(connectUrl, client);
		}

		clientId = client.clientId;
		clientSecret = client.clientSecret;
	}

	const oauth = oauthClientFor({ clientId, clientSecret, redirectUri, connectUrl });
	const { tokens, validation } = await loopbackLogin(oauth, { scopes: scopes(), manual: values.manual });

	if (tokens.refreshToken === undefined) {
		fail('Twinfield did not return a refresh token. Request the "offline_access" scope.');
	}

	await store.saveProfile(
		profileName,
		withTokens(
			{
				clientId,
				clientSecret,
				redirectUri,
				connectUrl,
				refreshToken: tokens.refreshToken,
				organisationId: validation.organisation.id,
				organisationCode: validation.organisation.code,
				userCode: validation.userCode,
				clusterUrl: validation.clusterUrl,
			},
			tokens,
			validation,
		),
	);

	console.error(
		[
			'',
			'Logged in to Twinfield.',
			`  Organisation:  ${validation.organisation.code}`,
			`  User:          ${validation.userCode}`,
			`  Profile:       ${profileName}`,
			`  Saved in:      ${store.path}`,
			'',
			'Use it in JavaScript:',
			"  import { defaultCredentials } from '@solvebeam/twinfield/node';",
			'  const twinfield = new Twinfield({ tokens: await defaultCredentials() });',
		].join('\n'),
	);
}

function scopes(): readonly string[] {
	if (values.scopes !== undefined) {
		return values.scopes.split(' ').filter((scope) => scope !== '');
	}

	const rest = Object.values(Scope).filter((scope) => !IDENTITY_SCOPES.includes(scope));

	return values.rest ? [...IDENTITY_SCOPES, ...rest] : IDENTITY_SCOPES;
}

async function status(): Promise<void> {
	const lines: string[] = [];

	if (envValue(env, 'TWINFIELD_REFRESH_TOKEN') !== undefined) {
		lines.push('TWINFIELD_REFRESH_TOKEN is set: defaultCredentials() uses it instead of a profile.', '');
	}

	let profiles = [...(await store.profiles())];

	if (values.profile !== undefined) {
		profiles = profiles.filter(([name]) => name === values.profile);
	}

	if (profiles.length === 0) {
		console.log(lines.join('\n'));
		throw CredentialsError.notLoggedIn(values.profile ?? 'default');
	}

	const current = envValue(env, 'TWINFIELD_PROFILE') ?? 'default';

	for (const [name, profile] of profiles) {
		lines.push(
			`${name}${name === current ? ' (in use)' : ''}`,
			`  Organisation:  ${profile.organisationCode}`,
			`  User:          ${profile.userCode}`,
			`  Cluster:       ${profile.clusterUrl}`,
			`  Client:        ${profile.connectUrl === null ? profile.clientId : `Twinfield Connect (${profile.connectUrl})`}`,
			`  Access token:  ${
				hasValidAccessToken(profile)
					? `valid until ${new Date((profile.expires ?? 0) * 1000).toLocaleString()}`
					: 'expired, refreshed on next use'
			}`,
			'',
		);
	}

	lines.push(`Saved in ${store.path}`);
	console.log(lines.join('\n'));
}

async function token(): Promise<void> {
	if ((await store.profile(profileName)) === undefined) {
		throw CredentialsError.notLoggedIn(profileName);
	}

	console.log(sessionOf(await store.refresh(profileName)).accessToken);
}

async function logout(): Promise<void> {
	console.error(
		(await store.removeProfile(profileName))
			? `Logged out of profile "${profileName}".`
			: `Not logged in with profile "${profileName}".`,
	);
}

async function officeList(pattern = '*'): Promise<void> {
	const twinfield = new Twinfield({
		tokens: await defaultCredentials({ profile: values.profile, env }),
	});
	let search = twinfield.offices.search(pattern);

	if (values.limit !== undefined) {
		search = search.limit(Number(values.limit));
	}

	const offices = values.limit === undefined ? await search.toArray() : (await search.get()).items;

	if (values.json) {
		console.log(JSON.stringify(offices, null, 2));
	} else if (process.stdout.isTTY) {
		console.table(offices.map(({ code, name, country, companyId }) => ({ code, name, country, companyId })));
	} else {
		for (const office of offices) {
			console.log([office.code, office.name, office.country, office.companyId].join('\t'));
		}
	}
}

function fail(message: string): never {
	throw new CredentialsError(message);
}

const [command, ...rest] = positionals;

try {
	if (values.help || command === undefined || command === 'help') {
		console.log(HELP);
	} else if (command === 'login') {
		await login();
	} else if (command === 'status') {
		await status();
	} else if (command === 'token') {
		await token();
	} else if (command === 'logout') {
		await logout();
	} else if ((command === 'office' || command === 'offices') && (rest[0] ?? 'list') === 'list') {
		await officeList(rest[1]);
	} else {
		fail(`Unknown command "${positionals.join(' ')}". See: twf --help`);
	}
} catch (error) {
	console.error(error instanceof TwinfieldError ? error.message : error);

	if (error instanceof CredentialsError && error.message.startsWith('Not logged in')) {
		console.error(`\nRun ${loginCommand(profileName)} first.`);
	}

	process.exitCode = 1;
}
