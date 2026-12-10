import finderUsers from '@solvebeam/twinfield-fixtures/soap/finder-users.xml?raw';
import activate from '@solvebeam/twinfield-fixtures/soap/user-activate.xml?raw';
import deleted from '@solvebeam/twinfield-fixtures/soap/user-delete.xml?raw';
import deleteHidden from '@solvebeam/twinfield-fixtures/soap/user-delete-hidden.xml?raw';
import read from '@solvebeam/twinfield-fixtures/soap/user-read.xml?raw';
import readAllCompanies from '@solvebeam/twinfield-fixtures/soap/user-read-all-companies.xml?raw';
import notFound from '@solvebeam/twinfield-fixtures/soap/user-read-not-found.xml?raw';
import save from '@solvebeam/twinfield-fixtures/soap/user-save.xml?raw';
import saveError from '@solvebeam/twinfield-fixtures/soap/user-save-error.xml?raw';
import { describe, expect, it } from 'vitest';
import {
	CompanyError,
	isUserDisabledAt,
	ProcessXmlError,
	Twinfield,
	UnexpectedResponseError,
	UserAlreadyExistsError,
	type UserInput,
	UserNotFoundError,
	userHasAccessTo,
	userInput,
} from '../../src/index.js';
import { mockFetch, organisation, processXmlRequest, staticTokens, xmlResponse } from '../helpers.js';

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);
	const twinfield = new Twinfield({ tokens: staticTokens(), fetch });

	return { users: twinfield.company('1000').users, requests };
}

/** The `<user>` request of a save. */
async function saveRequest(input: UserInput): Promise<string> {
	const { users, requests } = client(xmlResponse(save), xmlResponse(read));

	await users.save(input);

	return processXmlRequest(requests[0]?.body);
}

