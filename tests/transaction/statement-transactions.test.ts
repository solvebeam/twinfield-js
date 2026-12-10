import bankDelete from '@solvebeam/twinfield-fixtures/soap/bank-transaction-delete.xml?raw';
import bankDeleteFinal from '@solvebeam/twinfield-fixtures/soap/bank-transaction-delete-final.xml?raw';
import bankPost from '@solvebeam/twinfield-fixtures/soap/bank-transaction-post.xml?raw';
import bankRead from '@solvebeam/twinfield-fixtures/soap/bank-transaction-read.xml?raw';
import bankSave from '@solvebeam/twinfield-fixtures/soap/bank-transaction-save.xml?raw';
import bankSaveMany from '@solvebeam/twinfield-fixtures/soap/bank-transaction-save-many-partial.xml?raw';
import cashRead from '@solvebeam/twinfield-fixtures/soap/cash-transaction-read.xml?raw';
import { describe, expect, it } from 'vitest';
import {
	type BankTransactionInput,
	bankTransactionToInput,
	CompanyError,
	cashTransactionToInput,
	Twinfield,
} from '../../src/index.js';
import { mockFetch, organisation, processXmlRequest, staticTokens, xmlResponse } from '../helpers.js';

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);
	const twinfield = new Twinfield({ tokens: staticTokens(), fetch });
	const company = twinfield.company('1000');

	return { bank: company.bankTransactions, cash: company.cashTransactions, requests, twinfield };
}

const company = { organisation, code: '1000' };

const INPUT: BankTransactionInput = {
	dayBook: 'BNK',
	account: '1010',
	date: '2026-11-03',
	statementNumber: 246,
	startValue: '1397.46',
	lines: [
		{
			debitCredit: 'credit',
			dim1: '1300',
			dim2: '1000',
			value: '121.00',
			invoiceNumber: '2026-0043',
			description: 'Invoice 2026-0043',
		},
	],
};

