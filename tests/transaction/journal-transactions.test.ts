import notFound from '@solvebeam/twinfield-fixtures/soap/bank-transaction-read-not-found.xml?raw';
import deleted from '@solvebeam/twinfield-fixtures/soap/journal-transaction-delete.xml?raw';
import posted from '@solvebeam/twinfield-fixtures/soap/journal-transaction-post.xml?raw';
import read from '@solvebeam/twinfield-fixtures/soap/journal-transaction-read.xml?raw';
import readDeleted from '@solvebeam/twinfield-fixtures/soap/journal-transaction-read-deleted.xml?raw';
import save from '@solvebeam/twinfield-fixtures/soap/journal-transaction-save.xml?raw';
import saveManyPartial from '@solvebeam/twinfield-fixtures/soap/journal-transaction-save-many-partial.xml?raw';
import transactionsError from '@solvebeam/twinfield-fixtures/soap/processxml-transactions-error.xml?raw';
import { describe, expect, it } from 'vitest';
import {
	CompanyError,
	type JournalTransactionInput,
	journalTransactionToInput,
	ProcessXmlError,
	TransactionNotFoundError,
	Twinfield,
	UnexpectedResponseError,
} from '../../src/index.js';
import { mockFetch, organisation, processXmlRequest, staticTokens, xmlResponse } from '../helpers.js';

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);
	const twinfield = new Twinfield({ tokens: staticTokens(), fetch });

	return { journal: twinfield.company('1000').journalTransactions, requests, twinfield };
}

/** The fixture with `search` replaced, in the escaped XML of the SOAP envelope. */
function replaced(fixture: string, search: string | RegExp, replace: string): string {
	const escapeXml = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
	const result = fixture.replace(typeof search === 'string' ? escapeXml(search) : search, escapeXml(replace));

	expect(result).not.toBe(fixture);

	return result;
}

const company = { organisation, code: '1000' };

const INPUT: JournalTransactionInput = {
	dayBook: 'MEMO',
	date: '2026-11-04',
	lines: [
		{ debitCredit: 'debit', dim1: '4008', value: '435.55' },
		{
			debitCredit: 'credit',
			dim1: '1300',
			dim2: '1000',
			value: '435.55',
			invoiceNumber: '11001770',
			description: 'Invoice paid',
		},
	],
};

const INPUT_XML =
	'<transaction destiny="temporary"><header><office>1000</office><code>MEMO</code><date>20261104</date></header>' +
	'<lines>' +
	'<line type="detail" id="1"><dim1>4008</dim1><debitcredit>debit</debitcredit><value>435.55</value></line>' +
	'<line type="detail" id="2"><dim1>1300</dim1><dim2>1000</dim2><debitcredit>credit</debitcredit>' +
	'<value>435.55</value><invoicenumber>11001770</invoicenumber><description>Invoice paid</description></line>' +
	'</lines></transaction>';

