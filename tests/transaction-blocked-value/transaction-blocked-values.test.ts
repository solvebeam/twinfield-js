import cannotBeRegistered from '@solvebeam/twinfield-fixtures/soap/transaction-blocked-value-fault-cannot-be-registered.xml?raw';
import processResponse from '@solvebeam/twinfield-fixtures/soap/transaction-blocked-value-process.xml?raw';
import { describe, expect, it } from 'vitest';
import { CompanyError, TransactionBlockedValueServiceFaultCode, Twinfield } from '../../src/index.js';
import { mockFetch, staticTokens, xmlResponse } from '../helpers.js';

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);

	return { twinfield: new Twinfield({ tokens: staticTokens(), fetch }), requests };
}

/** The `<Command>` element of the request. */
function message(body: string | undefined): string {
	return /<s:Body>(.*)<\/s:Body>/.exec(body ?? '')?.[1] ?? '';
}

describe('transactionBlockedValues', () => {
	it('registers and unregisters a blocked value', async () => {
		const { twinfield, requests } = client(xmlResponse(processResponse), xmlResponse(processResponse));
		const blocked = twinfield.company('1000').transactionBlockedValues;

		await blocked.register('INK', 202600021, 1, '2000');
		await blocked.unregister('INK', 202600021, 1);

		expect(requests[0]?.url).toContain('/webservices/TransactionBlockedValueService.svc');
		expect(message(requests[0]?.body)).toContain(
			'i:type="a:RegisterBlockedAmountForTransaction"><a:BlockedValue>2000.00</a:BlockedValue>' +
				'<a:CompanyCode>1000</a:CompanyCode><a:TransactionCode>INK</a:TransactionCode>' +
				'<a:TransactionLineId>1</a:TransactionLineId><a:TransactionNumber>202600021</a:TransactionNumber></Command>',
		);
		expect(message(requests[1]?.body)).toContain(
			'i:type="a:UnregisterBlockedAmountForTransaction"><a:CompanyCode>1000</a:CompanyCode>' +
				'<a:TransactionCode>INK</a:TransactionCode><a:TransactionLineId>1</a:TransactionLineId>' +
				'<a:TransactionNumber>202600021</a:TransactionNumber></Command>',
		);
	});

	it('checks its arguments and the company before sending', async () => {
		const { twinfield, requests } = client();
		const blocked = twinfield.company('1000').transactionBlockedValues;

		await expect(blocked.register('', 1, 1, '1')).rejects.toThrow('Day book code must not be empty.');
		await expect(blocked.register('INK', 0, 1, '1')).rejects.toThrow('Transaction number must be');
		await expect(blocked.unregister('INK', 1, 1.5)).rejects.toThrow('Transaction line id must be');
		await expect(blocked.register('INK', 1, 1, '1.234')).rejects.toThrow(TypeError);
		await expect(twinfield.transactionBlockedValues.unregister('INK', 1, 1)).rejects.toThrow(CompanyError);
		expect(requests).toHaveLength(0);
	});

	it('passes faults on', async () => {
		const { twinfield } = client(xmlResponse(cannotBeRegistered, { status: 500 }));

		await expect(
			twinfield.company('1000').transactionBlockedValues.register('INK', 202600021, 1, '2000.00'),
		).rejects.toMatchObject({ errorCode: TransactionBlockedValueServiceFaultCode.BlockedValueCannotBeRegistered });
	});
});