describe('bankTransactions', () => {
	it('reads a bank transaction', async () => {
		const { bank } = client(xmlResponse(bankRead));

		const transaction = await bank.get('BNK', 202600045);

		expect(transaction).toMatchObject({
			company,
			dayBook: 'BNK',
			number: 202600045,
			status: 'provisional',
			statementNumber: 245,
			startValue: '974.01',
			closeValue: '1397.46',
			balance: '423.45',
			freeText1: 'Statement 245',
		});
		expect(transaction.total).toEqual({
			id: 1,
			dim1: { code: '1010', type: 'BAS', name: 'Bank' },
			debitCredit: 'debit',
			value: '423.45',
			baseValue: '423.45',
			rate: '1',
			repValue: '635.18',
			repRate: '1.500000000',
			description: 'Statement 245',
			matchStatus: 'notMatchable',
			freeChar: null,
			comment: null,
			invoiceNumber: null,
			vatTotal: null,
			vatBaseTotal: null,
			vatRepTotal: null,
		});
		expect(transaction.details[0]).toMatchObject({
			dim2: { code: '1000', type: 'DEB', name: 'Example customer' },
			dueDate: '2026-11-08',
			lineDate: null,
			openValue: '0.00',
			matchStatus: 'matched',
			matches: [
				{
					status: 'final',
					matchDate: '2026-11-03',
					matchValue: '435.55',
					lines: [{ dayBook: 'VRK', number: 202600012, line: 1, matchValue: '435.55' }],
				},
			],
		});
		expect(transaction.vat[0]).toMatchObject({ vatCode: 'IH', value: '2.10', baseline: 3, vatRepTurnover: '15.00' });
	});

	it('creates a bank transaction with the total line and closing balance calculated', async () => {
		const { bank, requests } = client(xmlResponse(bankSave));

		const transaction = await bank.create({ ...INPUT, description: 'Statement 246' });

		expect(processXmlRequest(requests[0]?.body)).toBe(
			'<transaction destiny="temporary"><header><office>1000</office><code>BNK</code><date>20261103</date>' +
				'<statementnumber>246</statementnumber><startvalue>1397.46</startvalue><closevalue>1518.46</closevalue>' +
				'</header><lines>' +
				'<line type="total" id="1"><dim1>1010</dim1><debitcredit>debit</debitcredit><value>121.00</value>' +
				'<description>Statement 246</description></line>' +
				'<line type="detail" id="2"><dim1>1300</dim1><dim2>1000</dim2><debitcredit>credit</debitcredit>' +
				'<value>121.00</value><invoicenumber>2026-0043</invoicenumber>' +
				'<description>Invoice 2026-0043</description></line>' +
				'</lines></transaction>',
		);
		expect(transaction).toMatchObject({ number: 202600046, closeValue: '1518.46', balance: '121.00' });
	});

	it('books money going out on the credit side of the total line', async () => {
		const { bank, requests } = client(xmlResponse(bankSave));

		await bank.save({
			dayBook: 'BNK',
			account: '1010',
			date: '2026-11-03',
			startValue: '10.00',
			lines: [
				{ debitCredit: 'debit', dim1: '1600', dim2: '2000', value: '50.00' },
				{ debitCredit: 'debit', dim1: '4500', value: '10.00', vatCode: 'IH', vatValue: '2.10' },
			],
		});

		const request = processXmlRequest(requests[0]?.body);

		expect(request).toContain('<startvalue>10.00</startvalue><closevalue>-52.10</closevalue>');
		expect(request).toContain(
			'<line type="total" id="1"><dim1>1010</dim1><debitcredit>credit</debitcredit><value>62.10</value></line>',
		);
	});

	it('leaves the balances out without an opening balance', async () => {
		const { bank, requests } = client(xmlResponse(bankSave));

		await bank.save({ ...INPUT, statementNumber: null, startValue: null });

		expect(processXmlRequest(requests[0]?.body)).toContain('<date>20261103</date></header>');
	});

	it('checks the input before sending', async () => {
		const { bank, requests } = client();

		await expect(bank.save({ ...INPUT, account: '' })).rejects.toThrow('Account (dim1 of the total line)');
		await expect(bank.save({ ...INPUT, statementNumber: -1 })).rejects.toThrow(
			'Statement number must be a whole number of 0 or more',
		);
		await expect(bank.save({ ...INPUT, startValue: '1,00' })).rejects.toThrow('is not an amount');
		await expect(bank.create({ ...INPUT, number: 202600046 })).rejects.toThrow('use update()');
		expect(requests).toHaveLength(0);
	});

	it('updates a bank transaction with all its values', async () => {
		const { bank, requests } = client(xmlResponse(bankRead), xmlResponse(bankSave));

		await bank.update('BNK', 202600045, { description: 'Statement 245 corrected' });

		expect(processXmlRequest(requests[1]?.body)).toBe(
			'<transaction destiny="temporary"><header><office>1000</office><code>BNK</code><number>202600045</number>' +
				'<period>2026/11</period><currency>EUR</currency><date>20261103</date>' +
				'<statementnumber>245</statementnumber><startvalue>974.01</startvalue><closevalue>1397.46</closevalue>' +
				'<freetext1>Statement 245</freetext1></header><lines>' +
				'<line type="total" id="1"><dim1>1010</dim1><debitcredit>debit</debitcredit><value>423.45</value>' +
				'<description>Statement 245 corrected</description></line>' +
				'<line type="detail" id="2"><dim1>1300</dim1><dim2>1000</dim2><debitcredit>credit</debitcredit>' +
				'<value>435.55</value><rate>1</rate><reprate>1.500000000</reprate><duedate>20261108</duedate>' +
				'<invoicenumber>2026-0042</invoicenumber><description>Invoice 2026-0042</description></line>' +
				'<line type="detail" id="3"><dim1>4500</dim1><dim2>KPL01</dim2><debitcredit>debit</debitcredit>' +
				'<value>10.00</value><rate>1</rate><reprate>1.500000000</reprate><description>Bank costs</description>' +
				'<vatcode>IH</vatcode><vatvalue>2.10</vatvalue><comment>Monthly fee</comment></line>' +
				'<line type="vat" id="4"><dim1>1520</dim1><debitcredit>debit</debitcredit><value>2.10</value>' +
				'<vatturnover>10.00</vatturnover><vatcode>IH</vatcode><baseline>3</baseline></line>' +
				'</lines></transaction>',
		);
	});

	it('gives the input of a bank transaction', async () => {
		const { bank } = client(xmlResponse(bankRead));

		const input = bankTransactionToInput(await bank.get('BNK', 202600045));

		expect(input).toMatchObject({
			dayBook: 'BNK',
			account: '1010',
			number: 202600045,
			statementNumber: 245,
			startValue: '974.01',
			description: 'Statement 245',
		});
	});

	it('saves several, posts and deletes', async () => {
		const { bank, requests } = client(xmlResponse(bankSaveMany), xmlResponse(bankPost), xmlResponse(bankDelete));

		const failing: BankTransactionInput = {
			...INPUT,
			lines: [{ debitCredit: 'credit', dim1: '1300', dim2: '9999', value: '75.00' }],
		};
		const result = await bank.saveMany([INPUT, failing]);
		await bank.post('BNK', 202600046);
		await bank.delete('BNK', 202600046, 'Imported twice');

		expect(result.saved[0]?.transaction).toMatchObject({ number: 202600047, startValue: '0.00', balance: '50.00' });
		expect(result.failed[0]?.message).toBe(
			'transactions/transaction[2]/lines/line[2]/dim2: Relatie 9999 bestaat niet.',
		);
		expect(processXmlRequest(requests[2]?.body)).toBe(
			'<transaction action="delete" reason="Imported twice"><office>1000</office><code>BNK</code>' +
				'<number>202600046</number></transaction>',
		);
	});

	it('passes a refusal to delete a final transaction on', async () => {
		const { bank } = client(xmlResponse(bankDeleteFinal));

		await expect(bank.delete('BNK', 202600045, 'Imported twice')).rejects.toThrow(
			'Alleen voorlopige boekingen kunnen worden verwijderd.',
		);
	});

	it('belongs to a company', async () => {
		const { twinfield } = client();

		await expect(twinfield.bankTransactions.get('BNK', 1)).rejects.toBeInstanceOf(CompanyError);
		await expect(twinfield.cashTransactions.post('KAS', 1)).rejects.toThrow(
			"Cash transactions belong to a company: use company('1000') first.",
		);
	});
});

