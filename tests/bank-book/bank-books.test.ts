import alreadyExists from '@solvebeam/twinfield-fixtures/soap/bankbook-fault-already-exists.xml?raw';
import mayNotBeChanged from '@solvebeam/twinfield-fixtures/soap/bankbook-fault-general-ledger-account-may-not-be-changed.xml?raw';
import notFound from '@solvebeam/twinfield-fixtures/soap/bankbook-fault-not-found.xml?raw';
import getResponse from '@solvebeam/twinfield-fixtures/soap/bankbook-get.xml?raw';
import getDefault from '@solvebeam/twinfield-fixtures/soap/bankbook-get-default.xml?raw';
import invalidSignUpState from '@solvebeam/twinfield-fixtures/soap/bankbook-get-invalid-sign-up-state.xml?raw';
import missingBankAccount from '@solvebeam/twinfield-fixtures/soap/bankbook-get-missing-bank-account.xml?raw';
import processResponse from '@solvebeam/twinfield-fixtures/soap/bankbook-process.xml?raw';
import finderBankBooks from '@solvebeam/twinfield-fixtures/soap/finder-bank-books.xml?raw';
import { describe, expect, it } from 'vitest';
import {
	BankBookAlreadyExistsError,
	BankBookNotFoundError,
	BankBookServiceFaultCode,
	CommandQueryFaultError,
	Twinfield,
	UnexpectedResponseError,
} from '../../src/index.js';
import { mockFetch, organisation, staticTokens, xmlResponse } from '../helpers.js';

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);

	return { bankBooks: new Twinfield({ tokens: staticTokens(), fetch }).company('1000').bankBooks, requests };
}

/** The `<Query>` or `<Command>` element of the request. */
function message(body: string | undefined): string {
	return /<s:Body>(.*)<\/s:Body>/.exec(body ?? '')?.[1] ?? '';
}

const company = { organisation, code: '1000' };

const ing = {
	company,
	code: 'ING',
	name: 'ING 3255112',
	shortName: 'ING',
	generalLedgerAccount: '1100',
	bankAccount: {
		name: 'Example B.V.',
		number: '3255112',
		iban: 'NL45INGB0003255112',
		bic: 'INGBNL2A',
		nbic: null,
		country: 'NL',
		referenceNumber: null,
	},
	automaticBankProcessing: {
		signUpState: 'Active',
		processStatements: true,
		processPayments: true,
		processDirectDebits: false,
	},
};

