import deleted from '@solvebeam/twinfield-fixtures/soap/currency-delete.xml?raw';
import deleteStillActive from '@solvebeam/twinfield-fixtures/soap/currency-delete-still-active.xml?raw';
import read from '@solvebeam/twinfield-fixtures/soap/currency-read.xml?raw';
import readGbp from '@solvebeam/twinfield-fixtures/soap/currency-read-gbp.xml?raw';
import readInvalidRate from '@solvebeam/twinfield-fixtures/soap/currency-read-invalid-rate.xml?raw';
import readNoRates from '@solvebeam/twinfield-fixtures/soap/currency-read-no-rates.xml?raw';
import readUnknownStatus from '@solvebeam/twinfield-fixtures/soap/currency-read-unknown-status.xml?raw';
import readWrapped from '@solvebeam/twinfield-fixtures/soap/currency-read-wrapped.xml?raw';
import save from '@solvebeam/twinfield-fixtures/soap/currency-save.xml?raw';
import saveError from '@solvebeam/twinfield-fixtures/soap/currency-save-error.xml?raw';
import finder from '@solvebeam/twinfield-fixtures/soap/finder-currencies.xml?raw';
import finderUsd from '@solvebeam/twinfield-fixtures/soap/finder-currencies-usd.xml?raw';
import finderUsdt from '@solvebeam/twinfield-fixtures/soap/finder-currencies-usdt.xml?raw';
import { describe, expect, it } from 'vitest';
import {
	CompanyError,
	type Currency,
	CurrencyAlreadyExistsError,
	type CurrencyInput,
	CurrencyNotFoundError,
	currencyInput,
	currencyRateOn,
	latestCurrencyRate,
	ProcessXmlError,
	Twinfield,
	toExchangeRate,
	UnexpectedResponseError,
} from '../../src/index.js';
import { mockFetch, organisation, processXmlRequest, staticTokens, xmlResponse } from '../helpers.js';

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);
	const twinfield = new Twinfield({ tokens: staticTokens(), fetch });

	return { currencies: twinfield.company('1000').currencies, requests };
}

/** The `<currency>` request of a save. */
async function saveRequest(input: CurrencyInput): Promise<string> {
	const { currencies, requests } = client(xmlResponse(save), xmlResponse(readGbp));

	await currencies.save(input);

	return processXmlRequest(requests[0]?.body);
}

const company = { organisation, code: '1000' };

const READ_USD = '<currency><office>1000</office><code>USD</code></currency>';

function usd(rates: Record<string, string>): Currency {
	return {
		company,
		code: 'USD',
		name: 'US dollar',
		shortName: '$',
		status: 'active',
		rates: Object.entries(rates)
			.map(([startDate, rate]) => ({ startDate, rate }))
			.sort((a, b) => a.startDate.localeCompare(b.startDate)),
	};
}