describe('journalTransactions', () => {
	it('reads a journal transaction', async () => {
		const { journal, requests } = client(xmlResponse(read));

		const transaction = await journal.get('MEMO', 202600003);

		expect(processXmlRequest(requests[0]?.body)).toBe(
			'<read><type>transaction</type><office>1000</office><code>MEMO</code><number>202600003</number></read>',
		);
		expect(transaction).toMatchObject({
			company,
			dayBook: 'MEMO',
			number: 202600003,
			status: 'provisional',
			period: { year: 2026, number: 11 },
			currency: 'EUR',
			date: '2026-11-30',
			origin: 'manual',
			originReference: null,
			user: 'EXAMPLE',
			inputDate: '2026-11-30T10:15:30',
			modificationDate: '2026-12-01T09:12:00',
			freeText1: 'Private use November',
			freeText2: null,
			freeText3: null,
			regime: 'Generic',
			debit: '1210.00',
			credit: '1210.00',
		});
		expect(transaction.details).toHaveLength(3);
		expect(transaction.details[0]).toEqual({
			id: 1,
			dim1: { code: '8199', type: 'PNL', name: 'Omzet privégebruik' },
			dim2: null,
			dim3: null,
			debitCredit: 'credit',
			value: '1000.00',
			baseValue: '1000.00',
			rate: '1',
			repValue: null,
			repRate: null,
			invoiceNumber: null,
			description: 'Private use car',
			dueDate: null,
			lineDate: null,
			vatCode: 'PRIVE-H',
			vatValue: '210.00',
			vatBaseValue: '210.00',
			vatRepValue: null,
			destinationCompany: null,
			performance: null,
			matchStatus: 'notMatchable',
			matchLevel: null,
			relation: null,
			openValue: null,
			openBaseValue: null,
			openRepValue: null,
			freeChar: null,
			comment: null,
			matches: [],
		});
		expect(transaction.details[2]).toMatchObject({
			dim2: { code: '00100', type: 'KPL', name: 'Algemeen' },
			dim3: { code: 'P0001', type: 'PRJ', name: 'Example project' },
			comment: 'VAT on private use',
		});
		expect(transaction.vat).toEqual([
			{
				id: 4,
				dim1: { code: '1618', type: 'BAS', name: 'Btw inzake privégebruik' },
				debitCredit: 'credit',
				value: '210.00',
				baseValue: '210.00',
				rate: '1',
				repValue: null,
				repRate: null,
				description: null,
				matchStatus: 'available',
				freeChar: null,
				comment: null,
				vatCode: 'PRIVE-H',
				vatTurnover: '1000.00',
				vatBaseTurnover: '1000.00',
				vatRepTurnover: null,
				baseline: 1,
				performance: null,
			},
		]);
	});

	it('throws TransactionNotFoundError for an unknown transaction', async () => {
		const { journal } = client(xmlResponse(notFound));

		const error = await journal.get('MEMO', 202699999).catch((caught: unknown) => caught);

		expect(error).toBeInstanceOf(TransactionNotFoundError);
		expect(error).toMatchObject({
			dayBook: 'MEMO',
			number: 202699999,
			reason: 'De boeking bestaat niet.',
			deleted: false,
			message: 'Transaction MEMO 202699999 not found: De boeking bestaat niet.',
		});
	});

	it('throws TransactionNotFoundError for a deleted transaction', async () => {
		const { journal } = client(xmlResponse(readDeleted));

		await expect(journal.get('MEMO', 202600002)).rejects.toMatchObject({
			name: 'TransactionNotFoundError',
			deleted: true,
		});
	});

	it('finds nothing for an unknown or deleted transaction', async () => {
		const { journal } = client(xmlResponse(notFound), xmlResponse(readDeleted));

		expect(await journal.find('MEMO', 202699999)).toBeUndefined();
		expect(await journal.find('MEMO', 202600002)).toBeUndefined();
	});

	it('passes other errors on', async () => {
		const { journal } = client(xmlResponse(transactionsError));

		await expect(journal.find('MEMO', 1)).rejects.toBeInstanceOf(ProcessXmlError);
	});

	it('refuses a total line in a journal transaction', async () => {
		const { journal } = client(
			xmlResponse(replaced(read, '<line type="detail" id="2">', '<line type="total" id="2">')),
		);

		await expect(journal.get('MEMO', 202600003)).rejects.toThrow('has a total line, expected none');
	});

	it('creates a journal transaction', async () => {
		const { journal, requests } = client(xmlResponse(save));

		const transaction = await journal.create(INPUT);

		expect(processXmlRequest(requests[0]?.body)).toBe(INPUT_XML);
		expect(transaction).toMatchObject({ number: 202600004, status: 'provisional', debit: '435.55' });
		expect(transaction.details[1]).toMatchObject({
			repValue: '435.55',
			repRate: '1',
			matchLevel: 2,
			relation: 2,
			openBaseValue: '-435.55',
			openRepValue: '-435.55',
		});
	});

	it('writes every header and line value', async () => {
		const { journal, requests } = client(xmlResponse(save));

		await journal.save({
			dayBook: 'MEMO',
			date: '2026-11-04',
			number: 202600004,
			currency: 'EUR',
			period: '2026/11',
			regime: 'Fiscal',
			freeText1: 'One',
			freeText2: '',
			freeText3: 'Three',
			final: true,
			autoBalanceVat: true,
			raiseWarnings: false,
			ignoreDateWarning: true,
			lines: [
				{
					debitCredit: 'debit',
					dim1: '4500',
					dim2: '00100',
					dim3: 'P0001',
					value: '10',
					rate: '1.5',
					baseValue: '-15',
					repRate: '1',
					dueDate: '2026-12-04',
					lineDate: '2026-11-03',
					invoiceNumber: 'INV-1',
					description: 'Costs',
					vatCode: 'IH',
					vatValue: '2.1',
					destinationCompany: '2000',
					performance: { type: 'services', country: 'DE', vatNumber: 'DE123456789', date: '2026-11-03' },
					freeChar: 'X',
					comment: 'A comment',
				},
				{
					debitCredit: 'credit',
					dim1: '1300',
					dim2: '1000',
					value: '12.10',
					matches: [
						{
							matchDate: '2026-11-04',
							lines: [
								{ dayBook: 'VRK', number: 202600012, line: 1, matchValue: '10.00' },
								{ dayBook: 'VRK', number: 202600013, line: 1, matchValue: '2.1' },
							],
						},
					],
				},
			],
		});

		expect(processXmlRequest(requests[0]?.body)).toBe(
			'<transaction destiny="final" autobalancevat="true" raisewarning="false"><header><office>1000</office>' +
				'<code>MEMO</code><number>202600004</number><period>2026/11</period><currency>EUR</currency>' +
				'<date raisewarning="false">20261104</date><regime>Fiscal</regime><freetext1>One</freetext1>' +
				'<freetext3>Three</freetext3></header><lines>' +
				'<line type="detail" id="1"><dim1>4500</dim1><dim2>00100</dim2><dim3>P0001</dim3>' +
				'<debitcredit>debit</debitcredit><value>10.00</value><rate>1.5</rate><basevalue>15.00</basevalue>' +
				'<reprate>1</reprate><duedate>20261204</duedate><currencydate>20261103</currencydate>' +
				'<invoicenumber>INV-1</invoicenumber><description>Costs</description><vatcode>IH</vatcode>' +
				'<vatvalue>2.10</vatvalue><destoffice>2000</destoffice><performancetype>services</performancetype>' +
				'<performancecountry>DE</performancecountry><performancevatnumber>DE123456789</performancevatnumber>' +
				'<performancedate>20261103</performancedate><freechar>X</freechar><comment>A comment</comment></line>' +
				'<line type="detail" id="2"><dim1>1300</dim1><dim2>1000</dim2><debitcredit>credit</debitcredit>' +
				'<value>12.10</value><matches><set><matchdate>20261104</matchdate><lines>' +
				'<line><code>VRK</code><number>202600012</number><line>1</line><method>payment</method>' +
				'<matchvalue>10.00</matchvalue></line>' +
				'<line><code>VRK</code><number>202600013</number><line>1</line><method>payment</method>' +
				'<matchvalue>2.10</matchvalue></line>' +
				'</lines><matchvalue>12.10</matchvalue></set></matches></line>' +
				'</lines></transaction>',
		);
	});

	it('writes VAT lines after the detail lines and balances with them', async () => {
		const { journal, requests } = client(xmlResponse(save));

		await journal.save({
			dayBook: 'MEMO',
			date: '2026-11-04',
			lines: [
				{ debitCredit: 'debit', dim1: '4500', value: '10.00', vatCode: 'IH' },
				{ debitCredit: 'credit', dim1: '1600', dim2: '2000', value: '12.10' },
			],
			vatLines: [
				{
					debitCredit: 'debit',
					vatCode: 'IH',
					value: '2.10',
					dim1: '1520',
					turnover: '10',
					baseline: 1,
					description: 'VAT',
					performance: { type: 'goods' },
					freeChar: 'Y',
					comment: 'VAT comment',
				},
			],
		});

		expect(processXmlRequest(requests[0]?.body)).toContain(
			'<line type="vat" id="3"><dim1>1520</dim1><debitcredit>debit</debitcredit><value>2.10</value>' +
				'<vatturnover>10.00</vatturnover><vatcode>IH</vatcode><baseline>1</baseline><description>VAT</description>' +
				'<performancetype>goods</performancetype><freechar>Y</freechar><comment>VAT comment</comment></line>',
		);
	});

	it('checks the input before sending', async () => {
		const { journal, requests } = client();
		const line = { debitCredit: 'debit', dim1: '4008', value: '1.00' } as const;

		await expect(journal.create({ ...INPUT, number: 202600004 })).rejects.toThrow('use update()');
		await expect(journal.save({ ...INPUT, lines: [] })).rejects.toThrow('has no lines');
		await expect(journal.save({ ...INPUT, lines: [line] })).rejects.toThrow('needs at least two that balance');
		await expect(journal.save({ ...INPUT, lines: [line, line] })).rejects.toThrow(
			'does not balance: the credit lines are 2.00 less than the debit lines',
		);
		await expect(
			journal.save({ ...INPUT, lines: [{ ...line, debitCredit: 'credit', value: '3.00' }, line] }),
		).rejects.toThrow('the credit lines are 2.00 more');
		await expect(
			journal.save({
				...INPUT,
				lines: [
					{ ...line, vatCode: 'IH' },
					{ ...line, debitCredit: 'credit' },
				],
			}),
		).rejects.toThrow('Line 1 has VAT code IH without VAT amount');
		await expect(
			journal.save({
				...INPUT,
				lines: [
					{ ...line, vatValue: '1.00' },
					{ ...line, debitCredit: 'credit' },
				],
			}),
		).rejects.toThrow('Line 1 has a VAT amount without VAT code');
		await expect(journal.save({ ...INPUT, dayBook: 'memo' })).rejects.toThrow('is not a code');
		await expect(journal.save({ ...INPUT, number: 0 })).rejects.toThrow(
			'Transaction number must be a whole number of 1 or more',
		);
		await expect(journal.save({ ...INPUT, date: '2026-02-30' })).rejects.toThrow('Transaction date');
		await expect(journal.save({ ...INPUT, period: '2026-11' })).rejects.toThrow('is not a period');
		await expect(
			journal.save({
				...INPUT,
				lines: [
					{ ...line, dim1: '' },
					{ ...line, debitCredit: 'credit' },
				],
			}),
		).rejects.toThrow('Line dim1 must not be empty');
		await expect(
			journal.save({
				...INPUT,
				lines: [
					{ ...line, freeChar: 'XY' },
					{ ...line, debitCredit: 'credit' },
				],
			}),
		).rejects.toThrow('Free character must be one character');
		await expect(
			journal.save({
				...INPUT,
				lines: [
					{ ...line, rate: '0' },
					{ ...line, debitCredit: 'credit' },
				],
			}),
		).rejects.toThrow('is not an exchange rate');
		await expect(
			journal.save({
				...INPUT,
				lines: [
					{ ...line, performance: { type: 'goods', date: '2026-11-03' } },
					{ ...line, debitCredit: 'credit' },
				],
			}),
		).rejects.toThrow('only allowed for services');
		await expect(
			journal.save({
				...INPUT,
				lines: [
					{ ...line, performance: { type: 'goods', country: 'de' } },
					{ ...line, debitCredit: 'credit' },
				],
			}),
		).rejects.toThrow('is not a country code');
		await expect(
			journal.save({ ...INPUT, lines: [{ ...line, matches: [{ matchDate: '2026-11-04', lines: [] }] }, line] }),
		).rejects.toThrow('A match set needs at least one line');
		await expect(
			journal.save({
				...INPUT,
				lines: [
					{
						...line,
						matches: [{ matchDate: '2026-11-04', lines: [{ dayBook: 'VRK', number: 0, line: 1, matchValue: '1' }] }],
					},
					line,
				],
			}),
		).rejects.toThrow('transaction number must be a whole number of 1 or more');
		await expect(
			journal.save({
				...INPUT,
				lines: [
					{
						...line,
						matches: [{ matchDate: '2026-11-04', lines: [{ dayBook: 'VRK', number: 1, line: 0, matchValue: '1' }] }],
					},
					line,
				],
			}),
		).rejects.toThrow('Match line ID must be a whole number of 1 or more');
		await expect(
			journal.save({
				...INPUT,
				lines: [
					{
						...line,
						matches: [{ matchDate: '2026-11-04', lines: [{ dayBook: 'VRK', number: 1, line: 1, matchValue: '0' }] }],
					},
					line,
				],
			}),
		).rejects.toThrow('Match value must not be zero');
		await expect(
			journal.save({ ...INPUT, vatLines: [{ debitCredit: 'debit', vatCode: 'IH', value: '-1.00' }] }),
		).rejects.toThrow('VAT amount must not be negative');
		await expect(
			journal.save({ ...INPUT, vatLines: [{ debitCredit: 'debit', vatCode: '', value: '1.00' }] }),
		).rejects.toThrow('A VAT line needs a VAT code');
		await expect(
			journal.save({ ...INPUT, vatLines: [{ debitCredit: 'debit', vatCode: 'IH', value: '1.00', baseline: 0 }] }),
		).rejects.toThrow('Baseline line ID must be a whole number of 1 or more');
		await expect(
			journal.save({
				...INPUT,
				lines: [{ dim1: '4008', value: '1.00' } as never, { ...line, debitCredit: 'credit' }],
			}),
		).rejects.toThrow("Line 1 needs debitCredit: 'debit' or 'credit'.");

		expect(requests).toHaveLength(0);
	});

	it('updates a transaction: reads first and keeps the values not changed', async () => {
		const { journal, requests } = client(xmlResponse(read), xmlResponse(save));

		await journal.update('MEMO', 202600003, { freeText1: 'Correction', freeText3: undefined });

		const request = processXmlRequest(requests[1]?.body);

		expect(request).toBe(
			'<transaction destiny="temporary"><header><office>1000</office><code>MEMO</code><number>202600003</number>' +
				'<period>2026/11</period><currency>EUR</currency><date>20261130</date><regime>Generic</regime>' +
				'<freetext1>Correction</freetext1></header><lines>' +
				'<line type="detail" id="1"><dim1>8199</dim1><debitcredit>credit</debitcredit><value>1000.00</value>' +
				'<rate>1</rate><description>Private use car</description><vatcode>PRIVE-H</vatcode>' +
				'<vatvalue>210.00</vatvalue></line>' +
				'<line type="detail" id="2"><dim1>8199</dim1><debitcredit>debit</debitcredit><value>1000.00</value>' +
				'<rate>1</rate><description>Private use car</description></line>' +
				'<line type="detail" id="3"><dim1>4406</dim1><dim2>00100</dim2><dim3>P0001</dim3>' +
				'<debitcredit>debit</debitcredit><value>210.00</value><rate>1</rate>' +
				'<comment>VAT on private use</comment></line>' +
				'<line type="vat" id="4"><dim1>1618</dim1><debitcredit>credit</debitcredit><value>210.00</value>' +
				'<vatturnover>1000.00</vatturnover><vatcode>PRIVE-H</vatcode><baseline>1</baseline></line>' +
				'</lines></transaction>',
		);
	});

	it('updates nothing for an unknown transaction', async () => {
		const { journal, requests } = client(xmlResponse(notFound));

		await expect(journal.update('MEMO', 202699999, { freeText1: 'x' })).rejects.toBeInstanceOf(
			TransactionNotFoundError,
		);
		expect(requests).toHaveLength(1);
	});

	it('gives the input of a transaction', async () => {
		const { journal } = client(xmlResponse(read));

		const input = journalTransactionToInput(await journal.get('MEMO', 202600003));

		expect(input).toMatchObject({ dayBook: 'MEMO', number: 202600003, regime: 'Generic', date: '2026-11-30' });
		expect(input.lines).toHaveLength(3);
		expect(input.vatLines).toHaveLength(1);
	});

	it('saves several transactions and reports the ones that failed', async () => {
		const { journal, requests } = client(xmlResponse(saveManyPartial));
		const failing = {
			...INPUT,
			lines: [
				{ debitCredit: 'debit', dim1: '4008', value: '10.00' },
				{ debitCredit: 'credit', dim1: '1300', dim2: '9999', value: '10.00' },
			],
		} as const satisfies JournalTransactionInput;

		const result = await journal.saveMany([INPUT, failing]);

		expect(processXmlRequest(requests[0]?.body)).toMatch(
			/^<transactions><transaction destiny="temporary">.*<\/transaction><transaction destiny="temporary">.*<\/transaction><\/transactions>$/,
		);
		expect(result.allSaved).toBe(false);
		expect(result.results).toHaveLength(2);
		expect(result.saved).toHaveLength(1);
		expect(result.saved[0]).toMatchObject({ saved: true, index: 0, input: INPUT, warnings: [] });
		expect(result.saved[0]?.transaction.number).toBe(202600005);
		expect(result.failed).toHaveLength(1);
		expect(result.failed[0]).toMatchObject({
			saved: false,
			index: 1,
			input: failing,
			message: 'transactions/transaction[2]/lines/line[2]/dim2: Relatie 9999 bestaat niet.',
		});
		expect(result.failed[0]?.warnings.map((warning) => warning.text)).toEqual(['De datum valt buiten de periode.']);
	});

	it('saves nothing for no inputs', async () => {
		const { journal, requests } = client();

		expect(await journal.saveMany([])).toEqual({ results: [], saved: [], failed: [], allSaved: true });
		expect(requests).toHaveLength(0);
	});

	it('refuses an unexpected save many response', async () => {
		const wrongRoot = client(xmlResponse(save));
		const wrongCount = client(xmlResponse(saveManyPartial));
		const wrongResult = client(
			xmlResponse(
				replaced(
					saveManyPartial,
					'<transaction destiny="temporary" result="0">',
					'<transaction destiny="temporary" result="2">',
				),
			),
		);

		await expect(wrongRoot.journal.saveMany([INPUT])).rejects.toThrow('Expected a <transactions> response');
		await expect(wrongCount.journal.saveMany([INPUT])).rejects.toThrow('Sent 1 transactions, got 2 back.');
		await expect(wrongResult.journal.saveMany([INPUT, INPUT])).rejects.toThrow(
			'transactions/transaction[2]/@result is "2", expected 1 or 0.',
		);
	});

	it('posts and deletes a transaction', async () => {
		const { journal, requests } = client(xmlResponse(posted), xmlResponse(deleted));

		await journal.post('MEMO', 202600004);
		await journal.delete('MEMO', 202600004, 'Booked twice');

		expect(processXmlRequest(requests[0]?.body)).toBe(
			'<transaction action="post"><office>1000</office><code>MEMO</code><number>202600004</number></transaction>',
		);
		expect(processXmlRequest(requests[1]?.body)).toBe(
			'<transaction action="delete" reason="Booked twice"><office>1000</office><code>MEMO</code>' +
				'<number>202600004</number></transaction>',
		);
	});

	it('needs a reason to delete and a valid number', async () => {
		const { journal, requests } = client();

		await expect(journal.delete('MEMO', 202600004, ' ')).rejects.toThrow('needs a reason');
		await expect(journal.post('MEMO', 0)).rejects.toThrow('Transaction number must be a whole number of 1 or more');
		expect(requests).toHaveLength(0);
	});

	it('refuses an unexpected response', async () => {
		const { journal } = client(
			xmlResponse(replaced(saveManyPartial, '<transactions result="0">', '<transactions result="1">')),
			xmlResponse(replaced(read, '<period>2026/11</period>', '<period>November</period>')),
			xmlResponse(replaced(read, '<line type="detail" id="1">', '<line type="detail" id="x">')),
			xmlResponse(replaced(read, '<rate>1</rate>', '<rate>one</rate>')),
		);

		await expect(journal.get('MEMO', 202600003)).rejects.toThrow('Expected a <transaction> response, got');
		await expect(journal.get('MEMO', 202600003)).rejects.toThrow('transaction/header/period is "November"');
		await expect(journal.get('MEMO', 202600003)).rejects.toThrow('/@id is "x", expected an integer.');
		await expect(journal.get('MEMO', 202600003)).rejects.toBeInstanceOf(UnexpectedResponseError);
	});

	it('belongs to a company', async () => {
		const { twinfield } = client();

		await expect(twinfield.journalTransactions.get('MEMO', 1)).rejects.toBeInstanceOf(CompanyError);
		await expect(twinfield.journalTransactions.get('MEMO', 1)).rejects.toThrow(
			"Journal transactions belong to a company: use company('1000') first.",
		);
	});
});
