/** Random URL-safe token (base64url, no padding) from `byteLength` random bytes. */
export function randomToken(byteLength = 32): string {
	return base64Url(crypto.getRandomValues(new Uint8Array(byteLength)));
}

/** PKCE S256 code challenge: base64url(SHA-256(verifier)). */
export async function codeChallenge(codeVerifier: string): Promise<string> {
	return base64Url(await sha256(codeVerifier));
}

export async function sha256(value: string): Promise<Uint8Array> {
	return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
}

export function hex(bytes: Uint8Array): string {
	return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function base64Url(bytes: Uint8Array): string {
	let binary = '';

	for (const byte of bytes) {
		binary += String.fromCharCode(byte);
	}

	return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