describe('currencies', () => {
	it('searches currencies with the Finder', async () => {
		const { currencies, requests } = client(xmlResponse(finder));

		const page = await currencies.search('U*').inName().limit(10).offset(20).get();

		expect(requests[0]?.url).toBe('https://example.twinfield.com/webservices/finder.asmx');
		expect(requests[0]?.body).toContain('<type>CUR</type>');
		expect(requests[0]?.body).toContain('<pattern>U*</pattern>');
		expect(requests[0]?.body).toContain('<field>2</field>');
		expect(requests[0]?.body).toContain('<firstRow>21</firstRow>');
		expect(requests[0]?.body).toContain('<maxRows>10</maxRows>');
		expect(requests[0]?.body).not.toContain('<ArrayOfString>');
		expect(page).toEqual({
			totalRows: 2,
			items: [
				{ company, code: 'EUR', name: 'Euro' },
				{ company, code: 'USD', name: 'US dollar' },
			],
		});
	});

	it('reads a currency after checking the Finder', async () => {
		const { currencies, requests } = client(xmlResponse(finderUsd), xmlResponse(read));

		const currency = await currencies.get('USD');

		expect(requests).toHaveLength(2);
		expect(requests[0]?.body).toContain('<pattern>USD</pattern>');
		expect(requests[0]?.body).toContain('<field>1</field>');
		expect(processXmlRequest(requests[1]?.body)).toBe(READ_USD);
		expect(currency).toEqual({
			company,
			code: 'USD',
			name: 'US dollar',
			shortName: '$',
			status: 'active',
			rates: [
				{ startDate: '2026-01-01', rate: '1.085' },
				{ startDate: '2026-07-01', rate: '1.0912' },
			],
		});
		expect(currencyRateOn(currency, '2026-03-15')?.rate).toBe('1.085');
	});

	it('reads a currency in a <currencies> element', async () => {
		expect((await client(xmlResponse(finderUsd), xmlResponse(readWrapped)).currencies.get('USD')).code).toBe('USD');
	});

	it.each([
		['another root', read.replaceAll('currency', 'article'), 'Expected <currency>, got <article>.'],
		[
			'two currencies',
			readWrapped.replace('&lt;/currencies&gt;', '&lt;currency/&gt;&lt;/currencies&gt;'),
			'Expected one <currency> in <currencies>, got 2.',
		],
		[
			'an invalid rate',
			readInvalidRate,
			'currency/rates/rate/rate is "1,085", expected a positive exchange rate, e.g. 1.0850.',
		],
		[
			'an empty start date',
			readInvalidRate.replace('20260101', ''),
			'currency/rates/rate/startdate is "", expected a date yyyymmdd.',
		],
		['an unknown status', readUnknownStatus, 'currency/@status is "hide", expected one of active, deleted.'],
		['two rates on a day', read.replace('20260701', '20260101'), 'Currency USD has more than one rate on 2026-01-01.'],
	])('throws on %s', async (_name, xml, message) => {
		const error = await client(xmlResponse(finderUsd), xmlResponse(xml))
			.currencies.get('USD')
			.catch((error: unknown) => error);

		expect(error).toBeInstanceOf(UnexpectedResponseError);
		expect((error as Error).message).toBe(message);
	});

	it('reads a currency without rates and short name', async () => {
		const eur = await client(xmlResponse(finder), xmlResponse(readNoRates)).currencies.get('EUR');

		expect(eur.shortName).toBeNull();
		expect(eur.rates).toEqual([]);
		expect(latestCurrencyRate(eur)).toBeUndefined();
	});

	it('does not read a code that is not in the Finder: the read would create it', async () => {
		// USDT matches the search on USD, but is not the same code.
		const { currencies, requests } = client(xmlResponse(finderUsdt));

		await expect(currencies.get('USD')).rejects.toThrow(new CurrencyNotFoundError('USD'));
		expect(requests).toHaveLength(1);
		expect(await client(xmlResponse(finderUsdt)).currencies.find('USD')).toBeUndefined();
		expect((await client(xmlResponse(finderUsd), xmlResponse(read)).currencies.find('USD'))?.code).toBe('USD');
	});

	it('passes on other errors from find', async () => {
		await expect(client(new Response('Oops', { status: 500 })).currencies.find('USD')).rejects.not.toBeInstanceOf(
			CurrencyNotFoundError,
		);
	});

	it('checks whether a currency exists', async () => {
		const { currencies } = client(xmlResponse(finderUsd), xmlResponse(finderUsdt));

		expect(await currencies.exists('USD')).toBe(true);
		expect(await currencies.exists('USD')).toBe(false);
	});

	it('creates a currency and reads it back', async () => {
		const { currencies, requests } = client(xmlResponse(finder), xmlResponse(save), xmlResponse(readGbp));

		const gbp = await currencies.create({
			code: 'GBP',
			name: 'Pound sterling',
			shortName: '£',
			rates: [{ startDate: '2026-01-01', rate: '0.8650' }],
		});

		expect(requests).toHaveLength(3);
		expect(processXmlRequest(requests[1]?.body)).toBe(
			'<currency><office>1000</office><code>GBP</code><name>Pound sterling</name><shortname>£</shortname>' +
				'<rates><rate><startdate>20260101</startdate><rate>0.865</rate></rate></rates></currency>',
		);
		expect(processXmlRequest(requests[2]?.body)).toBe('<currency><office>1000</office><code>GBP</code></currency>');
		expect(latestCurrencyRate(gbp)?.rate).toBe('0.865');
	});

	it('does not create an existing currency', async () => {
		const { currencies, requests } = client(xmlResponse(finderUsd));

		await expect(currencies.create({ code: 'USD', name: 'US dollar' })).rejects.toThrow(
			new CurrencyAlreadyExistsError('USD'),
		);
		expect(requests).toHaveLength(1);
		await expect(currencies.create({ code: 'usd', name: 'US dollar' })).rejects.toThrow(TypeError);
		expect(requests).toHaveLength(1);
	});

	it('updates a currency with all its rates', async () => {
		const { currencies, requests } = client(
			xmlResponse(finderUsd),
			xmlResponse(read),
			xmlResponse(save),
			xmlResponse(read),
		);

		await currencies.update('USD', {
			rates: [{ startDate: '2026-10-01', rate: '1.1' }],
			removeRates: ['2026-07-01', '2025-01-01'],
		});

		expect(requests).toHaveLength(4);
		expect(processXmlRequest(requests[2]?.body)).toBe(
			'<currency><office>1000</office><code>USD</code><name>US dollar</name><shortname>$</shortname><rates>' +
				'<rate><startdate>20260101</startdate><rate>1.085</rate></rate>' +
				'<rate><startdate>20261001</startdate><rate>1.1</rate></rate>' +
				'<rate status="deleted"><startdate>20250101</startdate></rate>' +
				'<rate status="deleted"><startdate>20260701</startdate><rate>1.0912</rate></rate>' +
				'</rates></currency>',
		);
	});

	it('updates the name and clears the short name', async () => {
		const { currencies, requests } = client(
			xmlResponse(finderUsd),
			xmlResponse(read),
			xmlResponse(save),
			xmlResponse(read),
		);

		await currencies.update('USD', { name: 'Dollar', shortName: null });

		expect(processXmlRequest(requests[2]?.body)).toMatch(/<name>Dollar<\/name><shortname\/><rates>/);
	});

	it('does not update an unknown currency', async () => {
		await expect(client(xmlResponse(finderUsdt)).currencies.update('USD', { name: 'Dollar' })).rejects.toThrow(
			CurrencyNotFoundError,
		);
	});

	it('throws the refusal of Twinfield, without checking the Finder', async () => {
		const { currencies, requests } = client(xmlResponse(saveError));

		const error = await currencies.save({ code: 'GBP', name: 'Pound sterling' }).catch((error: unknown) => error);

		expect(error).toBeInstanceOf(ProcessXmlError);
		expect((error as ProcessXmlError).result.errors()[0]).toMatchObject({
			path: 'currency/name',
			text: 'Naam is te lang.',
		});
		expect(requests).toHaveLength(1);
	});

	it('deletes a currency', async () => {
		const { currencies, requests } = client(xmlResponse(finderUsd), xmlResponse(deleted));

		await currencies.delete('USD');

		expect(processXmlRequest(requests[1]?.body)).toBe(
			'<currency status="deleted"><office>1000</office><code>USD</code></currency>',
		);
	});

	it('does not delete an unknown currency', async () => {
		await expect(client(xmlResponse(finderUsdt)).currencies.delete('USD')).rejects.toThrow(CurrencyNotFoundError);
	});

	it('throws when a currency is still active after deleting it', async () => {
		await expect(
			client(xmlResponse(finderUsd), xmlResponse(deleteStillActive)).currencies.delete('USD'),
		).rejects.toThrow(new UnexpectedResponseError('Currency USD is still active after deleting it.'));
	});

	it('needs a company', async () => {
		const { fetch, requests } = mockFetch();
		const currencies = new Twinfield({ tokens: staticTokens(), fetch }).currencies;

		await expect(currencies.save({ code: 'USD', name: 'US dollar' })).rejects.toThrow(
			new CompanyError("Currencies belong to a company: use company('1000') first."),
		);
		await expect(currencies.get('USD')).rejects.toBeInstanceOf(CompanyError);
		await expect(currencies.delete('USD')).rejects.toBeInstanceOf(CompanyError);
		expect(requests).toHaveLength(0);
	});
});

