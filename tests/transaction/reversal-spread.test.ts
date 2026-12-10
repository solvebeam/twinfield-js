import reversalGet from '@solvebeam/twinfield-fixtures/soap/reversal-transaction-get.xml?raw';
import reversalNotFound from '@solvebeam/twinfield-fixtures/soap/reversal-transaction-get-not-found.xml?raw';
import reversalReversed from '@solvebeam/twinfield-fixtures/soap/reversal-transaction-get-reversed.xml?raw';
import reversalPostFinal from '@solvebeam/twinfield-fixtures/soap/reversal-transaction-post-final.xml?raw';
import reversalPostProvisional from '@solvebeam/twinfield-fixtures/soap/reversal-transaction-post-provisional.xml?raw';
import reversalUndo from '@solvebeam/twinfield-fixtures/soap/reversal-transaction-undo.xml?raw';
import spreadGet from '@solvebeam/twinfield-fixtures/soap/spread-transaction-get.xml?raw';
import spreadByLines from '@solvebeam/twinfield-fixtures/soap/spread-transaction-get-by-lines.xml?raw';
import spreadInvalidPeriod from '@solvebeam/twinfield-fixtures/soap/spread-transaction-get-invalid-period.xml?raw';
import spreadNotFound from '@solvebeam/twinfield-fixtures/soap/spread-transaction-get-not-found.xml?raw';
import spreadNotSpread from '@solvebeam/twinfield-fixtures/soap/spread-transaction-get-not-spread.xml?raw';
import spreadPostFinal from '@solvebeam/twinfield-fixtures/soap/spread-transaction-post-final.xml?raw';
import spreadPostFinalByLines from '@solvebeam/twinfield-fixtures/soap/spread-transaction-post-final-by-lines.xml?raw';
import spreadPostProvisional from '@solvebeam/twinfield-fixtures/soap/spread-transaction-post-provisional.xml?raw';
import spreadPostProvisionalByLines from '@solvebeam/twinfield-fixtures/soap/spread-transaction-post-provisional-by-lines.xml?raw';
import spreadUndo from '@solvebeam/twinfield-fixtures/soap/spread-transaction-undo.xml?raw';
import { describe, expect, it } from 'vitest';
import {
	CompanyError,
	ProcessXmlError,
	sameTransaction,
	TransactionNotFoundError,
	Twinfield,
	UnexpectedResponseError,
} from '../../src/index.js';
import { mockFetch, organisation, processXmlRequest, staticTokens, xmlResponse } from '../helpers.js';

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);
	const twinfield = new Twinfield({ tokens: staticTokens(), fetch });
	const company = twinfield.company('1000');

	return { reversals: company.reversalTransactions, spreads: company.spreadTransactions, requests, twinfield };
}

/** The fixture with `search` replaced, in the escaped XML of the SOAP envelope. */
function replaced(fixture: string, search: string, replace: string): string {
	const escapeXml = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
	const result = fixture.replace(escapeXml(search), escapeXml(replace));

	expect(result).not.toBe(fixture);

	return result;
}

const company = { organisation, code: '1000' };
const memo = { company, dayBook: 'MEMO', number: 202600003 };
const reversed = { company, dayBook: 'MEMOTEGENBOEKING', number: 202600001 };
const purchase = { company, dayBook: 'INK', number: 202600001 };
const spreadTransactions = [2, 3, 4].map((index) => ({
	company,
	dayBook: 'KOSTENVERDELING',
	number: 202600000 + index,
}));