/** XML as it is escaped in the SOAP response. */
function escaped(xml: string): string {
	return xml.replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

const READ_JDOE = '<read><type>user</type><code>JDOE</code></read>';

const JDOE: UserInput = { code: 'JDOE', name: 'John Doe' };

describe('users', () => {
	it('searches users with the Finder', async () => {
		const { users, requests } = client(xmlResponse(finderUsers));

		const page = await users.search('J*').inCode().withMutualCompanies().withoutAccessRules().get();

		expect(requests[0]?.body).toContain('<type>USR</type>');
		expect(requests[0]?.body).toContain('<pattern>J*</pattern>');
		expect(requests[0]?.body).toContain('<field>1</field>');
		expect(requests[0]?.body).toMatch(
			/<string>mutualoffices<\/string>\s*<string>1<\/string>[\s\S]*<string>accessrules<\/string>\s*<string>0<\/string>/,
		);
		expect(page).toEqual({
			totalRows: 2,
			items: [
				{ organisation, code: 'ADMIN', name: 'Example Admin' },
				{ organisation, code: 'JDOE', name: 'John Doe' },
			],
		});
	});

	it('lists all users', async () => {
		expect((await client(xmlResponse(finderUsers)).users.list()).map((user) => user.code)).toEqual(['ADMIN', 'JDOE']);
	});

	it('throws on a Finder row that is not a code and a name', async () => {
		const xml = finderUsers.replace('<string>John Doe</string>', '<string>John Doe</string><string>x</string>');

		await expect(client(xmlResponse(xml)).users.list()).rejects.toThrow(
			'Finder user row 1 is not a code and a name: ["JDOE","John Doe","x"].',
		);
	});

	it('reads a user', async () => {
		const { users, requests } = client(xmlResponse(read));

		const user = await users.get('JDOE');

		expect(processXmlRequest(requests[0]?.body)).toBe(READ_JDOE);
		expect(user).toEqual({
			organisation,
			code: 'JDOE',
			name: 'John Doe',
			shortName: 'John',
			email: 'john.doe@example.com',
			status: 'active',
			isCurrentUser: false,
			type: 'accountant',
			culture: 'nl-NL',
			role: { code: 'LVL1', name: 'Level 1', shortName: 'Level 1', level: 2 },
			demo: false,
			exchangeQuota: 0,
			fileManagerQuota: 5,
			invitationStatus: 'active',
			accountEmail: 'john.doe@example.com',
			smsLogin: { enabled: true, phoneNumber: '+31612345678' },
			companies: {
				restricted: true,
				companies: [
					{ code: '1000', name: 'Example Holding B.V.', shortName: 'Holding' },
					{ code: '1001', name: 'Example Trading B.V.', shortName: null },
				],
				defaultCompany: { code: '1000', name: 'Example Holding B.V.', shortName: 'Holding' },
				templateCompanyAccess: 'useAndManage',
			},
			account: {
				locked: false,
				lastLogon: '2026-11-06T15:51:35',
				failedLogons: 0,
				singleSignOn: 'disabled',
				passwordExpires: '2027-12-31',
				disabledFrom: '2026-07-01T00:00:00',
				disabledUntil: '2026-08-01T00:00:00',
			},
			time: { authoriser: { code: 'JSMITH', name: 'Jane Smith', shortName: 'Jane' }, weekHours: 32 },
			expenseDefaults: {
				generalLedgerAccount: { code: '8000', name: 'Omzet', shortName: null },
				costCenter: null,
				project: { code: 'P0001', name: 'Website redesign', shortName: 'Website' },
				activity: null,
			},
			federation: null,
			created: '2019-03-12T09:15:00',
			modified: '2026-11-03T13:04:38',
			touched: 141,
			modifiedBy: { code: 'ADMIN', name: 'Example Admin', shortName: 'Admin' },
		});
	});

	it('checks company access and the disabled period', async () => {
		const user = await client(xmlResponse(read)).users.get('JDOE');

		expect(userHasAccessTo(user, '1001')).toBe(true);
		expect(userHasAccessTo(user, '2000')).toBe(false);
		expect(userHasAccessTo(user, { organisation, code: '1001' })).toBe(true);
		expect(
			userHasAccessTo(user, {
				organisation: { id: '7c9e6679-7425-40de-944b-e07fc1f90ae7', code: 'OTHER' },
				code: '1001',
			}),
		).toBe(false);
		expect(isUserDisabledAt(user, '2026-07-15')).toBe(true);
		expect(isUserDisabledAt(user, '2026-08-01')).toBe(false);
		expect(isUserDisabledAt(user, '2026-06-30T23:59:59')).toBe(false);
	});

	it('reads a user with access to all companies and empty settings', async () => {
		const user = await client(xmlResponse(readAllCompanies)).users.get('API');

		expect(user).toMatchObject({
			isCurrentUser: true,
			shortName: null,
			accountEmail: null,
			invitationStatus: 'notInvited',
			smsLogin: { enabled: false, phoneNumber: null },
			companies: { restricted: false, companies: [], defaultCompany: null, templateCompanyAccess: 'none' },
			account: { lastLogon: null, singleSignOn: 'enabled', passwordExpires: null, disabledFrom: null },
			time: { authoriser: null, weekHours: null },
			expenseDefaults: { generalLedgerAccount: null },
		});
		expect(userHasAccessTo(user, '9999')).toBe(true);
		expect(isUserDisabledAt(user, '2026-12-10')).toBe(false);
	});

	it('reads federation and keeps it in userInput', async () => {
		const xml = read.replace(
			'&lt;performance&gt;',
			escaped('<federation><domain>example.com</domain><email>jdoe@example.com</email></federation><performance>'),
		);
		const user = await client(xmlResponse(xml)).users.get('JDOE');

		expect(user.federation).toEqual({ domain: 'example.com', email: 'jdoe@example.com' });
		expect(await saveRequest(userInput(user))).toContain(
			'<federation><domain>example.com</domain><email>jdoe@example.com</email></federation>',
		);
	});

	it('reads the current user from the access token', async () => {
		const { users, requests } = client(xmlResponse(read));

		expect((await users.current()).code).toBe('JDOE');
		expect(processXmlRequest(requests[0]?.body)).toBe(READ_JDOE);
	});

	it('needs a company', async () => {
		const { fetch, requests } = mockFetch();
		const users = new Twinfield({ tokens: staticTokens(), fetch }).users;

		await expect(users.get('JDOE')).rejects.toThrow(CompanyError);
		await expect(users.current()).rejects.toThrow('any company works');
		await expect(users.save(JDOE)).rejects.toThrow(CompanyError);
		expect(() => users.search()).toThrow(CompanyError);
		expect(requests).toHaveLength(0);
	});

	it('throws not found, and finds undefined', async () => {
		const error = await client(xmlResponse(notFound))
			.users.get('NOPE')
			.catch((error: unknown) => error);

		expect(error).toBeInstanceOf(UserNotFoundError);
		expect(error).toMatchObject({
			userCode: 'NOPE',
			reason: 'Gebruiker NOPE bestaat niet.',
			message: 'User NOPE not found: Gebruiker NOPE bestaat niet.',
		});
		expect((error as Error).cause).toBeInstanceOf(ProcessXmlError);
		expect(await client(xmlResponse(notFound)).users.find('NOPE')).toBeUndefined();
		expect((await client(xmlResponse(read)).users.find('JDOE'))?.code).toBe('JDOE');
		await expect(client(xmlResponse(saveError)).users.find('JDOE')).rejects.toBeInstanceOf(ProcessXmlError);
	});

	it.each([
		['an unknown status', 'status="active" result', 'status="archived" result', 'user/@status is "archived"'],
		['an unknown type', '>accountant</type>', '>admin</type>', 'user/type is "admin"'],
		['an unknown culture', '>nl-NL</culture>', '>nl-BE</culture>', 'user/culture is "nl-BE"'],
		['an empty email', '<email>john.doe@example.com</email>', '<email></email>', 'user/email is empty'],
		['a role without code', 'level="2">LVL1</role>', 'level="2"></role>', 'user/role is "", expected a role code'],
		['a role without name', 'name="Level 1" shortname="Level 1"', 'name="" shortname=""', 'a role with a name'],
		[
			'an unknown invitation',
			'>Active</invitationstatus>',
			'>Pending</invitationstatus>',
			'user/invitationstatus is "Pending"',
		],
		[
			'an unknown template access',
			'>useandmanage<',
			'>everything<',
			'user/office/templatecompanyaccess is "everything"',
		],
		['an invalid sso', '<sso>0</sso>', '<sso>yes</sso>', 'user/account/sso is "yes"'],
		[
			'an invalid last logon',
			'lastlogon="20261106155135"',
			'lastlogon="2026-11-06"',
			'user/account/@lastlogon is "2026-11-06"',
		],
		[
			'enabled before disabled',
			'<to>20260801000000</to>',
			'<to>20260601000000</to>',
			'disabled until 2026-06-01T00:00:00',
		],
		['week hours', '<weekhours>32<', '<weekhours>200<', 'week hours must be 0 to 168, 200 given'],
		['an invalid sms service', 'price="0">1</service>', 'price="0">on</service>', 'a number (0 is disabled)'],
		['a negative quota', '>5</filemanagerquota>', '>-5</filemanagerquota>', 'must have quotas and touched of 0'],
		['no modifier', '<user name="Example Admin" shortname="Admin">ADMIN</user>', '', 'user/user is missing'],
		[
			'another element in offices',
			'<office name="Example Trading B.V." shortname="">1001</office>',
			'<company>1001</company>',
			'user/office/offices contains <company>',
		],
	])('throws on %s', async (_name, search, replace, message) => {
		const xml = read.replace(escaped(search), escaped(replace));

		expect(xml).not.toBe(read);

		const error = await client(xmlResponse(xml))
			.users.get('JDOE')
			.catch((error: unknown) => error);

		expect(error).toBeInstanceOf(UnexpectedResponseError);
		expect((error as Error).message).toContain(message);
	});

	it('round-trips the settings in userInput', async () => {
		const user = await client(xmlResponse(read)).users.get('JDOE');

		expect(await saveRequest(userInput(user))).toBe(
			'<user><code>JDOE</code><name>John Doe</name><shortname>John</shortname><type>accountant</type>' +
				'<culture>nl-NL</culture><email>john.doe@example.com</email><role>LVL1</role>' +
				'<exchangequota>0</exchangequota><filemanagerquota>5</filemanagerquota>' +
				'<smslogin><phonenumber>+31612345678</phonenumber><service>1</service></smslogin>' +
				'<office><default>1000</default><templatecompanyaccess>useandmanage</templatecompanyaccess>' +
				'<offices><office>1000</office><office>1001</office></offices></office>' +
				'<account><sso>0</sso><expire>20271231</expire><disable>' +
				'<from>20260701000000</from><to>20260801000000</to></disable></account>' +
				'<time><authoriser>JSMITH</authoriser><weekhours>32</weekhours></time>' +
				'<expenses><dimension1>8000</dimension1><dimension2/>' +
				'<dimension3>P0001</dimension3><dimension4/></expenses></user>',
		);
	});

	it('leaves out the company list and expiry of an unrestricted single sign-on user', async () => {
		const body = await saveRequest(userInput(await client(xmlResponse(readAllCompanies)).users.get('API')));

		expect(body).toContain('<office><default/><templatecompanyaccess>nouse</templatecompanyaccess></office>');
		expect(body).toContain('<account><sso>1</sso><disable><from/><to/></disable></account>');
		expect(body).toContain('<shortname/>');
	});

	it('keeps demo for a client of an accountant', async () => {
		const xml = read.replace('&gt;accountant&lt;', '&gt;accountantcustomer&lt;');
		const user = await client(xmlResponse(xml)).users.get('JDOE');

		expect(user.type).toBe('accountantCustomer');
		expect(await saveRequest(userInput(user))).toContain('<type>accountantcustomer</type><demo>false</demo>');
	});

	it('saves and reads back', async () => {
		const { users, requests } = client(xmlResponse(save), xmlResponse(read));

		const user = await users.save({ ...JDOE, email: 'john.doe@example.com', role: 'LVL1' });

		expect(user.time.weekHours).toBe(32);
		expect(requests).toHaveLength(2);
		expect(processXmlRequest(requests[0]?.body)).toBe(
			'<user><code>JDOE</code><name>John Doe</name><email>john.doe@example.com</email><role>LVL1</role></user>',
		);
		expect(processXmlRequest(requests[1]?.body)).toBe(READ_JDOE);
	});

	it('throws the refusal of Twinfield', async () => {
		const error = await client(xmlResponse(saveError))
			.users.save({ ...JDOE, role: 'XXX' })
			.catch((error: unknown) => error);

		expect(error).toBeInstanceOf(ProcessXmlError);
		expect((error as ProcessXmlError).result.errors()).toMatchObject([
			{ path: 'user/role', text: 'Rol XXX bestaat niet.' },
		]);
	});

	it('creates after checking the code is free', async () => {
		const { users, requests } = client(xmlResponse(notFound), xmlResponse(save), xmlResponse(read));

		expect((await users.create(JDOE)).code).toBe('JDOE');
		expect(requests).toHaveLength(3);
		expect(processXmlRequest(requests[1]?.body)).toBe('<user><code>JDOE</code><name>John Doe</name></user>');
	});

	it('does not create an existing user', async () => {
		const { users, requests } = client(xmlResponse(read));

		await expect(users.create({ ...JDOE, name: 'Other' })).rejects.toThrow(new UserAlreadyExistsError('JDOE'));
		expect(requests).toHaveLength(1);
	});

	it('updates a user with its settings and the changes', async () => {
		const { users, requests } = client(xmlResponse(read), xmlResponse(save), xmlResponse(read));

		await users.update('JDOE', {
			weekHours: 36,
			grantAccessTo: ['1002', '1000'],
			revokeAccessTo: [{ organisation, code: '1001' }],
			expenseDefaults: { costCenter: 'KPL1' },
		});

		const body = processXmlRequest(requests[1]?.body);

		expect(body).toContain('<offices><office>1000</office><office>1002</office></offices>');
		expect(body).toContain('<weekhours>36</weekhours>');
		expect(body).toContain(
			'<expenses><dimension1>8000</dimension1><dimension2>KPL1</dimension2><dimension3>P0001</dimension3><dimension4/></expenses>',
		);
	});

	it('updates a field and keeps the rest', async () => {
		const { users, requests } = client(xmlResponse(read), xmlResponse(save), xmlResponse(read));

		await users.update('JDOE', { shortName: null, smsLogin: { phoneNumber: '' } });

		const body = processXmlRequest(requests[1]?.body);

		expect(body).toContain('<name>John Doe</name><shortname/>');
		expect(body).toContain('<smslogin><phonenumber/><service>1</service></smslogin>');
		expect(body).toContain('<offices><office>1000</office><office>1001</office></offices>');
	});

	it('refuses to grant access to a user with access to all companies', async () => {
		const { users, requests } = client(xmlResponse(readAllCompanies));

		await expect(users.update('API', { grantAccessTo: ['1000'] })).rejects.toThrow('who has access to all companies');
		expect(requests).toHaveLength(1);
	});

	it('does not update a missing user', async () => {
		const { users, requests } = client(xmlResponse(notFound));

		await expect(users.update('NOPE', { name: 'Nobody' })).rejects.toBeInstanceOf(UserNotFoundError);
		expect(requests).toHaveLength(1);
	});

	it('deletes with a reason', async () => {
		const { users, requests } = client(xmlResponse(deleted));

		expect(await users.delete('JDOE', { reason: 'noLongerOperative', comment: 'Left the company' })).toBe('deleted');
		expect(processXmlRequest(requests[0]?.body)).toBe(
			'<user status="deleted"><code>JDOE</code><deletereason><code>nolongeroperative</code>' +
				'<comment>Left the company</comment></deletereason></user>',
		);
	});

	it('hides a user in use', async () => {
		const { users, requests } = client(xmlResponse(deleteHidden), xmlResponse(deleteHidden));

		expect(await users.delete('JDOE')).toBe('hidden');
		expect(processXmlRequest(requests[0]?.body)).toBe('<user status="deleted"><code>JDOE</code></user>');

		await users.delete('JDOE', { reason: 'subscriptionChange', comment: '' });

		expect(processXmlRequest(requests[1]?.body)).toBe(
			'<user status="deleted"><code>JDOE</code><deletereason><code>changetwfsubscription</code></deletereason></user>',
		);
	});

	it('throws on delete: a comment without reason, not found, still active', async () => {
		await expect(client().users.delete('JDOE', { comment: 'Why' })).rejects.toThrow(
			new TypeError('A delete comment needs a reason.'),
		);
		await expect(client(xmlResponse(notFound)).users.delete('NOPE')).rejects.toBeInstanceOf(UserNotFoundError);
		await expect(client(xmlResponse(activate)).users.delete('JDOE')).rejects.toThrow(
			new UnexpectedResponseError('User JDOE is still active after deleting it.'),
		);
		await expect(client().users.delete('JDOE', { reason: 'product', comment: 'x'.repeat(1001) })).rejects.toThrow(
			'Delete comment must be at most 1000 characters',
		);
	});

	it('activates', async () => {
		const { users, requests } = client(xmlResponse(activate));

		await users.activate('JDOE');

		expect(processXmlRequest(requests[0]?.body)).toBe('<user status="active"><code>JDOE</code></user>');
	});
});

describe('user input', () => {
	it('sends only what is set', async () => {
		expect(await saveRequest(JDOE)).toBe('<user><code>JDOE</code><name>John Doe</name></user>');
	});

	it('writes all settings in the documented order', async () => {
		expect(
			await saveRequest({
				code: 'JDOE',
				name: 'John Doe',
				federation: { domain: 'example.com', email: 'jdoe@example.com' },
				expenseDefaults: { generalLedgerAccount: '8000', activity: 'A001' },
				weekHours: 32,
				timeAuthoriser: 'JSMITH',
				disabled: { from: '2026-07-01T08:00:00', until: '2026-08-01' },
				passwordExpires: '2027-12-31',
				singleSignOn: 'disabled',
				templateCompanyAccess: 'companyCreationOnly',
				companies: ['1000', { organisation, code: '1001' }, '1000'],
				defaultCompany: '1000',
				smsLogin: { phoneNumber: '+31612345678' },
				invite: true,
				fileManagerQuota: 20,
				exchangeQuota: 1,
				role: 'LVL2',
				email: 'john.doe@example.com',
				culture: 'en-GB',
				password: 's3cret!',
				demo: false,
				acceptExtraCost: true,
				type: 'regular',
				shortName: 'John',
			}),
		).toBe(
			'<user><code>JDOE</code><name>John Doe</name><shortname>John</shortname><type>regular</type>' +
				'<acceptextracost>true</acceptextracost><demo>false</demo><password>s3cret!</password>' +
				'<culture>en-GB</culture><email>john.doe@example.com</email><role>LVL2</role>' +
				'<exchangequota>1</exchangequota><filemanagerquota>20</filemanagerquota>' +
				'<invitationstatus>Invited</invitationstatus>' +
				'<smslogin><phonenumber>+31612345678</phonenumber><service>1</service></smslogin>' +
				'<office><default>1000</default><templatecompanyaccess>useonlyforcompanycreation</templatecompanyaccess>' +
				'<offices><office>1000</office><office>1001</office></offices></office>' +
				'<account><sso>0</sso><expire>20271231</expire><disable>' +
				'<from>20260701080000</from><to>20260801000000</to></disable></account>' +
				'<time><authoriser>JSMITH</authoriser><weekhours>32</weekhours></time>' +
				'<expenses><dimension1>8000</dimension1><dimension4>A001</dimension4></expenses>' +
				'<federation><domain>example.com</domain><email>jdoe@example.com</email></federation></user>',
		);
	});

	it('sends null as empty elements', async () => {
		expect(
			await saveRequest({
				...JDOE,
				shortName: '',
				defaultCompany: null,
				timeAuthoriser: null,
				weekHours: null,
				smsLogin: { phoneNumber: null, enabled: false },
				expenseDefaults: { project: null, activity: '' },
				disabled: null,
				passwordExpires: null,
			}),
		).toBe(
			'<user><code>JDOE</code><name>John Doe</name><shortname/>' +
				'<smslogin><phonenumber/><service>0</service></smslogin><office><default/></office>' +
				'<account><expire/><disable><from/><to/></disable></account><time><authoriser/><weekhours/></time>' +
				'<expenses><dimension3/><dimension4/></expenses></user>',
		);
	});

	it('disables without end, and allows demo for a client of an accountant', async () => {
		expect(await saveRequest({ ...JDOE, disabled: { from: '2026-07-01' } })).toContain(
			'<disable><from>20260701000000</from><to/></disable>',
		);
		expect(await saveRequest({ ...JDOE, type: 'accountantCustomer', demo: true })).toContain(
			'<type>accountantcustomer</type><demo>true</demo>',
		);
	});

	it.each<[string, UserInput, ErrorConstructor, string]>([
		['a lower case code', { ...JDOE, code: 'jdoe' }, TypeError, '"jdoe" is not a code'],
		['an empty name', { ...JDOE, name: '' }, TypeError, 'User name must not be empty.'],
		['a long name', { ...JDOE, name: 'x'.repeat(41) }, TypeError, 'at most 40 characters'],
		['a long short name', { ...JDOE, shortName: 'x'.repeat(21) }, TypeError, 'at most 20 characters'],
		['an invalid email', { ...JDOE, email: 'john.doe' }, TypeError, '"john.doe" is not an email address.'],
		[
			'a quoted email',
			{ ...JDOE, email: '"John Doe"@example.com' },
			TypeError,
			'""John Doe"@example.com" is not an email address.',
		],
		[
			'an invalid federation email',
			{ ...JDOE, federation: { domain: 'example.com', email: 'john.doe@' } },
			TypeError,
			'"john.doe@" is not an email address.',
		],
		[
			'an empty federation domain',
			{ ...JDOE, federation: { domain: '', email: 'jdoe@example.com' } },
			TypeError,
			'Federation domain must not be empty.',
		],
		['an empty password', { ...JDOE, password: '' }, TypeError, 'Password must not be empty.'],
		[
			'a negative quota',
			{ ...JDOE, fileManagerQuota: -1 },
			RangeError,
			'File Manager quota must be a whole number of 0 or more',
		],
		[
			'too many week hours',
			{ ...JDOE, weekHours: 169 },
			RangeError,
			'Week hours must be a whole number from 0 to 168, 169 given.',
		],
		['no companies', { ...JDOE, companies: [] }, TypeError, 'Give at least one company.'],
		['an empty company', { ...JDOE, defaultCompany: '' }, TypeError, 'Company code must not be empty.'],
		[
			'enabled before disabled',
			{ ...JDOE, disabled: { from: '2026-08-01', until: '2026-07-01' } },
			TypeError,
			'disabled until after 2026-08-01T00:00:00',
		],
		['an invalid role', { ...JDOE, role: 'lvl1' }, TypeError, '"lvl1" is not a code'],
		[
			'invite without culture and role',
			{ ...JDOE, role: 'LVL1', invite: true },
			TypeError,
			'Inviting user JDOE needs culture and role.',
		],
		[
			'demo for a regular user',
			{ ...JDOE, type: 'regular', demo: true },
			TypeError,
			'demo is only for accountantCustomer users',
		],
		[
			'a password expiry with single sign-on',
			{ ...JDOE, singleSignOn: 'required', passwordExpires: '2027-01-01' },
			TypeError,
			'does not go with single sign-on',
		],
		['an invalid expiry date', { ...JDOE, passwordExpires: '31-12-2027' }, TypeError, 'Password expiry date'],
	])('refuses %s without sending', async (_name, input, ErrorClass, message) => {
		const { users, requests } = client();
		const error = await users.save(input).catch((error: unknown) => error);

		expect(error).toBeInstanceOf(ErrorClass);
		expect((error as Error).message).toContain(message);
		expect(requests).toHaveLength(0);
	});
});
