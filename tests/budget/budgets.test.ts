import notFound from '@solvebeam/twinfield-fixtures/soap/budget-fault-not-found.xml?raw';
import totals from '@solvebeam/twinfield-fixtures/soap/budget-totals.xml?raw';
import empty from '@solvebeam/twinfield-fixtures/soap/budget-totals-empty.xml?raw';
import groupGap from '@solvebeam/twinfield-fixtures/soap/budget-totals-group-gap.xml?raw';
import invalidAmount from '@solvebeam/twinfield-fixtures/soap/budget-totals-invalid-amount.xml?raw';
import finderBudgets from '@solvebeam/twinfield-fixtures/soap/finder-budgets.xml?raw';
import { describe, expect, it } from 'vitest';
import { BudgetNotFoundError, CommandQueryFaultError, CompanyError, Twinfield } from '../../src/index.js';
import { mockFetch, organisation, staticTokens, xmlResponse } from '../helpers.js';

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);

	return { twinfield: new Twinfield({ tokens: staticTokens(), fetch }), requests };
}

function budgets(...responses: Response[]) {
	const { twinfield, requests } = client(...responses);

	return { budgets: twinfield.company('1000').budgets, requests };
}

/** The `<Query>` element of the request. */
function message(body: string | undefined): string {
	return /<s:Body>(.*)<\/s:Body>/.exec(body ?? '')?.[1] ?? '';
}

const company = { organisation, code: '1000' };

describe('budgets', () => {
	it('searches budgets', async () => {
		const { budgets: resource, requests } = budgets(xmlResponse(finderBudgets));

		const page = await resource.search('0*').get();

		expect(page.items.slice(0, 2)).toEqual([
			{ company, code: '001', name: 'Budget 2025' },
			{ company, code: '002', name: 'Forecast 2025' },
		]);
		expect(requests[0]?.body).toContain('<type>BDS</type>');
		expect(requests[0]?.body).toContain('<pattern>0*</pattern>');
	});

	it('reads the totals with the defaults', async () => {
		const { budgets: resource, requests } = budgets(xmlResponse(totals));

		const lines = await resource.totals('001', 2025);

		expect(lines).toHaveLength(4);
		expect(lines[0]).toEqual({
			company,
			year: 2025,
			period: 1,
			generalLedgerAccount: '8000',
			groups: ['3', 'RES80', 'OMZ800'],
			dimension2: null,
			dimension3: null,
			budget: { debit: '0', credit: '15000.0000', total: '-15000.0000' },
			actual: { debit: '0.0000', credit: '12500.0000', total: '-12500.0000' },
		});
		expect(lines[2]?.groups).toEqual([]);
		expect(lines[3]).toMatchObject({ dimension2: 'KPL100', dimension3: 'P0001' });
		expect(requests[0]?.url).toContain('/webservices/BudgetService.svc');
		expect(message(requests[0]?.body)).toContain(
			'i:type="a:GetBudgetByProfitAndLoss"><a:Code>001</a:Code><a:IncludeFinal>true</a:IncludeFinal>' +
				'<a:IncludeProvisional>true</a:IncludeProvisional><a:PeriodFrom>0</a:PeriodFrom><a:PeriodTo>55</a:PeriodTo>' +
				'<a:Year>2025</a:Year></Query>',
		);
	});

	it('sends the filters in WSDL order', async () => {
		const { budgets: resource, requests } = budgets(xmlResponse(empty), xmlResponse(empty), xmlResponse(empty));

		expect(
			await resource.totals('001', 2025, {
				by: 'project',
				periods: { from: 1, to: 6 },
				generalLedgerAccounts: { from: '8000', to: '8999' },
				dimension2: 'KPL100',
				dimension3: { from: 'P0001', to: 'P0099' },
				transactions: 'final',
				regime: 'Fiscal',
			}),
		).toEqual([]);
		await resource.totals('001', 2025, { by: 'costCenter', periods: 3, transactions: 'provisional' });

		expect(message(requests[0]?.body)).toContain(
			'i:type="a:GetBudgetByProject"><a:Code>001</a:Code><a:Dim1From>8000</a:Dim1From><a:Dim1To>8999</a:Dim1To>' +
				'<a:Dim2From>KPL100</a:Dim2From><a:Dim2To>KPL100</a:Dim2To><a:Dim3From>P0001</a:Dim3From>' +
				'<a:Dim3To>P0099</a:Dim3To><a:IncludeFinal>true</a:IncludeFinal>' +
				'<a:IncludeProvisional>false</a:IncludeProvisional><a:PeriodFrom>1</a:PeriodFrom><a:PeriodTo>6</a:PeriodTo>' +
				'<a:Regime>Fiscal</a:Regime><a:Year>2025</a:Year></Query>',
		);
		expect(message(requests[1]?.body)).toContain(
			'i:type="a:GetBudgetByCostCenter"><a:Code>001</a:Code><a:IncludeFinal>false</a:IncludeFinal>' +
				'<a:IncludeProvisional>true</a:IncludeProvisional><a:PeriodFrom>3</a:PeriodFrom><a:PeriodTo>3</a:PeriodTo>',
		);
	});

	it('checks its arguments before sending', async () => {
		const { twinfield, requests } = client();
		const resource = twinfield.company('1000').budgets;

		await expect(resource.totals('', 2025)).rejects.toThrow('Budget code must not be empty.');
		await expect(resource.totals('001', 25)).rejects.toThrow(
			'Year must be a whole number from 1000 to 9999, 25 given.',
		);
		await expect(resource.totals('001', 2025, { periods: 56 })).rejects.toThrow(
			'Period must be a whole number from 0 to 55',
		);
		await expect(resource.totals('001', 2025, { periods: { from: 6, to: 1 } })).rejects.toThrow(
			'First period 6 is after last period 1.',
		);
		await expect(resource.totals('001', 2025, { dimension2: { from: '', to: 'X' } })).rejects.toThrow(
			'Code of a range must not be empty.',
		);
		await expect(twinfield.budgets.totals('001', 2025)).rejects.toThrow(CompanyError);
		expect(requests).toHaveLength(0);
	});

	it('throws BudgetNotFoundError and refuses unexpected results', async () => {
		const error = await budgets(xmlResponse(notFound, { status: 500 }))
			.budgets.totals('NOPE', 2025)
			.catch((caught: unknown) => caught);

		expect(error).toBeInstanceOf(BudgetNotFoundError);
		expect(error).toMatchObject({ budgetCode: 'NOPE', reason: 'Code NOPE bestaat niet.' });
		expect((error as Error).cause).toBeInstanceOf(CommandQueryFaultError);
		await expect(budgets(xmlResponse(groupGap)).budgets.totals('001', 2025)).rejects.toThrow(
			'GetBudgetTotalResult Group2 has a value, but a higher group level is empty.',
		);
		await expect(budgets(xmlResponse(invalidAmount)).budgets.totals('001', 2025)).rejects.toThrow('is not a decimal');
	});
});
