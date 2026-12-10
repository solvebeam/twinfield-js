// Runtime smoke test: imports the build and runs the OAuth and office code against a stub `fetch`.
// Uses web standards only, so it runs unchanged with `node`, `bun` and `deno run`.
import { OAuthClient, StaticAccessTokenProvider, Twinfield } from '../dist/index.js';

const fail = (message) => {
	throw new Error(`Smoke test failed: ${message}`);
};

const oauth = OAuthClient.connect({
	clientId: 'client',
	clientSecret: 'secret',
	redirectUri: 'https://app.example/cb',
});
const { url, codeVerifier } = await oauth.createAuthorizationUrl();
const challenge = new URL(url).searchParams.get('code_challenge');

if (!codeVerifier || !/^[A-Za-z0-9_-]{43}$/.test(challenge ?? '')) {
	fail(`no PKCE challenge in ${url}`);
}

const response = `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>
<SearchResponse xmlns="http://www.twinfield.com/"><SearchResult /><data><TotalRows>1</TotalRows>
<Columns><string>Code</string><string>Naam</string><string>ID</string><string>Land</string><string>Tijdvak</string><string>beginkwartaal</string></Columns>
<Items><ArrayOfString><string>1000</string><string>Example &amp; Co B.V.</string><string>0f8fad5b-d9cb-469f-a165-70867728950e</string><string>NL</string><string>1</string><string>21</string></ArrayOfString></Items>
</data></SearchResponse></soap:Body></soap:Envelope>`;

const twinfield = new Twinfield({
	tokens: new StaticAccessTokenProvider({
		accessToken: 'token',
		expiresAt: Date.now() + 3_600_000,
		clusterUrl: 'https://example.twinfield.com',
		userCode: 'JDOE',
		organisation: { id: '0b6a5f6e-1111-2222-3333-444455556666', code: 'EXAMPLE' },
	}),
	fetch: async (input, init) => {
		const request = new Request(input, init);

		if (request.headers.get('SOAPAction') !== 'http://www.twinfield.com/Search') {
			fail('wrong SOAPAction');
		}

		return new Response(response, { headers: { 'Content-Type': 'text/xml' } });
	},
});

const offices = await twinfield.offices.list();

if (offices.length !== 1 || offices[0].name !== 'Example & Co B.V.') {
	fail(`unexpected offices ${JSON.stringify(offices)}`);
}

const runtime = globalThis.Deno ? 'Deno' : globalThis.Bun ? 'Bun' : 'Node.js';
console.log(`@solvebeam/twinfield smoke test passed on ${runtime}.`);