describe('cashTransactions', () => {
	it('reads a cash transaction and gives its input', async () => {
		const { cash } = client(xmlResponse(cashRead));

		const transaction = await cash.get('KAS', 202600046);

		expect(transaction).toMatchObject({
			dayBook: 'KAS',
			statementNumber: 246,
			startValue: '1397.46',
			closeValue: '1518.46',
			balance: '121.00',
		});
		expect(transaction.total.dim1.code).toBe('1000');
		expect(cashTransactionToInput(transaction)).toMatchObject({ dayBook: 'KAS', account: '1000' });
	});

	it('creates a cash transaction', async () => {
		const { cash, requests } = client(xmlResponse(cashRead));

		await cash.create({
			dayBook: 'KAS',
			account: '1000',
			date: '2026-11-03',
			lines: [{ debitCredit: 'credit', dim1: '8000', value: '41.32', vatCode: 'VH', vatValue: '8.68' }],
		});

		expect(processXmlRequest(requests[0]?.body)).toContain(
			'<line type="total" id="1"><dim1>1000</dim1><debitcredit>debit</debitcredit><value>50.00</value></line>',
		);
	});

	it('refuses a cash transaction without total line', async () => {
		const { cash } = client(
			xmlResponse(cashRead.replace('&lt;line type="total" id="1"&gt;', '&lt;line type="detail" id="1"&gt;')),
		);

		await expect(cash.get('KAS', 202600046)).rejects.toThrow('transaction/lines has no total line.');
	});
});