describe('reversalTransactions', () => {
	it('reads the reversal of a transaction', async () => {
		const { reversals, requests } = client(xmlResponse(reversalGet), xmlResponse(reversalReversed));

		expect(await reversals.get('MEMO', 202600003)).toEqual({
			original: memo,
			reversed: null,
			reverseInNextPeriod: false,
		});
		expect(await reversals.get('MEMO', 202600003)).toEqual({ original: memo, reversed, reverseInNextPeriod: true });
		expect(processXmlRequest(requests[0]?.body)).toBe(
			'<reverse action="getreversetransactioninfo"><original><office>1000</office><code>MEMO</code>' +
				'<number>202600003</number></original></reverse>',
		);
	});

	it('posts a reversal as final or provisional, and undoes it', async () => {
		const { reversals, requests } = client(
			xmlResponse(reversalPostFinal),
			xmlResponse(reversalPostProvisional),
			xmlResponse(reversalUndo),
		);

		expect(await reversals.postFinal('MEMO', 202600003)).toEqual(reversed);
		expect(await reversals.postProvisional('MEMO', 202600003)).toEqual({
			original: memo,
			reversed: null,
			reverseInNextPeriod: true,
		});
		await reversals.undo('MEMO', 202600003);

		expect(processXmlRequest(requests[0]?.body)).toContain('<reverse action="postfinal">');
		expect(processXmlRequest(requests[1]?.body)).toContain('<reverse action="postprovisional">');
		expect(processXmlRequest(requests[2]?.body)).toContain('<reverse action="undo">');
	});

	it('throws TransactionNotFoundError for an unknown transaction', async () => {
		const { reversals } = client(xmlResponse(reversalNotFound));

		await expect(reversals.get('MEMO', 202699999)).rejects.toMatchObject({
			name: 'TransactionNotFoundError',
			dayBook: 'MEMO',
			number: 202699999,
			reason: 'Originele transactie MEMO:202699999 is niet gevonden.',
		});
	});

	it('refuses an unexpected response', async () => {
		const { reversals } = client(
			xmlResponse(reversalPostProvisional),
			xmlResponse(replaced(reversalGet, '<number>202600003</number>', '<number>202600004</number>')),
			xmlResponse(replaced(reversalGet, '<reverse ', '<spread ').replace('&lt;/reverse&gt;', '&lt;/spread&gt;')),
			xmlResponse(
				replaced(reversalGet, '<settings><reverseinnextperiod>false', '<other><reverseinnextperiod>false').replace(
					'&lt;/settings&gt;',
					'&lt;/other&gt;',
				),
			),
		);

		await expect(reversals.postFinal('MEMO', 202600003)).rejects.toThrow(
			'reverse/reversed is missing after postfinal.',
		);
		await expect(reversals.get('MEMO', 202600003)).rejects.toThrow(
			'Asked for MEMO 202600003 in 1000, got MEMO 202600004 in 1000.',
		);
		await expect(reversals.get('MEMO', 202600003)).rejects.toThrow('Expected a <reverse> response, got <spread>.');
		await expect(reversals.get('MEMO', 202600003)).rejects.toBeInstanceOf(UnexpectedResponseError);
	});

	it('checks the input and the company before sending', async () => {
		const { reversals, requests, twinfield } = client();

		await expect(reversals.get('MEMO', 0)).rejects.toThrow('Transaction number must be a whole number of 1 or more');
		await expect(reversals.get('memo', 1)).rejects.toThrow('is not a code');
		await expect(twinfield.reversalTransactions.get('MEMO', 1)).rejects.toBeInstanceOf(CompanyError);
		expect(requests).toHaveLength(0);
	});
});

