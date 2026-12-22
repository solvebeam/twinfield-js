import journalSave from '@solvebeam/twinfield-fixtures/soap/journal-transaction-save.xml?raw';
import listOffices from '@solvebeam/twinfield-fixtures/soap/processxml-list-offices.xml?raw';
import { describe, expect, it } from 'vitest';
import { ProcessXmlError, type ProcessXmlMessage, Twinfield } from '../../src/index.js';
import { mockFetch, staticTokens, xmlResponse } from '../helpers.js';

/** The saved journal transaction, with a warning on its date as Twinfield gives it. */
const journalSaveWithWarning = journalSave.replace(
	'&lt;date&gt;',
	'&lt;date msgtype="warning" msg="The date is in another period."&gt;',
);

function processXmlResponse(result: string): Response {
	const escaped = result.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

	return xmlResponse(
		'<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">' +
			'<soap:Body><ProcessXmlStringResponse xmlns="http://www.twinfield.com/">' +
			`<ProcessXmlStringResult>${escaped}</ProcessXmlStringResult>` +
			'</ProcessXmlStringResponse></soap:Body></soap:Envelope>',
	);
}

const saved = '<dimension result="1"><code msgtype="warning" msg="The code is long.">1000</code></dimension>';
const refused = '<dimension result="0"><code msgtype="warning" msg="The code is long.">1000</code></dimension>';

describe('warnings', () => {
	it('passes the warnings of a processed request to onWarnings', async () => {
		const { fetch } = mockFetch(processXmlResponse(saved), xmlResponse(listOffices));
		const calls: (readonly ProcessXmlMessage[])[] = [];
		const twinfield = new Twinfield({ tokens: staticTokens(), fetch, onWarnings: (warnings) => calls.push(warnings) });

		const result = await twinfield.processXml('<dimension><code>1000</code></dimension>');
		await twinfield.processXml('<list><type>offices</type></list>');

		expect(calls).toHaveLength(1);
		expect(calls[0]).toMatchObject([{ type: 'warning', text: 'The code is long.', path: 'dimension/code' }]);
		expect(result.successful).toBe(true);
	});

	it('leaves the warnings of a refused request to the error', async () => {
		const { fetch } = mockFetch(processXmlResponse(refused));
		const calls: unknown[] = [];
		const twinfield = new Twinfield({ tokens: staticTokens(), fetch, onWarnings: (warnings) => calls.push(warnings) });

		await expect(twinfield.processXml('<dimension><code>1000</code></dimension>')).rejects.toThrow(ProcessXmlError);
		expect(calls).toHaveLength(0);
	});

	it('passes the handler on to company() and withoutCompany()', async () => {
		const { fetch } = mockFetch(processXmlResponse(saved), processXmlResponse(saved));
		const calls: string[] = [];
		const twinfield = new Twinfield({ tokens: staticTokens(), fetch, onWarnings: () => calls.push('handler') });

		await twinfield.company('1000').processXml('<dimension />');
		await twinfield.company('1000').withoutCompany().processXml('<dimension />');

		expect(calls).toEqual(['handler', 'handler']);
	});

	it('gives each client of withWarningHandler() its own handler', async () => {
		const { fetch, requests } = mockFetch(
			processXmlResponse(saved),
			processXmlResponse(saved),
			processXmlResponse(saved),
		);
		const calls: string[] = [];
		const twinfield = new Twinfield({ tokens: staticTokens(), fetch, onWarnings: () => calls.push('default') });
		const company = twinfield.company('1000');
		const first = company.withWarningHandler(() => calls.push('first'));
		const silent = company.withWarningHandler(undefined);

		await Promise.all([first.processXml('<dimension />'), silent.processXml('<dimension />')]);
		await company.processXml('<dimension />');

		expect(calls.sort()).toEqual(['default', 'first']);
		expect(first.companyCode).toBe('1000');
		expect(requests[0]?.body).toContain('<CompanyCode>1000</CompanyCode>');
	});

	it('never makes a saved change look failed when the handler throws', async () => {
		const { fetch } = mockFetch(processXmlResponse(saved));
		const twinfield = new Twinfield({
			tokens: staticTokens(),
			fetch,
			onWarnings: () => {
				throw new Error('Handler failed');
			},
		});

		await expect(twinfield.processXml('<dimension />')).resolves.toMatchObject({ successful: true });
	});

	it('gets the warnings of a saved transaction, which create() does not return', async () => {
		const { fetch } = mockFetch(xmlResponse(journalSaveWithWarning));
		const warnings: ProcessXmlMessage[] = [];
		const company = new Twinfield({ tokens: staticTokens(), fetch })
			.company('1000')
			.withWarningHandler((messages) => warnings.push(...messages));

		const transaction = await company.journalTransactions.create({
			dayBook: 'MEMO',
			date: '2026-11-04',
			lines: [
				{ debitCredit: 'debit', dim1: '4008', value: '435.55' },
				{ debitCredit: 'credit', dim1: '1300', dim2: '1000', value: '435.55' },
			],
		});

		expect(transaction.number).toBe(202600004);
		expect(warnings.map(({ text }) => text)).toEqual(['The date is in another period.']);
	});
});
