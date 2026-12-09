import { OAuthClient } from '@solvebeam/twinfield';

export function required(name: string): string {
	const value = process.env[name];

	if (!value) {
		console.error(`Set ${name}, see .env.example.`);
		process.exit(1);
	}

	return value;
}

export function oauthClient(): OAuthClient {
	const options = {
		clientId: required('TWINFIELD_CLIENT_ID'),
		clientSecret: required('TWINFIELD_CLIENT_SECRET'),
		redirectUri: process.env.TWINFIELD_REDIRECT_URI ?? 'http://localhost:3000/callback',
	};

	return process.env.TWINFIELD_LOGIN === 'twinfield' ? new OAuthClient(options) : OAuthClient.connect(options);
}
