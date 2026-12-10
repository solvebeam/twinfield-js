// Read-only checks against the live Twinfield API: run with `npm run test:live` after `npx twf login`, or with the
// TWINFIELD_REFRESH_TOKEN variables of the README. TWINFIELD_COMPANY picks the company, else the first office.
// Without a login, the tests are skipped. Nothing here changes data.
import { beforeAll, describe, expect, it } from 'vitest';
import { AccessDeniedError, type OfficeSummary, Twinfield } from '../../src/index.js';
import { CredentialsError, defaultCredentials } from '../../src/node/index.js';

async function liveClient(): Promise<Twinfield | undefined> {
	try {
		return new Twinfield({ tokens: await defaultCredentials() });
	} catch (error) {
		if (error instanceof CredentialsError) {
			return undefined;
		}

		throw error;
	}
}

const twinfield = await liveClient();

describe.skipIf(twinfield === undefined)('live Twinfield API (read only)', () => {
	let offices: OfficeSummary[] = [];
	let code: string | undefined;
	let company: Twinfield;

	beforeAll(async () => {
		const client = twinfield as Twinfield;
		offices = await client.offices.list();
		code = process.env.TWINFIELD_COMPANY ?? offices[0]?.code;
		company = client.company(code ?? '');
	});

	it('lists the offices of the user', () => {
		expect(offices.length).toBeGreaterThan(0);
		expect(offices.every((office) => office.code !== '' && office.companyId !== null)).toBe(true);
	});

	it('reads the current office', async () => {
		const office = await company.offices.current();

		expect(office.code).toBe(code);
	});

	it('lists the periods of the current year', async () => {
		const years = await company.periods.years();

		expect(years.length).toBeGreaterThan(0);
		expect(Array.isArray(await company.periods.list(years.at(-1) as number))).toBe(true);
	});

	it('searches VAT codes and users with the Finder', async () => {
		const vatCodes = await company.vatCodes.search().limit(5).get();
		const users = await company.users.list();

		expect(vatCodes.totalRows).toBeGreaterThanOrEqual(vatCodes.items.length);
		expect(users.length).toBeGreaterThan(0);
	});

	it('reads ledger accounts on the REST API, when the login has its scopes', async (context) => {
		try {
			const page = await company.ledgerAccounts.search().limit(5).get();

			expect(page.items.length).toBeLessThanOrEqual(5);
		} catch (error) {
			if (error instanceof AccessDeniedError) {
				context.skip('The login has no REST API scopes: log in with them to run this test.');
			}

			throw error;
		}
	});
});
