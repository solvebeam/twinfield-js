import deleted from '@solvebeam/twinfield-fixtures/soap/deleted-transactions.xml?raw';
import empty from '@solvebeam/twinfield-fixtures/soap/deleted-transactions-empty.xml?raw';
import invalidDaybook from '@solvebeam/twinfield-fixtures/soap/deleted-transactions-fault-invalid-daybook.xml?raw';
import invalidNumber from '@solvebeam/twinfield-fixtures/soap/deleted-transactions-invalid-number.xml?raw';
import missingReason from '@solvebeam/twinfield-fixtures/soap/deleted-transactions-missing-reason.xml?raw';
import { describe, expect, it } from 'vitest';
import { CompanyError, DeletedTransactionsServiceFaultCode, Twinfield } from '../../src/index.js';
import { mockFetch, organisation, staticTokens, xmlResponse } from '../helpers.js';

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);

	return { twinfield: new Twinfield({ tokens: staticTokens(), fetch }), requests };
}

/** The `<Query>` element of the request. */
function message(body: string | undefined): string {
	return /<s:Body>(.*)<\/s:Body>/.exec(body ?? '')?.[1] ?? '';
}

describe('deletedTransactions', () => {
	it('lists deleted transactions', async () => {
		const { twinfield, requests } = client(xmlResponse(deleted));

		const transactions = await twinfield.company('1000').deletedTransactions.list();

		expect(transactions).toHaveLength(19);
		expect(transactions[0]).toEqual({
			company: { organisation, code: '1000' },
			dayBook: 'HGSF',
			number: 965764205,
			transactionDate: '2024-07-27',
			deletionDate: '2024-08-02T11:55:10.883',
			user: 'AVTZ',
			reason: 'Riqk',
		});
		expect(requests[0]?.url).toContain('/webservices/DeletedTransactionsService.svc');
		expect(message(requests[0]?.body)).toContain(
			'i:type="a:GetDeletedTransactions"><a:CompanyCode>1000</a:CompanyCode></Query>',
		);
	});

	it('sends the filters at midnight', async () => {
		const { twinfield, requests } = client(xmlResponse(empty));

		expect(
			await twinfield
				.company('1000')
				.deletedTransactions.list({ dayBook: 'BNK', from: '2026-11-04', to: '2026-11-04' }),
		).toEqual([]);
		expect(message(requests[0]?.body)).toContain(
			'<a:CompanyCode>1000</a:CompanyCode><a:DateFrom>2026-11-04T00:00:00</a:DateFrom>' +
				'<a:DateTo>2026-11-04T00:00:00</a:DateTo><a:Daybook>BNK</a:Daybook></Query>',
		);
	});

	it('checks the filters and the company before sending', async () => {
		const { twinfield, requests } = client();
		const resource = twinfield.company('1000').deletedTransactions;

		await expect(resource.list({ dayBook: '' })).rejects.toThrow(TypeError);
		await expect(resource.list({ from: '2026-02-30' })).rejects.toThrow('"2026-02-30" is not a date: yyyy-mm-dd.');
		await expect(resource.list({ from: '2026-11-05', to: '2026-11-04' })).rejects.toThrow(
			'From date 2026-11-05 is after to date 2026-11-04.',
		);
		await expect(twinfield.deletedTransactions.list()).rejects.toThrow(CompanyError);
		expect(requests).toHaveLength(0);
	});

	it('refuses an unexpected result and passes faults on', async () => {
		const list = (xml: string, status = 200) =>
			client(xmlResponse(xml, { status })).twinfield.company('1000').deletedTransactions.list();

		await expect(list(invalidNumber)).rejects.toThrow('is not a whole number');
		await expect(list(missingReason)).rejects.toThrow('ReasonForDeletion is missing.');
		await expect(list(invalidDaybook, 500)).rejects.toMatchObject({
			type: 'DeletedTransactionsServiceFault',
			errorCode: DeletedTransactionsServiceFaultCode.InvalidDaybook,
		});
	});
});
