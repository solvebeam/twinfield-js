import finderRates from '@solvebeam/twinfield-fixtures/soap/finder-rates.xml?raw';
import activate from '@solvebeam/twinfield-fixtures/soap/rate-activate.xml?raw';
import deleted from '@solvebeam/twinfield-fixtures/soap/rate-delete.xml?raw';
import deleteHidden from '@solvebeam/twinfield-fixtures/soap/rate-delete-hidden.xml?raw';
import read from '@solvebeam/twinfield-fixtures/soap/rate-read.xml?raw';
import notFound from '@solvebeam/twinfield-fixtures/soap/rate-read-not-found.xml?raw';
import readQuantity from '@solvebeam/twinfield-fixtures/soap/rate-read-quantity.xml?raw';
import save from '@solvebeam/twinfield-fixtures/soap/rate-save.xml?raw';
import saveError from '@solvebeam/twinfield-fixtures/soap/rate-save-error.xml?raw';
import { describe, expect, it } from 'vitest';
import {
	CompanyError,
	latestRatePrice,
	newRatePriceFrom,
	ProcessXmlError,
	RateAlreadyExistsError,
	type RateInput,
	RateNotFoundError,
	rateInput,
	ratePriceOn,
	Twinfield,
	UnexpectedResponseError,
} from '../../src/index.js';
import { mockFetch, organisation, processXmlRequest, staticTokens, xmlResponse } from '../helpers.js';

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);
	const twinfield = new Twinfield({ tokens: staticTokens(), fetch });

	return { rates: twinfield.company('1000').rates, requests };
}

/** The `<projectrate>` request of a save. */
async function saveRequest(input: RateInput): Promise<string> {
	const { rates, requests } = client(xmlResponse(save), xmlResponse(read));

	await rates.save(input);

	return processXmlRequest(requests[0]?.body);
}