describe('currency input', () => {
	it('writes the minimal request', async () => {
		expect(await saveRequest({ code: 'USD', name: 'US dollar' })).toBe(
			'<currency><office>1000</office><code>USD</code><name>US dollar</name><shortname/></currency>',
		);
	});

	it('writes the rates oldest first; a later rate on the same day wins', async () => {
		expect(
			await saveRequest({
				code: 'USD',
				name: 'US dollar',
				shortName: '$',
				rates: [
					{ startDate: '2026-07-01', rate: '1.0912' },
					{ startDate: '2026-01-01', rate: '1.0850' },
					{ startDate: '2026-01-01T15:30:00', rate: '1.0900' },
					{ startDate: '2025-01-01', status: 'deleted' },
				],
			}),
		).toBe(
			'<currency><office>1000</office><code>USD</code><name>US dollar</name><shortname>$</shortname><rates>' +
				'<rate><startdate>20260101</startdate><rate>1.09</rate></rate>' +
				'<rate><startdate>20260701</startdate><rate>1.0912</rate></rate>' +
				'<rate status="deleted"><startdate>20250101</startdate></rate>' +
				'</rates></currency>',
		);
	});

	it('escapes values and clears an empty short name', async () => {
		expect(await saveRequest({ code: 'USD', name: 'Dollar & cents', shortName: '<$>' })).toContain(
			'<name>Dollar &amp; cents</name><shortname>&lt;$&gt;</shortname>',
		);
		expect(await saveRequest({ code: 'USD', name: 'US dollar', shortName: '' })).toContain('<shortname/>');
	});

	it.each<[string, CurrencyInput, string]>([
		['an invalid code', { code: 'usd', name: 'US dollar' }, '"usd" is not a code'],
		['an empty name', { code: 'USD', name: '' }, 'Currency name must not be empty.'],
		[
			'an invalid rate',
			{ code: 'USD', name: 'US dollar', rates: [{ startDate: '2026-01-01', rate: '1,085' }] },
			'"1,085" is not an exchange rate',
		],
		[
			'no rate',
			{ code: 'USD', name: 'US dollar', rates: [{ startDate: '2026-01-01' }] },
			'Rate of currency USD on 2026-01-01 needs a rate.',
		],
		[
			'an invalid start date',
			{ code: 'USD', name: 'US dollar', rates: [{ startDate: '2026-02-30', rate: '1' }] },
			'Rate start date must be yyyy-mm-dd',
		],
	])('refuses %s without sending', async (_name, input, message) => {
		const { currencies, requests } = client();
		const error = await currencies.save(input).catch((error: unknown) => error);

		expect(error).toBeInstanceOf(TypeError);
		expect((error as Error).message).toContain(message);
		expect(requests).toHaveLength(0);
	});

	it('keeps all values and rates in currencyInput', () => {
		expect(currencyInput(usd({ '2026-07-01': '1.0912', '2026-01-01': '1.085' }))).toEqual({
			code: 'USD',
			name: 'US dollar',
			shortName: '$',
			rates: [
				{ startDate: '2026-01-01', rate: '1.085' },
				{ startDate: '2026-07-01', rate: '1.0912' },
			],
		});
	});
});

