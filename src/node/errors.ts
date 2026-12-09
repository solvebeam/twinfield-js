import { TwinfieldError } from '../errors.js';

/** There is no usable login: not logged in, the file is broken, or the login expired. */
export class CredentialsError extends TwinfieldError {
	override name = 'CredentialsError';

	static notLoggedIn(profile: string): CredentialsError {
		return new CredentialsError(`Not logged in to Twinfield. Log in with: ${loginCommand(profile)}`);
	}
}

export function loginCommand(profile = 'default'): string {
	return profile === 'default' ? 'npx twf login' : `npx twf login --profile=${profile}`;
}