/** XML as it is escaped in the SOAP response. */
function escaped(xml: string): string {
	return xml.replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

const company = { organisation, code: '1000' };

const READ_CONSULT = '<read><type>projectrate</type><office>1000</office><code>CONSULT</code></read>';

const CONSULT: RateInput = {
	code: 'CONSULT',
	name: 'Consultancy',
	type: 'time',
	prices: [{ from: '2025-01-01', internal: '55', external: '95' }],
};

const HEADER =
	'<projectrate><office>1000</office><code>CONSULT</code><name>Consultancy</name><shortname/>' +
	'<type>time</type><unit>1</unit>';

describe('rates', () => {
	it('searches rates with the Finder', async () => {
		const { rates, requests } = client(xmlResponse(finderRates));

		const page = await rates.search('K*').inCode().rateType('quantity').limit(10).get();

		expect(requests[0]?.url).toBe('https://example.twinfield.com/webservices/finder.asmx');
		expect(requests[0]?.body).toContain('<type>TRT</type>');
		expect(requests[0]?.body).toContain('<pattern>K*</pattern>');
		expect(requests[0]?.body).toContain('<field>1</field>');
		expect(requests[0]?.body).toContain('<maxRows>10</maxRows>');
		expect(requests[0]?.body).toMatch(/<string>ratetype<\/string>\s*<string>quantity<\/string>/);
		expect(page).toEqual({
			totalRows: 2,
			items: [
				{ company, code: 'CONSULT', name: 'Consultancy' },
				{ company, code: 'KM', name: 'Kilometres' },
			],
		});
	});

	it('sends no Finder options by default', async () => {
		const { rates, requests } = client(xmlResponse(finderRates));

		await rates.search().get();

		expect(requests[0]?.body).not.toContain('<ArrayOfString>');
	});

	it('reads a time rate', async () => {
		const { rates, requests } = client(xmlResponse(read));

		const rate = await rates.get('CONSULT');

		expect(processXmlRequest(requests[0]?.body)).toBe(READ_CONSULT);
		expect(rate).toEqual({
			company,
			code: 'CONSULT',
			name: 'Consultancy',
			shortName: 'Consult',
			status: 'active',
			inUse: true,
			type: 'time',
			unit: 1,
			currency: 'EUR',
			created: '2025-01-28T18:54:55',
			modified: '2026-03-05T10:15:30',
			touched: 2,
			modifiedBy: 'SUPER',
			prices: [{ id: 2, status: 'active', from: '2025-01-01', until: null, internal: '55.0000', external: '95.0000' }],
		});
	});

	it('reads a quantity rate with its prices sorted by date', async () => {
		const rate = await client(xmlResponse(readQuantity)).rates.get('KM');

		expect(rate).toMatchObject({ type: 'quantity', inUse: false, shortName: null });
		expect(rate.prices.map((price) => price.id)).toEqual([2, 3]);
		expect(rate.prices[0]?.until).toBe('2025-12-31');
		expect(ratePriceOn(rate, '2025-12-31T23:59:00')?.internal).toBe('0.1500');
		expect(ratePriceOn(rate, '2026-01-01')?.internal).toBe('0.1600');
		expect(ratePriceOn(rate, '2999-12-31')?.internal).toBe('0.1600');
		expect(ratePriceOn(rate, '2024-12-31')).toBeUndefined();
		expect(latestRatePrice(rate).id).toBe(3);
	});

	it('throws not found, and finds undefined', async () => {
		const error = await client(xmlResponse(notFound))
			.rates.get('T999')
			.catch((error: unknown) => error);

		expect(error).toBeInstanceOf(RateNotFoundError);
		expect(error).toMatchObject({
			rateCode: 'T999',
			reason: 'Tarief T999 bestaat niet.',
			message: 'Rate T999 not found: Tarief T999 bestaat niet.',
		});
		expect((error as Error).cause).toBeInstanceOf(ProcessXmlError);
		expect(await client(xmlResponse(notFound)).rates.find('T999')).toBeUndefined();
		expect((await client(xmlResponse(read)).rates.find('CONSULT'))?.code).toBe('CONSULT');
		await expect(client(xmlResponse(saveError)).rates.find('CONSULT')).rejects.toBeInstanceOf(ProcessXmlError);
	});

	it.each([
		['an unknown type', '<type>time</type>', '<type>expense</type>', 'projectrate/type is "expense"'],
		['an unknown status', 'status="active" inuse', 'status="archived" inuse', 'projectrate/@status is "archived"'],
		['no inuse', 'inuse="true" ', '', 'projectrate/@inuse'],
		['unit 0', '<unit>1</unit>', '<unit>0</unit>', 'unit of 1 or more'],
		['an empty currency', '>EUR</currency>', '></currency>', 'projectrate/currency is empty'],
		['a price with comma', '<externalrate>95.0000', '<externalrate>95,0000', 'ratechange/externalrate is "95,0000"'],
		['a negative price', '<internalrate>55.0000', '<internalrate>-5.0000', 'ratechange/internalrate is "-5.0000"'],
		['an invalid date', '<begindate>20250101', '<begindate>2025-01-01', 'ratechange/begindate is "2025-01-01"'],
		['an end before the start', '<enddate>29991231', '<enddate>20241231', 'ends on 2024-12-31, before it starts'],
		['a line without ID', ' id="2"', '', 'ratechange/@id'],
		[
			'no prices',
			'<ratechange lastused="" status="active" id="2"><begindate>20250101</begindate><enddate>29991231</enddate>' +
				'<internalrate>55.0000</internalrate><externalrate>95.0000</externalrate></ratechange>',
			'',
			'projectrate/ratechanges has no <ratechange>.',
		],
	])('throws on %s', async (_name, search, replace, message) => {
		const xml = read.replace(escaped(search), escaped(replace));

		expect(xml).not.toBe(read);

		const error = await client(xmlResponse(xml))
			.rates.get('CONSULT')
			.catch((error: unknown) => error);

		expect(error).toBeInstanceOf(UnexpectedResponseError);
		expect((error as Error).message).toContain(message);
	});

	it('throws on overlapping prices', async () => {
		await expect(client(xmlResponse(readQuantity.replace('20251231', '20260101'))).rates.get('KM')).rejects.toThrow(
			'Rate KM has overlapping prices from 2025-01-01 and 2026-01-01.',
		);
	});

	it('saves and reads back', async () => {
		const { rates, requests } = client(xmlResponse(save), xmlResponse(read));

		const rate = await rates.save(CONSULT);

		expect(rate.inUse).toBe(true);
		expect(requests).toHaveLength(2);
		expect(processXmlRequest(requests[0]?.body)).toBe(
			`${HEADER}<ratechanges><ratechange><begindate>20250101</begindate><enddate>29991231</enddate>` +
				'<internalrate>55.0000</internalrate><externalrate>95.0000</externalrate></ratechange></ratechanges>' +
				'</projectrate>',
		);
		expect(processXmlRequest(requests[1]?.body)).toBe(READ_CONSULT);
	});

	it('throws the refusal of Twinfield', async () => {
		const error = await client(xmlResponse(saveError))
			.rates.save({ ...CONSULT, currency: 'XXX' })
			.catch((error: unknown) => error);

		expect(error).toBeInstanceOf(ProcessXmlError);
		expect((error as ProcessXmlError).result.errors()).toMatchObject([
			{ path: 'projectrate/currency', text: 'Valuta XXX bestaat niet.' },
		]);
	});

	it('creates after checking the code is free', async () => {
		const { rates, requests } = client(xmlResponse(notFound), xmlResponse(save), xmlResponse(read));

		expect((await rates.create(CONSULT)).code).toBe('CONSULT');
		expect(requests).toHaveLength(3);
		expect(processXmlRequest(requests[1]?.body)).toContain('<name>Consultancy</name>');
	});

	it('does not create an existing rate', async () => {
		const { rates, requests } = client(xmlResponse(read));

		await expect(rates.create({ ...CONSULT, name: 'Other' })).rejects.toThrow(new RateAlreadyExistsError('CONSULT'));
		expect(requests).toHaveLength(1);
	});

	it('updates with a new price, keeping the line ID', async () => {
		const { rates, requests } = client(xmlResponse(read), xmlResponse(save), xmlResponse(read));

		await rates.update('CONSULT', { newPrice: { from: '2026-07-01', internal: '60', external: '105' } });

		expect(requests).toHaveLength(3);
		expect(processXmlRequest(requests[1]?.body)).toBe(
			'<projectrate><office>1000</office><code>CONSULT</code><name>Consultancy</name><shortname>Consult</shortname>' +
				'<type>time</type><unit>1</unit><currency>EUR</currency><ratechanges>' +
				'<ratechange id="2"><begindate>20250101</begindate><enddate>20260630</enddate>' +
				'<internalrate>55.0000</internalrate><externalrate>95.0000</externalrate></ratechange>' +
				'<ratechange><begindate>20260701</begindate><enddate>29991231</enddate>' +
				'<internalrate>60.0000</internalrate><externalrate>105.0000</externalrate></ratechange>' +
				'</ratechanges></projectrate>',
		);
	});

	it('updates the header, replaces and removes prices', async () => {
		const { rates, requests } = client(xmlResponse(readQuantity), xmlResponse(save), xmlResponse(read));

		await rates.update('KM', {
			name: 'Km',
			shortName: 'km',
			unit: 10,
			prices: [{ from: '2026-01-01', internal: '0.17', external: '0.25' }],
			removePrices: ['2025-01-01'],
		});

		expect(processXmlRequest(requests[1]?.body)).toBe(
			'<projectrate><office>1000</office><code>KM</code><name>Km</name><shortname>km</shortname>' +
				'<type>quantity</type><unit>10</unit><currency>EUR</currency><ratechanges>' +
				'<ratechange id="3"><begindate>20260101</begindate><enddate>29991231</enddate>' +
				'<internalrate>0.1700</internalrate><externalrate>0.2500</externalrate></ratechange>' +
				'<ratechange id="2" status="deleted"><begindate>20250101</begindate><enddate>20251231</enddate>' +
				'<internalrate>0.1500</internalrate><externalrate>0.2300</externalrate></ratechange>' +
				'</ratechanges></projectrate>',
		);
	});

	it('refuses to remove a price the rate does not have', async () => {
		const { rates, requests } = client(xmlResponse(read));

		await expect(rates.update('CONSULT', { removePrices: ['2024-01-01'] })).rejects.toThrow(
			new TypeError('Rate CONSULT has no price from 2024-01-01.'),
		);
		expect(requests).toHaveLength(1);
	});

	it('leaves out a removed price that is not saved yet', async () => {
		const { rates, requests } = client(xmlResponse(read), xmlResponse(save), xmlResponse(read));

		await rates.update('CONSULT', {
			newPrice: { from: '2026-07-01', internal: '60', external: '105' },
			removePrices: ['2026-07-01'],
		});

		expect(processXmlRequest(requests[1]?.body)).not.toContain('20260701');
		expect(processXmlRequest(requests[1]?.body)).not.toContain('deleted');
	});

	it('does not update a missing rate', async () => {
		const { rates, requests } = client(xmlResponse(notFound));

		await expect(rates.update('T999', { name: 'Missing' })).rejects.toBeInstanceOf(RateNotFoundError);
		expect(requests).toHaveLength(1);
	});

	it('keeps all values and line IDs in rateInput', async () => {
		const rate = await client(xmlResponse(readQuantity)).rates.get('KM');

		expect(await saveRequest(rateInput(rate))).toBe(
			'<projectrate><office>1000</office><code>KM</code><name>Kilometres</name><shortname/>' +
				'<type>quantity</type><unit>1</unit><currency>EUR</currency><ratechanges>' +
				'<ratechange id="2"><begindate>20250101</begindate><enddate>20251231</enddate>' +
				'<internalrate>0.1500</internalrate><externalrate>0.2300</externalrate></ratechange>' +
				'<ratechange id="3"><begindate>20260101</begindate><enddate>29991231</enddate>' +
				'<internalrate>0.1600</internalrate><externalrate>0.2300</externalrate></ratechange>' +
				'</ratechanges></projectrate>',
		);
	});

	it.each([
		['deletes', deleted, 'deleted'],
		['hides a rate in use', deleteHidden, 'hidden'],
	])('%s', async (_name, xml, result) => {
		const { rates, requests } = client(xmlResponse(xml));

		expect(await rates.delete('CONSULT')).toBe(result);
		expect(processXmlRequest(requests[0]?.body)).toBe(
			'<projectrate status="deleted"><office>1000</office><code>CONSULT</code></projectrate>',
		);
	});

	it('throws on delete when the rate does not exist or stays active', async () => {
		await expect(client(xmlResponse(notFound)).rates.delete('T999')).rejects.toBeInstanceOf(RateNotFoundError);
		await expect(client(xmlResponse(activate)).rates.delete('CONSULT')).rejects.toThrow(
			new UnexpectedResponseError('Rate CONSULT is still active after deleting it.'),
		);
	});

	it('activates', async () => {
		const { rates, requests } = client(xmlResponse(activate));

		await rates.activate('CONSULT');

		expect(processXmlRequest(requests[0]?.body)).toBe(
			'<projectrate status="active"><office>1000</office><code>CONSULT</code></projectrate>',
		);
	});

	it('needs a company', async () => {
		const { fetch, requests } = mockFetch();
		const rates = new Twinfield({ tokens: staticTokens(), fetch }).rates;

		await expect(rates.get('CONSULT')).rejects.toThrow(
			new CompanyError("Rates belong to a company: use company('1000') first."),
		);
		await expect(rates.save(CONSULT)).rejects.toBeInstanceOf(CompanyError);
		expect(requests).toHaveLength(0);
	});
});

describe('rate input', () => {
	it('writes a new rate with its prices oldest first', async () => {
		expect(
			await saveRequest({
				code: 'KM',
				name: 'Kilometres',
				type: 'quantity',
				shortName: 'km',
				unit: 10,
				currency: 'EUR',
				prices: [
					{ from: '2026-01-01T14:30:00', internal: '0.15', external: '0.23' },
					{ from: '2025-01-01', until: '2025-12-31', internal: '0.155', external: '0.2' },
				],
			}),
		).toBe(
			'<projectrate><office>1000</office><code>KM</code><name>Kilometres</name><shortname>km</shortname>' +
				'<type>quantity</type><unit>10</unit><currency>EUR</currency><ratechanges>' +
				'<ratechange><begindate>20250101</begindate><enddate>20251231</enddate>' +
				'<internalrate>0.1550</internalrate><externalrate>0.2000</externalrate></ratechange>' +
				'<ratechange><begindate>20260101</begindate><enddate>29991231</enddate>' +
				'<internalrate>0.1500</internalrate><externalrate>0.2300</externalrate></ratechange>' +
				'</ratechanges></projectrate>',
		);
	});

	it('replaces a price with the same start date and keeps its ID', async () => {
		expect(
			await saveRequest({
				...CONSULT,
				prices: [
					{ id: 7, from: '2025-01-01', internal: '55', external: '95' },
					{ from: '2025-01-01', internal: '56', external: '96' },
				],
			}),
		).toContain(
			'<ratechanges><ratechange id="7"><begindate>20250101</begindate><enddate>29991231</enddate>' +
				'<internalrate>56.0000</internalrate><externalrate>96.0000</externalrate></ratechange></ratechanges>',
		);
	});

	it('accepts adjacent prices and clears an empty short name', async () => {
		const body = await saveRequest({
			...CONSULT,
			shortName: '',
			prices: [
				{ from: '2025-01-01', until: '2025-12-31', internal: '55', external: '95' },
				{ from: '2026-01-01', internal: '60', external: '105' },
			],
		});

		expect(body.match(/<ratechange>/g)).toHaveLength(2);
		expect(body).toContain('<shortname/>');
	});

	it('ends the open price with newRatePriceFrom', () => {
		const input = newRatePriceFrom(
			{
				...CONSULT,
				prices: [
					{ id: 1, from: '2024-01-01', until: '2024-12-31', internal: '50', external: '90' },
					{ id: 2, from: '2025-01-01', internal: '55', external: '95' },
					{ id: 3, from: '2023-01-01', internal: '1', external: '1', status: 'deleted' },
				],
			},
			{ from: '2026-03-01', internal: '60', external: '105' },
		);

		expect(input.prices).toEqual([
			{ id: 1, from: '2024-01-01', until: '2024-12-31', internal: '50', external: '90' },
			{ id: 2, from: '2025-01-01', until: '2026-02-28', internal: '55', external: '95' },
			{ id: 3, from: '2023-01-01', internal: '1', external: '1', status: 'deleted' },
			{ from: '2026-03-01', internal: '60', external: '105' },
		]);
	});

	it('replaces the open price on its start date, and adds a price to a rate without prices', async () => {
		expect(
			await saveRequest(
				newRatePriceFrom(
					{ ...CONSULT, prices: [{ id: 2, from: '2025-01-01', internal: '55', external: '95' }] },
					{ from: '2025-01-01', internal: '60', external: '105' },
				),
			),
		).toContain(
			'<ratechanges><ratechange id="2"><begindate>20250101</begindate><enddate>29991231</enddate>' +
				'<internalrate>60.0000</internalrate><externalrate>105.0000</externalrate></ratechange></ratechanges>',
		);
		expect(
			newRatePriceFrom({ ...CONSULT, prices: [] }, { from: '2026-01-01', internal: '1', external: '2' }).prices,
		).toEqual([{ from: '2026-01-01', internal: '1', external: '2' }]);
	});

	it('refuses a new price before the open price', () => {
		expect(() =>
			newRatePriceFrom(
				{ ...CONSULT, prices: [{ id: 2, from: '2025-01-01', internal: '55', external: '95' }] },
				{ from: '2024-07-01', internal: '60', external: '105' },
			),
		).toThrow('The current price starts on 2025-01-01, after 2024-07-01');
	});

	it.each<[string, RateInput, ErrorConstructor, string]>([
		['a lowercase code', { ...CONSULT, code: 'km' }, TypeError, '"km" is not a code'],
		['an empty name', { ...CONSULT, name: '' }, TypeError, 'Rate name must not be empty.'],
		['a long name', { ...CONSULT, name: 'x'.repeat(41) }, TypeError, 'Rate name must be at most 40'],
		['a long short name', { ...CONSULT, shortName: 'x'.repeat(21) }, TypeError, 'Rate short name must be at most 20'],
		['unit 0', { ...CONSULT, unit: 0 }, RangeError, 'Rate unit must be a whole number of 1 or more, 0 given.'],
		['an invalid currency', { ...CONSULT, currency: 'eur' }, TypeError, '"eur" is not a code'],
		[
			'a price with comma',
			{ ...CONSULT, prices: [{ from: '2025-01-01', internal: '0,15', external: '0.23' }] },
			TypeError,
			'"0,15" is not a unit price',
		],
		['no prices', { ...CONSULT, prices: [] }, TypeError, 'Rate CONSULT needs at least one price.'],
		[
			'only a deleted price',
			{ ...CONSULT, prices: [{ id: 2, from: '2025-01-01', internal: '55', external: '95', status: 'deleted' }] },
			TypeError,
			'Rate CONSULT needs at least one price.',
		],
		[
			'overlapping prices',
			{
				...CONSULT,
				prices: [
					{ from: '2025-01-01', internal: '55', external: '95' },
					{ from: '2026-01-01', internal: '60', external: '105' },
				],
			},
			TypeError,
			'Rate CONSULT: the price from 2026-01-01 overlaps the price from 2025-01-01 (without end date; use newPrice).',
		],
		[
			'overlapping closed prices',
			{
				...CONSULT,
				prices: [
					{ from: '2025-01-01', until: '2026-01-01', internal: '55', external: '95' },
					{ from: '2026-01-01', internal: '60', external: '105' },
				],
			},
			TypeError,
			'overlaps the price from 2025-01-01.',
		],
		[
			'a price that ends before it starts',
			{ ...CONSULT, prices: [{ from: '2025-01-01', until: '2024-12-31', internal: '55', external: '95' }] },
			TypeError,
			'cannot end on 2024-12-31, before it starts',
		],
		[
			'a deleted price without ID',
			{
				...CONSULT,
				prices: [
					{ from: '2025-01-01', internal: '55', external: '95' },
					{ from: '2024-01-01', until: '2024-12-31', internal: '50', external: '90', status: 'deleted' },
				],
			},
			TypeError,
			'the deleted price from 2024-01-01 needs its line ID',
		],
		[
			'an invalid date',
			{ ...CONSULT, prices: [{ from: '01-01-2025', internal: '55', external: '95' }] },
			TypeError,
			'Price start date must be',
		],
	])('refuses %s without sending', async (_name, input, ErrorClass, message) => {
		const { rates, requests } = client();
		const error = await rates.save(input).catch((error: unknown) => error);

		expect(error).toBeInstanceOf(ErrorClass);
		expect((error as Error).message).toContain(message);
		expect(requests).toHaveLength(0);
	});
});
