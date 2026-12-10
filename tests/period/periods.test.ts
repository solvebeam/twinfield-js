import yearNotFound from '@solvebeam/twinfield-fixtures/soap/period-fault-year-not-found.xml?raw';
import periods from '@solvebeam/twinfield-fixtures/soap/period-periods.xml?raw';
import missingName from '@solvebeam/twinfield-fixtures/soap/period-periods-missing-name.xml?raw';
import withoutNames from '@solvebeam/twinfield-fixtures/soap/period-periods-without-names.xml?raw';
import processResponse from '@solvebeam/twinfield-fixtures/soap/period-process.xml?raw';
import years from '@solvebeam/twinfield-fixtures/soap/period-years.xml?raw';
import { describe, expect, it } from 'vitest';
import {
	CommandQueryFaultError,
	formatPeriod,
	isPeriodBefore,
	PeriodNotFoundError,
	parsePeriod,
	periodOf,
	samePeriod,
	Twinfield,
	UnexpectedResponseError,
} from '../../src/index.js';
import { mockFetch, organisation, staticTokens, xmlResponse } from '../helpers.js';

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);

	return { periods: new Twinfield({ tokens: staticTokens(), fetch }).company('1000').periods, requests };
}

/** The `<Query>` or `<Command>` element of the request. */
function message(body: string | undefined): string {
	return /<s:Body>(.*)<\/s:Body>/.exec(body ?? '')?.[1] ?? '';
}

const company = { organisation, code: '1000' };

describe('Period', () => {
	it('builds, parses, formats and compares periods', () => {
		expect(periodOf(2026, 3)).toEqual({ year: 2026, number: 3 });
		expect(parsePeriod('2026/3')).toEqual({ year: 2026, number: 3 });
		expect(formatPeriod(parsePeriod('2026/03'))).toBe('2026/03');
		expect(samePeriod(periodOf(2026, 3), parsePeriod('2026/03'))).toBe(true);
		expect(isPeriodBefore(periodOf(2025, 12), periodOf(2026, 1))).toBe(true);
		expect(isPeriodBefore(periodOf(2026, 1), periodOf(2026, 1))).toBe(false);
		expect(() => periodOf(2026, 100)).toThrow(RangeError);
		expect(() => parsePeriod('2026-03')).toThrow('"2026-03" is not a period yyyy/p or yyyy/pp.');
	});
});

describe('periods', () => {
	it('lists the years', async () => {
		const { periods, requests } = client(xmlResponse(years));

		expect(await periods.years()).toEqual([2023, 2024, 2025]);
		expect(message(requests[0]?.body)).toContain('i:type="a:GetYears"></Query>');
	});

	it('lists the periods of a year', async () => {
		const { periods: resource, requests } = client(xmlResponse(periods));

		expect(await resource.list(2025)).toEqual([
			{ company, period: { year: 2025, number: 0 }, name: 'Openingsbalans 2025', endDate: null, open: true },
			{ company, period: { year: 2025, number: 1 }, name: 'januari 2025', endDate: '2025-01-31', open: false },
			{ company, period: { year: 2025, number: 2 }, name: 'februari 2025', endDate: '2025-02-28', open: true },
			{
				company,
				period: { year: 2025, number: 55 },
				name: 'Voorafgaande journaalposten 2025',
				endDate: null,
				open: true,
			},
		]);
		expect(message(requests[0]?.body)).toContain('i:type="a:GetPeriods"><a:Year>2025</a:Year></Query>');
	});

	it('gives null for periods without a name, and refuses a missing name', async () => {
		const names = (await client(xmlResponse(withoutNames)).periods.list(2010)).map((details) => details.name);

		expect(names).toEqual([null, null, null]);
		await expect(client(xmlResponse(missingName)).periods.list(2025)).rejects.toThrow(
			new UnexpectedResponseError('GetPeriodsResult/Periods/Period[1]/Name is missing.'),
		);
	});

	it('gets one period', async () => {
		const { periods: resource } = client(xmlResponse(periods), xmlResponse(periods));

		expect((await resource.get('2025/01')).open).toBe(false);
		expect((await resource.get({ year: 2025, number: 2 })).name).toBe('februari 2025');
	});

	it('throws PeriodNotFoundError for an unknown year or period', async () => {
		const { periods: resource } = client(
			xmlResponse(yearNotFound, { status: 500 }),
			xmlResponse(periods),
			xmlResponse(periods),
		);

		const error = await resource.get('1901/01').catch((error: unknown) => error);

		expect(error).toBeInstanceOf(PeriodNotFoundError);
		expect((error as PeriodNotFoundError).message).toBe('Period 1901/01 not found.');
		expect((error as Error).cause).toBeInstanceOf(CommandQueryFaultError);
		await expect(resource.get('2025/03')).rejects.toThrow(PeriodNotFoundError);
		expect(await resource.find('2025/03')).toBeUndefined();
	});

	it('sends the commands with their fields in WSDL order', async () => {
		const { periods: resource, requests } = client(...Array.from({ length: 7 }, () => xmlResponse(processResponse)));

		await resource.createYear(12);
		await resource.changeEndDate('2025/01', '2025-01-31');
		await resource.changeName('2025/01', 'January');
		await resource.open('2025/01');
		await resource.close(periodOf(2025, 1));
		await resource.resetYears(2026, 12);
		await resource.deleteYear(2024);

		expect(requests.map((request) => request.headers.get('SOAPAction'))).toEqual(
			Array(7).fill('"http://www.twinfield.com/PeriodService/Process"'),
		);
		expect(requests.map((request) => message(request.body).replace(/^<Command [^>]*>|<\/Command>$/g, ''))).toEqual([
			'<a:NumberOfPeriods>12</a:NumberOfPeriods>',
			'<a:EndDate>2025-01-31T00:00:00</a:EndDate><a:PeriodNumber>1</a:PeriodNumber><a:Year>2025</a:Year>',
			'<a:Name>January</a:Name><a:PeriodNumber>1</a:PeriodNumber><a:Year>2025</a:Year>',
			'<a:PeriodNumber>1</a:PeriodNumber><a:Year>2025</a:Year>',
			'<a:PeriodNumber>1</a:PeriodNumber><a:Year>2025</a:Year>',
			'<a:NewNumberOfPeriods>12</a:NewNumberOfPeriods><a:NewYear>2026</a:NewYear>',
			'<a:Year>2024</a:Year>',
		]);
		expect(message(requests[3]?.body)).toContain('i:type="a:OpenPeriod"');
	});

	it('checks its arguments before the request', async () => {
		const { periods: resource, requests } = client();

		await expect(resource.createYear(0)).rejects.toThrow(RangeError);
		await expect(resource.changeEndDate('2025/01', '31-01-2025')).rejects.toThrow(TypeError);
		await expect(resource.changeName('2025/01', '')).rejects.toThrow('Period name must not be empty.');
		await expect(resource.open('2025-01')).rejects.toThrow(RangeError);
		expect(requests).toHaveLength(0);
	});
});
