/// <reference types="node" />
import { chmod, mkdir, open, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { OAuthError } from '../auth/oauth-error.js';
import type { ConnectClient } from '../auth/registration.js';
import { CredentialsError, loginCommand } from './errors.js';
import {
	hasValidAccessToken,
	oauthClientFor,
	type Profile,
	profileFromJson,
	profileToJson,
	withTokens,
} from './profile.js';

export type Env = Readonly<Record<string, string | undefined>>;

/** The value of an environment variable, or `undefined` when it is not set or empty. */
export function envValue(env: Env, name: string): string | undefined {
	const value = env[name];

	return value === undefined || value === '' ? undefined : value;
}

interface CredentialsFile {
	connect_clients?: Record<string, unknown>;
	profiles?: Record<string, unknown>;
	[key: string]: unknown;
}

/** A twinfield-connect client registered by this machine, with the redirect URI it was registered for. */
export interface RegisteredConnectClient extends ConnectClient {
	redirectUri: string;
}

const LOCK_TIMEOUT = 10_000;
/** A lock older than this is left behind by a process that died. */
const STALE_LOCK = 30_000;

/**
 * The credentials file of `twf login`, `~/.config/twinfield/credentials.json` by default:
 *
 * ```json
 * {
 *   "connect_clients": { "https://connect.twinfield.solvebeam.com": { "client_id": "…", … } },
 *   "profiles": { "default": { "client_id": "…", "refresh_token": "…", "access_token": "…", … } }
 * }
 * ```
 *
 * The same file and format as the PHP `twinfield-cli`. Only you can read it (0600). Writes hold a lock file
 * (`credentials.json.lock`), so two Node.js processes that refresh at the same time do not overwrite each
 * other's refresh token.
 */
export class CredentialStore {
	readonly path: string;

	constructor(path: string) {
		this.path = path;
	}

	/**
	 * `$TWINFIELD_CONFIG_DIR/credentials.json`, else `$XDG_CONFIG_HOME/twinfield/credentials.json`, else
	 * `~/.config/twinfield/credentials.json`.
	 */
	static default(env: Env = process.env): CredentialStore {
		const directory =
			envValue(env, 'TWINFIELD_CONFIG_DIR') ??
			join(envValue(env, 'XDG_CONFIG_HOME') ?? join(homedir(), '.config'), 'twinfield');

		return new CredentialStore(join(directory, 'credentials.json'));
	}

	async profile(name: string): Promise<Profile | undefined> {
		const profile = (await this.#read()).profiles?.[name];

		return isObject(profile) ? profileFromJson(profile) : undefined;
	}

	async profiles(): Promise<Map<string, Profile>> {
		const profiles = new Map<string, Profile>();

		for (const [name, profile] of Object.entries((await this.#read()).profiles ?? {})) {
			if (isObject(profile)) {
				profiles.set(name, profileFromJson(profile));
			}
		}

		return profiles;
	}

	async saveProfile(name: string, profile: Profile): Promise<void> {
		await this.#update((data) => {
			data.profiles = { ...data.profiles, [name]: profileToJson(profile) };
		});
	}

	/** Returns whether there was a profile to remove. */
	async removeProfile(name: string): Promise<boolean> {
		if ((await this.#read()).profiles?.[name] === undefined) {
			return false;
		}

		let removed = false;

		await this.#update((data) => {
			removed = data.profiles?.[name] !== undefined;
			delete data.profiles?.[name];
		});

		return removed;
	}

	async connectClient(connectUrl: string): Promise<RegisteredConnectClient | undefined> {
		const client = (await this.#read()).connect_clients?.[connectUrl];

		if (
			!isObject(client) ||
			typeof client.client_id !== 'string' ||
			typeof client.client_secret !== 'string' ||
			typeof client.redirect_uri !== 'string'
		) {
			return undefined;
		}

		return { clientId: client.client_id, clientSecret: client.client_secret, redirectUri: client.redirect_uri };
	}

	async saveConnectClient(connectUrl: string, client: RegisteredConnectClient): Promise<void> {
		await this.#update((data) => {
			data.connect_clients = {
				...data.connect_clients,
				[connectUrl]: {
					client_id: client.clientId,
					client_secret: client.clientSecret,
					redirect_uri: client.redirectUri,
				},
			};
		});
	}

	/**
	 * Gets a new access token for a profile and stores it, with the new refresh token. When another process
	 * refreshed the profile in the meantime, its access token is used, unless it is `rejectedAccessToken`: one that
	 * Twinfield refused before it expired.
	 */
	async refresh(name: string, fetch?: typeof globalThis.fetch, rejectedAccessToken?: string): Promise<Profile> {
		let profile: Profile | undefined;

		await this.#update(async (data) => {
			const stored = data.profiles?.[name];

			if (!isObject(stored)) {
				throw CredentialsError.notLoggedIn(name);
			}

			profile = profileFromJson(stored);

			// Another process may have refreshed it in the meantime; not when Twinfield refused this access token.
			if (hasValidAccessToken(profile) && profile.accessToken !== rejectedAccessToken) {
				return;
			}

			const oauth = oauthClientFor(profile, fetch);

			try {
				const tokens = await oauth.refresh(profile.refreshToken);
				profile = withTokens(profile, tokens, await oauth.validateAccessToken(tokens.accessToken));
			} catch (error) {
				if (error instanceof OAuthError && error.error === 'invalid_grant') {
					throw new CredentialsError(
						`The Twinfield login has expired or was revoked (${error.message}). Log in again with: ${loginCommand(name)}`,
						{ cause: error },
					);
				}

				if (error instanceof OAuthError) {
					// E.g. a 403 page of Cloudflare in front of login.twinfield.com: the login itself may be fine.
					throw new CredentialsError(`Refreshing the Twinfield login failed: ${error.message}.`, { cause: error });
				}

				throw error;
			}

			data.profiles = { ...data.profiles, [name]: profileToJson(profile) };
		});

		return profile as Profile;
	}

	async #read(): Promise<CredentialsFile> {
		let json: string;

		try {
			json = await readFile(this.path, 'utf8');
		} catch (error) {
			if (isNotFound(error)) {
				return {};
			}

			throw error;
		}

		return this.#decode(json);
	}

	/** Reads, changes and writes the file under the lock. When the change throws, the file stays as it was. */
	async #update(change: (data: CredentialsFile) => void | Promise<void>): Promise<void> {
		await mkdir(dirname(this.path), { recursive: true, mode: 0o700 });

		const unlock = await this.#lock();

		try {
			const data = await this.#read();

			await change(data);

			// In place, not through a renamed temporary file: the PHP CLI locks the file itself.
			await writeFile(this.path, `${JSON.stringify(data, null, 4)}\n`, { mode: 0o600 });
			await chmod(this.path, 0o600);
		} finally {
			await unlock();
		}
	}

	async #lock(): Promise<() => Promise<void>> {
		const lockPath = `${this.path}.lock`;
		const deadline = Date.now() + LOCK_TIMEOUT;

		for (;;) {
			try {
				const handle = await open(lockPath, 'wx', 0o600);
				await handle.close();

				return () => rm(lockPath, { force: true });
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
					throw error;
				}
			}

			const lock = await stat(lockPath).catch(() => undefined);

			if (lock !== undefined && Date.now() - lock.mtimeMs > STALE_LOCK) {
				await rm(lockPath, { force: true });
				continue;
			}

			if (Date.now() > deadline) {
				throw new CredentialsError(`Cannot lock ${this.path}: remove ${lockPath} when no other process uses it.`);
			}

			await new Promise((resolve) => setTimeout(resolve, 50));
		}
	}

	#decode(json: string): CredentialsFile {
		if (json.trim() === '') {
			return {};
		}

		let data: unknown;

		try {
			data = JSON.parse(json);
		} catch (error) {
			throw new CredentialsError(`${this.path} is not valid JSON.`, { cause: error });
		}

		if (!isObject(data)) {
			throw new CredentialsError(`${this.path} is not a JSON object.`);
		}

		// PHP writes an empty map as [].
		for (const key of ['profiles', 'connect_clients'] as const) {
			if (Array.isArray(data[key])) {
				data[key] = {};
			}
		}

		return data as CredentialsFile;
	}
}

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNotFound(error: unknown): boolean {
	return (error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT';
}