describe('spreadTransactions', () => {
	it('reads the spread of a transaction', async () => {
		const { spreads, requests } = client(
			xmlResponse(spreadGet),
			xmlResponse(spreadByLines),
			xmlResponse(spreadNotSpread),
		);

		expect(await spreads.get('INK', 202600001)).toEqual({
			original: purchase,
			settings: {
				intermediateAccount: '2500',
				startPeriod: { year: 2026, number: 1 },
				endPeriod: { year: 2026, number: 2 },
			},
			spreadTransactions,
		});
		expect((await spreads.get('INK', 202600001)).settings).toEqual({
			intermediateAccount: '2500',
			lines: [
				{ lineId: 2, startPeriod: { year: 2026, number: 1 }, endPeriod: { year: 2026, number: 2 } },
				{ lineId: 4, startPeriod: { year: 2026, number: 3 }, endPeriod: { year: 2026, number: 5 } },
			],
		});
		expect(await spreads.get('INK', 202600001)).toEqual({ original: purchase, settings: null, spreadTransactions: [] });
		expect(processXmlRequest(requests[0]?.body)).toBe(
			'<spread action="getspreadtransactioninfo"><original><office>1000</office><code>INK</code>' +
				'<number>202600001</number></original></spread>',
		);
	});

	it('spreads a transaction over the same periods', async () => {
		const { spreads, requests } = client(xmlResponse(spreadPostFinal), xmlResponse(spreadPostProvisional));
		const settings = { intermediateAccount: '2500', startPeriod: '2026/01', endPeriod: { year: 2026, number: 2 } };

		expect((await spreads.postFinal('INK', 202600001, settings)).spreadTransactions).toEqual(spreadTransactions);
		await spreads.postProvisional('INK', 202600001, settings);

		expect(processXmlRequest(requests[0]?.body)).toBe(
			'<spread action="postfinal"><original><office>1000</office><code>INK</code><number>202600001</number>' +
				'</original><settings><dim1>2500</dim1><startperiod>2026/01</startperiod><endperiod>2026/02</endperiod>' +
				'</settings></spread>',
		);
		expect(processXmlRequest(requests[1]?.body)).toContain('<spread action="postprovisional">');
	});

	it('spreads a transaction per line', async () => {
		const { spreads, requests } = client(
			xmlResponse(spreadPostFinalByLines),
			xmlResponse(spreadPostProvisionalByLines),
		);
		const settings = {
			intermediateAccount: '2500',
			lines: [
				{ lineId: 2, startPeriod: '2026/01', endPeriod: '2026/02' },
				{ lineId: 4, startPeriod: '2026/03', endPeriod: '2026/05' },
			],
		};

		await spreads.postFinal('INK', 202600001, settings);
		await spreads.postProvisional('INK', 202600001, settings);

		expect(processXmlRequest(requests[0]?.body)).toBe(
			'<spread action="postfinalbylines"><original><office>1000</office><code>INK</code><number>202600001</number>' +
				'</original><settings><dim1>2500</dim1><linessettings>' +
				'<linesettings><lineid>2</lineid><startperiod>2026/01</startperiod><endperiod>2026/02</endperiod></linesettings>' +
				'<linesettings><lineid>4</lineid><startperiod>2026/03</startperiod><endperiod>2026/05</endperiod></linesettings>' +
				'</linessettings></settings></spread>',
		);
		expect(processXmlRequest(requests[1]?.body)).toContain('<spread action="postprovisionalbylines">');
	});

	it('undoes a spread', async () => {
		const { spreads, requests } = client(xmlResponse(spreadUndo));

		await spreads.undo('INK', 202600001);

		expect(processXmlRequest(requests[0]?.body)).toBe(
			'<spread action="undo"><original><office>1000</office><code>INK</code><number>202600001</number></original>' +
				'</spread>',
		);
	});

	it('checks the settings before sending', async () => {
		const { spreads, requests } = client();
		const line = { lineId: 2, startPeriod: '2026/01', endPeriod: '2026/02' };

		await expect(
			spreads.postFinal('INK', 1, { intermediateAccount: '2500', startPeriod: '2026/03', endPeriod: '2026/02' }),
		).rejects.toThrow('End period 2026/02 is before start period 2026/03.');
		await expect(spreads.postFinal('INK', 1, { intermediateAccount: '2500', lines: [] })).rejects.toThrow(
			'need at least one line',
		);
		await expect(spreads.postFinal('INK', 1, { intermediateAccount: '2500', lines: [line, line] })).rejects.toThrow(
			'the same line ID more than once',
		);
		await expect(
			spreads.postFinal('INK', 1, { intermediateAccount: '2500', lines: [{ ...line, lineId: 0 }] }),
		).rejects.toThrow('Line ID must be a whole number of 1 or more');
		await expect(
			spreads.postFinal('INK', 1, { intermediateAccount: '2500', lines: [{ ...line, endPeriod: '2025/12' }] }),
		).rejects.toThrow('End period 2025/12 of line 2 is before start period 2026/01.');
		await expect(
			spreads.postFinal('INK', 1, { intermediateAccount: '', startPeriod: '2026/01', endPeriod: '2026/02' }),
		).rejects.toThrow('is not a code');
		expect(requests).toHaveLength(0);
	});

	it('throws TransactionNotFoundError for an unknown transaction', async () => {
		const { spreads } = client(xmlResponse(spreadNotFound));

		await expect(spreads.get('INK', 202699999)).rejects.toBeInstanceOf(TransactionNotFoundError);
	});

	it('refuses invalid settings in a response', async () => {
		const { spreads } = client(
			xmlResponse(spreadInvalidPeriod),
			xmlResponse(replaced(spreadGet, '<startperiod>2026/01</startperiod>', '<startperiod>2026/03</startperiod>')),
			xmlResponse(replaced(spreadByLines, '<lineid>2</lineid>', '<lineid>0</lineid>')),
		);

		await expect(spreads.get('INK', 202600001)).rejects.toThrow(
			'spread/settings/endperiod is "February", expected a period yyyy/pp.',
		);
		await expect(spreads.get('INK', 202600001)).rejects.toThrow(
			'spread/settings is not valid: End period 2026/02 is before start period 2026/03.',
		);
		await expect(spreads.get('INK', 202600001)).rejects.toThrow(
			'Line ID must be a whole number of 1 or more, 0 given.',
		);
	});

	it('passes other refusals on', async () => {
		const { spreads } = client(
			xmlResponse(
				replaced(
					spreadNotFound,
					'<spread action="getspreadtransactioninfo" result="0">',
					'<spread action="getspreadtransactioninfo" result="0" msgtype="error" msg="Other">',
				),
			),
		);

		await expect(spreads.get('INK', 202699999)).rejects.toBeInstanceOf(ProcessXmlError);
	});
});

describe('sameTransaction', () => {
	it('compares company, day book and number', () => {
		const otherOrganisation = { ...organisation, id: organisation.id.toUpperCase() };

		expect(sameTransaction(memo, { ...memo, company: { organisation: otherOrganisation, code: '1000' } })).toBe(true);
		expect(sameTransaction(memo, { ...memo, number: 202600004 })).toBe(false);
		expect(sameTransaction(memo, { ...memo, company: { organisation, code: '2000' } })).toBe(false);
	});
});