describe('currency rates', () => {
	it('finds the rate on a date', () => {
		const currency = usd({ '2026-07-01': '1.0912', '2026-01-01': '1.085' });

		expect(currencyRateOn(currency, '2025-12-31')).toBeUndefined();
		expect(currencyRateOn(currency, '2026-01-01')?.rate).toBe('1.085');
		expect(currencyRateOn(currency, '2026-06-30T23:59:00')?.rate).toBe('1.085');
		expect(currencyRateOn(currency, '2026-07-01')?.rate).toBe('1.0912');
		expect(currencyRateOn(currency, '2030-01-01')?.rate).toBe('1.0912');
		expect(currencyRateOn(usd({}), '2026-01-01')).toBeUndefined();
		expect(latestCurrencyRate(currency)?.rate).toBe('1.0912');
		expect(() => currencyRateOn(currency, '15-03-2026')).toThrow(TypeError);
	});

	it.each([
		['0.8282', '0.8282'],
		['1.0850000000', '1.085'],
		['12', '12'],
		['12.000', '12'],
		['007.50', '7.5'],
		['0.000123456789', '0.000123456789'],
	])('normalises the exchange rate %s', (rate, expected) => {
		expect(toExchangeRate(rate)).toBe(expected);
	});

	it.each(['1,08', '1e3', '0', '0.000', '-1.5', '', 'abc', '.5'])('refuses the exchange rate "%s"', (rate) => {
		expect(() => toExchangeRate(rate)).toThrow(TypeError);
	});
});
