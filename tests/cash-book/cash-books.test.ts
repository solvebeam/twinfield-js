import alreadyExists from '@solvebeam/twinfield-fixtures/soap/cashbook-fault-already-exists.xml?raw';
import mayNotBeChanged from '@solvebeam/twinfield-fixtures/soap/cashbook-fault-general-ledger-account-may-not-be-changed.xml?raw';
import notFound from '@solvebeam/twinfield-fixtures/soap/cashbook-fault-not-found.xml?raw';
import getResponse from '@solvebeam/twinfield-fixtures/soap/cashbook-get.xml?raw';
import getDefault from '@solvebeam/twinfield-fixtures/soap/cashbook-get-default.xml?raw';
import missingName from '@solvebeam/twinfield-fixtures/soap/cashbook-get-missing-name.xml?raw';
import processResponse from '@solvebeam/twinfield-fixtures/soap/cashbook-process.xml?raw';
import finderCashBooks from '@solvebeam/twinfield-fixtures/soap/finder-cash-books.xml?raw';
import { describe, expect, it } from 'vitest';
import {
	CashBookAlreadyExistsError,
	CashBookNotFoundError,
	CashBookServiceFaultCode,
	Twinfield,
} from '../../src/index.js';
import { mockFetch, organisation, staticTokens, xmlResponse } from '../helpers.js';

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);

	return { cashBooks: new Twinfield({ tokens: staticTokens(), fetch }).company('1000').cashBooks, requests };
}

/** The `<Query>` or `<Command>` element of the request. */
function message(body: string | undefined): string {
	return /<s:Body>(.*)<\/s:Body>/.exec(body ?? '')?.[1] ?? '';
}

const company = { organisation, code: '1000' };
const kas = { company, code: 'KAS', name: 'Kas', shortName: 'Kas', generalLedgerAccount: '1000' };

describe('cashBooks', () => {
	it('searches cash books without bank books', async () => {
		const { cashBooks, requests } = client(xmlResponse(finderCashBooks));

		const page = await cashBooks.search().get();

		expect(page.items[0]).toMatchObject({ company });
		expect(requests[0]?.body).toContain('<type>BNK</type>');
		expect(requests[0]?.body).toContain('<string>banktype</string><string>1</string>');
	});

	it('reads a cash book', async () => {
		const { cashBooks, requests } = client(xmlResponse(getResponse));

		expect(await cashBooks.get('KAS')).toEqual(kas);
		expect(requests[0]?.url).toContain('/webservices/CashBookService.svc');
		expect(message(requests[0]?.body)).toContain('i:type="a:GetCashBook"><a:Code>KAS</a:Code></Query>');
		expect(await client(xmlResponse(getDefault)).cashBooks.get('KAS')).toEqual({
			...kas,
			shortName: null,
			generalLedgerAccount: null,
		});
		await expect(client(xmlResponse(missingName)).cashBooks.get('KAS')).rejects.toThrow(
			'GetCashBookResult/Name is missing.',
		);
	});

	it('throws CashBookNotFoundError, and find() gives undefined', async () => {
		await expect(client(xmlResponse(notFound, { status: 500 })).cashBooks.get('NOPE')).rejects.toThrow(
			new CashBookNotFoundError('NOPE', 'Code NOPE bestaat niet.'),
		);
		expect(await client(xmlResponse(notFound, { status: 500 })).cashBooks.find('NOPE')).toBeUndefined();
		expect(await client(xmlResponse(getResponse)).cashBooks.find('KAS')).toEqual(kas);
	});

	it('creates a cash book and reads it', async () => {
		const { cashBooks, requests } = client(xmlResponse(processResponse), xmlResponse(getResponse));

		expect(
			await cashBooks.create({ code: 'KAS', name: 'Kas', shortName: 'Kas', generalLedgerAccount: '1000' }),
		).toEqual(kas);
		expect(message(requests[0]?.body)).toContain(
			'i:type="a:CreateCashBook"><a:Code>KAS</a:Code><a:GeneralLedgerAccount>1000</a:GeneralLedgerAccount>' +
				'<a:Name>Kas</a:Name><a:ShortName>Kas</a:ShortName></Command>',
		);
	});

	it('throws CashBookAlreadyExistsError and checks input', async () => {
		await expect(
			client(xmlResponse(alreadyExists, { status: 500 })).cashBooks.create({ code: 'KAS', name: 'Kas' }),
		).rejects.toThrow(CashBookAlreadyExistsError);

		const { cashBooks, requests } = client();

		await expect(cashBooks.create({ code: 'K A S', name: 'Kas' })).rejects.toThrow(TypeError);
		await expect(cashBooks.create({ code: 'KAS', name: '' })).rejects.toThrow(TypeError);
		await expect(cashBooks.update('KAS', { name: '' })).rejects.toThrow(TypeError);
		await expect(cashBooks.rename('KAS', '')).rejects.toThrow(TypeError);
		expect(requests).toHaveLength(0);
	});

	it('updates only what changed', async () => {
		const { cashBooks, requests } = client(
			xmlResponse(getResponse),
			xmlResponse(processResponse),
			xmlResponse(processResponse),
			xmlResponse(processResponse),
			xmlResponse(getDefault),
		);

		await cashBooks.update('KAS', { name: 'Kas winkel', shortName: null, generalLedgerAccount: null });

		expect(message(requests[1]?.body)).toContain('<a:Name>Kas winkel</a:Name>');
		expect(message(requests[2]?.body)).toContain(
			'i:type="a:ChangeCashBookShortName"><a:Code>KAS</a:Code><a:ShortName i:nil="true"/></Command>',
		);
		expect(message(requests[3]?.body)).toContain(
			'i:type="a:ChangeCashBookGeneralLedgerAccount"><a:Code>KAS</a:Code><a:GeneralLedgerAccount i:nil="true"/>',
		);

		const unchanged = client(xmlResponse(getResponse));

		expect(await unchanged.cashBooks.update('KAS', { name: 'Kas', shortName: 'Kas' })).toEqual(kas);
		expect(unchanged.requests).toHaveLength(1);
	});

	it('passes other faults on', async () => {
		await expect(
			client(xmlResponse(mayNotBeChanged, { status: 500 })).cashBooks.changeGeneralLedgerAccount('KAS', '1010'),
		).rejects.toMatchObject({ errorCode: CashBookServiceFaultCode.GeneralLedgerAccountMayNotBeChanged });
	});
});