describe('bankBooks', () => {
	it('searches bank books without cash books', async () => {
		const { bankBooks, requests } = client(xmlResponse(finderBankBooks));

		const page = await bankBooks.search('*').get();

		expect(page.items).toEqual([
			{ company, code: 'ING', name: 'ING 3255112' },
			{ company, code: 'RABO', name: 'Rabobank 123456789' },
		]);
		expect(requests[0]?.body).toContain('<type>BNK</type>');
		expect(requests[0]?.body).toContain('<string>banktype</string><string>0</string>');
	});

	it('reads a bank book', async () => {
		const { bankBooks, requests } = client(xmlResponse(getResponse));

		expect(await bankBooks.get('ING')).toEqual(ing);
		expect(requests[0]?.url).toContain('/webservices/BankBookService.svc');
		expect(message(requests[0]?.body)).toContain('i:type="a:GetBankBook"><a:Code>ING</a:Code></Query>');
	});

	it('reads empty fields as null', async () => {
		const bankBook = await client(xmlResponse(getDefault)).bankBooks.get('BNK');

		expect(bankBook.shortName).toBeNull();
		expect(bankBook.generalLedgerAccount).toBeNull();
		expect(bankBook.bankAccount).toEqual({
			name: 'Bank',
			number: '.',
			iban: null,
			bic: null,
			nbic: null,
			country: null,
			referenceNumber: null,
		});
		expect(bankBook.automaticBankProcessing.signUpState).toBe('Inactive');
	});

	it('refuses an unexpected result', async () => {
		await expect(client(xmlResponse(invalidSignUpState)).bankBooks.get('BNK')).rejects.toThrow(UnexpectedResponseError);
		await expect(client(xmlResponse(missingBankAccount)).bankBooks.get('BNK')).rejects.toThrow(
			'GetBankBookResult/BankAccount is missing.',
		);
	});

	it('throws BankBookNotFoundError, and find() gives undefined', async () => {
		const error = await client(xmlResponse(notFound, { status: 500 }))
			.bankBooks.get('NOPE')
			.catch((caught: unknown) => caught);

		expect(error).toBeInstanceOf(BankBookNotFoundError);
		expect(error).toMatchObject({ bankBookCode: 'NOPE', reason: 'Code NOPE bestaat niet.' });
		expect((error as Error).cause).toBeInstanceOf(CommandQueryFaultError);
		expect(await client(xmlResponse(notFound, { status: 500 })).bankBooks.find('NOPE')).toBeUndefined();
		expect(await client(xmlResponse(getResponse)).bankBooks.find('ING')).toEqual(ing);
	});

	it('creates a bank book and reads it', async () => {
		const { bankBooks, requests } = client(xmlResponse(processResponse), xmlResponse(getResponse));

		const bankBook = await bankBooks.create({
			code: 'ING',
			name: 'ING 3255112',
			shortName: 'ING',
			generalLedgerAccount: '1100',
			bankAccount: { name: 'Example B.V.', iban: 'nl45 ingb 0003 2551 12', bic: 'ingbnl2a', country: 'nl' },
		});

		expect(bankBook).toEqual(ing);
		expect(message(requests[0]?.body)).toContain(
			'i:type="a:CreateBankBook"><a:Code>ING</a:Code>' +
				'<a:BankAccount><a:Bic>INGBNL2A</a:Bic><a:Country>NL</a:Country><a:Iban>NL45INGB0003255112</a:Iban>' +
				'<a:Name>Example B.V.</a:Name><a:Nbic i:nil="true"/><a:Number i:nil="true"/>' +
				'<a:ReferenceNumber i:nil="true"/></a:BankAccount>' +
				'<a:GeneralLedgerAccount>1100</a:GeneralLedgerAccount><a:Name>ING 3255112</a:Name>' +
				'<a:ShortName>ING</a:ShortName></Command>',
		);
	});

	it('leaves empty optional fields out of a new bank book', async () => {
		const { bankBooks, requests } = client(xmlResponse(processResponse), xmlResponse(getDefault));

		await bankBooks.create({ code: 'BNK2', name: 'Bank', shortName: '' });

		expect(message(requests[0]?.body)).toContain(
			'i:type="a:CreateBankBook"><a:Code>BNK2</a:Code><a:Name>Bank</a:Name></Command>',
		);
	});

	it('throws BankBookAlreadyExistsError', async () => {
		const error = await client(xmlResponse(alreadyExists, { status: 500 }))
			.bankBooks.create({ code: 'ING', name: 'ING' })
			.catch((caught: unknown) => caught);

		expect(error).toBeInstanceOf(BankBookAlreadyExistsError);
		expect((error as Error).message).toBe('Bank book ING already exists: Code ING bestaat al.');
	});

	it('checks a new bank book before sending', async () => {
		const { bankBooks, requests } = client();

		await expect(bankBooks.create({ code: 'ing', name: 'ING' })).rejects.toThrow(TypeError);
		await expect(bankBooks.create({ code: 'ING', name: '' })).rejects.toThrow('must not be empty');
		await expect(
			bankBooks.create({ code: 'ING', name: 'ING', bankAccount: { iban: 'NL46INGB0003255112' } }),
		).rejects.toThrow('"NL46INGB0003255112" is not a valid IBAN.');
		await expect(bankBooks.create({ code: 'ING', name: 'ING', bankAccount: { bic: 'ING' } })).rejects.toThrow(
			'"ING" is not a BIC',
		);
		await expect(bankBooks.create({ code: 'ING', name: 'ING', bankAccount: { country: 'NLD' } })).rejects.toThrow(
			'"NLD" is not a country code',
		);
		expect(requests).toHaveLength(0);
	});

	it('updates only what changed', async () => {
		const { bankBooks, requests } = client(
			xmlResponse(getResponse),
			xmlResponse(processResponse),
			xmlResponse(processResponse),
			xmlResponse(getResponse),
		);

		await bankBooks.update('ING', {
			name: 'ING zakelijk',
			shortName: 'ING',
			generalLedgerAccount: '1100',
			bankAccount: { referenceNumber: 'REF', nbic: null },
		});

		expect(requests.map((request) => /i:type="a:(\w+)"/.exec(request.body ?? '')?.[1])).toEqual([
			'GetBankBook',
			'ChangeBankBookName',
			'ChangeBankBookBankAccount',
			'GetBankBook',
		]);
		expect(message(requests[2]?.body)).toContain(
			'<a:BankAccount><a:Bic>INGBNL2A</a:Bic><a:Country>NL</a:Country><a:Iban>NL45INGB0003255112</a:Iban>' +
				'<a:Name>Example B.V.</a:Name><a:Nbic i:nil="true"/><a:Number>3255112</a:Number>' +
				'<a:ReferenceNumber>REF</a:ReferenceNumber></a:BankAccount>',
		);
	});

	it('sends nothing when nothing changed', async () => {
		const { bankBooks, requests } = client(xmlResponse(getResponse));

		expect(
			await bankBooks.update('ING', { name: 'ING 3255112', bankAccount: { iban: 'NL45 INGB 0003 2551 12' } }),
		).toEqual(ing);
		expect(requests).toHaveLength(1);
	});

	it('removes the short name and ledger account with nil', async () => {
		const { bankBooks, requests } = client(
			xmlResponse(getResponse),
			xmlResponse(processResponse),
			xmlResponse(processResponse),
			xmlResponse(getDefault),
		);

		await bankBooks.update('ING', { shortName: null, generalLedgerAccount: '' });

		expect(message(requests[1]?.body)).toContain(
			'i:type="a:ChangeBankBookShortName"><a:Code>ING</a:Code><a:ShortName i:nil="true"/></Command>',
		);
		expect(message(requests[2]?.body)).toContain(
			'i:type="a:ChangeBankBookGeneralLedgerAccount"><a:Code>ING</a:Code><a:GeneralLedgerAccount i:nil="true"/></Command>',
		);
		await expect(bankBooks.update('ING', { name: '' })).rejects.toThrow(TypeError);
	});

	it('replaces the whole bank account and passes other faults on', async () => {
		const { bankBooks, requests } = client(
			xmlResponse(processResponse),
			xmlResponse(processResponse),
			xmlResponse(mayNotBeChanged, { status: 500 }),
		);

		await bankBooks.changeBankAccount('ING', { country: 'NL' });
		await bankBooks.rename('ING', 'ING');

		expect(message(requests[0]?.body)).toContain(
			'<a:BankAccount><a:Bic i:nil="true"/><a:Country>NL</a:Country><a:Iban i:nil="true"/><a:Name i:nil="true"/>' +
				'<a:Nbic i:nil="true"/><a:Number i:nil="true"/><a:ReferenceNumber i:nil="true"/></a:BankAccount>',
		);
		await expect(bankBooks.changeGeneralLedgerAccount('ING', '1110')).rejects.toMatchObject({
			type: 'BankBookServiceFault',
			errorCode: BankBookServiceFaultCode.GeneralLedgerAccountMayNotBeChanged,
		});
		await expect(bankBooks.rename('ING', '')).rejects.toThrow(TypeError);
	});
});
