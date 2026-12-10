import bind from '@solvebeam/twinfield-fixtures/soap/hierarchies-bind.xml?raw';
import bindNotUnique from '@solvebeam/twinfield-fixtures/soap/hierarchies-bind-not-unique.xml?raw';
import deleted from '@solvebeam/twinfield-fixtures/soap/hierarchies-delete.xml?raw';
import deleteNotAllowed from '@solvebeam/twinfield-fixtures/soap/hierarchies-delete-not-allowed.xml?raw';
import get from '@solvebeam/twinfield-fixtures/soap/hierarchies-get.xml?raw';
import getInvalidBalanceType from '@solvebeam/twinfield-fixtures/soap/hierarchies-get-invalid-balance-type.xml?raw';
import getUnknown from '@solvebeam/twinfield-fixtures/soap/hierarchies-get-unknown.xml?raw';
import hide from '@solvebeam/twinfield-fixtures/soap/hierarchies-hide.xml?raw';
import save from '@solvebeam/twinfield-fixtures/soap/hierarchies-save.xml?raw';
import saveNodeError from '@solvebeam/twinfield-fixtures/soap/hierarchies-save-node-error.xml?raw';
import saveTouched from '@solvebeam/twinfield-fixtures/soap/hierarchies-save-touched.xml?raw';
import search from '@solvebeam/twinfield-fixtures/soap/hierarchies-search.xml?raw';
import searchNodes from '@solvebeam/twinfield-fixtures/soap/hierarchies-search-nodes.xml?raw';
import unbind from '@solvebeam/twinfield-fixtures/soap/hierarchies-unbind.xml?raw';
import { describe, expect, it } from 'vitest';
import {
	addHierarchyNode,
	allHierarchyAccounts,
	allHierarchyNodes,
	CompanyError,
	changeHierarchyNode,
	findHierarchyNode,
	type Hierarchy,
	HierarchyError,
	type HierarchyInput,
	type HierarchyNode,
	HierarchyNotFoundError,
	hierarchyInput,
	hierarchyTree,
	removeHierarchyNode,
	Twinfield,
	UnexpectedResponseError,
} from '../../src/index.js';
import { mockFetch, organisation, staticTokens, xmlResponse } from '../helpers.js';

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);
	const twinfield = new Twinfield({ tokens: staticTokens(), fetch });

	return { hierarchies: twinfield.company('1000').hierarchies, requests };
}

/** The SOAP body of a request, without the envelope. */
function body(request: { body: string } | undefined): string {
	return /<soap:Body>(.*)<\/soap:Body>/s.exec(request?.body ?? '')?.[1] ?? '';
}

async function caught(promise: Promise<unknown>): Promise<unknown> {
	try {
		await promise;
	} catch (error) {
		return error;
	}

	throw new Error('Expected an error.');
}

const company = { organisation, code: '1000' };

const MGMT: HierarchyInput = { code: 'MGMT', name: 'Management report' };

/** The structure of the PHP iterator tests. */
function hierarchy(): Hierarchy {
	const node = (
		id: number,
		code: string,
		name: string,
		accounts: HierarchyNode['accounts'],
		children: HierarchyNode[],
	): HierarchyNode => ({ id, code, name, description: null, accounts, children, touched: 1 });
	const cash = node(
		11,
		'11',
		'Liquide middelen',
		[
			{ type: 'BAS', code: '1100', balanceType: 'balance' },
			{ type: 'BAS', code: '1110', balanceType: 'debit' },
			{ type: 'BAS', code: '1110', balanceType: 'credit' },
		],
		[],
	);
	const receivables = node(12, '12', 'Debiteuren', [], []);
	const assets = node(1, '1', 'Activa', [], [cash, receivables]);
	const result = node(2, '2', 'Resultaat', [{ type: 'PNL', code: '8000', balanceType: 'balance' }], []);

	return {
		company,
		code: 'MGMT',
		name: 'Management report',
		description: null,
		rootNode: node(5, 'MGMT', 'Management report', [], [assets, result]),
		accessRights: [],
		touched: 1,
	};
}

describe('hierarchies', () => {
	it('searches reporting structures', async () => {
		const { hierarchies, requests } = client(xmlResponse(search));

		const result = await hierarchies.search('*').get();

		expect(result.totalRows).toBe(4);
		expect(result.items[0]).toEqual({ organisation, code: 'HPDMHJ_BT', name: 'Zazfyq qoubpkksbpulketceyn' });
		expect(body(requests[0])).toContain('<type>HIE</type>');
	});

	it('searches the nodes of a reporting structure', async () => {
		const { hierarchies, requests } = client(xmlResponse(searchNodes));

		const result = await hierarchies.searchNodes('HPDMHJ_BT').get();

		expect(result.items[0]).toEqual({
			organisation,
			hierarchyCode: 'HPDMHJ_BT',
			code: 'RMX677',
			name: 'Vcvteajeusvlwqqeadx 8',
		});
		expect(body(requests[0])).toContain('<type>HND</type>');
		expect(body(requests[0])).toContain('<string>hierarchy</string><string>HPDMHJ_BT</string>');
	});

	it('refuses a Finder row without a name', async () => {
		const { hierarchies } = client(
			xmlResponse(search.replace('<string>Zazfyq qoubpkksbpulketceyn</string>', '<string></string>')),
		);

		await expect(hierarchies.search().get()).rejects.toThrow(
			new UnexpectedResponseError('Finder reporting structure row 0 has no code or name: ["HPDMHJ_BT",""].'),
		);
	});

	it('reads a reporting structure', async () => {
		const { hierarchies, requests } = client(xmlResponse(get));

		const result = await hierarchies.get('HPDMHJ_BT');

		expect(requests[0]?.headers.get('SOAPAction')).toBe('http://www.twinfield.com/Load');
		expect(requests[0]?.url).toContain('/webservices/hierarchies.asmx');
		expect(body(requests[0])).toBe('<Load><hierarchyCode>HPDMHJ_BT</hierarchyCode></Load>');
		expect(result.company).toEqual(company);
		expect(result.code).toBe('HPDMHJ_BT');
		expect(result.name).toBe('Zazfyq qoubpkksbpulketceyn');
		expect(result.description).toBeNull();
		expect(result.rootNode.code).toBe('HPDMHJ_BT');
		expect(result.rootNode.id).toBe(3360);
		expect(result.rootNode.children).toHaveLength(2);
		expect(result.accessRights).toHaveLength(6);

		const node = findHierarchyNode(result, 'PIP186');

		expect(node?.name).toBe('Gwglhwnc-cixbkeq faieif');
		expect(node?.accounts).toEqual([
			{ type: 'BAS', code: '64831', balanceType: 'balance' },
			{ type: 'BAS', code: '4297', balanceType: 'debit' },
			{ type: 'BAS', code: '4297', balanceType: 'credit' },
		]);
		expect(node?.children).toEqual([]);
		expect(findHierarchyNode(result, 'UNKNOWN')).toBeUndefined();
		expect(allHierarchyAccounts(result)).toHaveLength(15);
	});

	it('reads the access rights', async () => {
		const { hierarchies } = client(xmlResponse(get));

		const { accessRights } = await hierarchies.get('HPDMHJ_BT');

		expect(accessRights[0]?.type).toBe('edit');
		expect(accessRights[0]?.userCode).not.toBeNull();
		expect(accessRights[0]?.roleCode).toBeNull();
		expect(accessRights[0]?.officeCode).toBeNull();
		expect(accessRights[0]?.accessRightTabAccessible).toBe(true);
		expect(accessRights[5]).toEqual({
			type: 'use',
			officeCode: null,
			roleCode: null,
			userCode: null,
			accessRightTabAccessible: false,
		});
	});

	it('throws a not-found error for an unknown code', async () => {
		const { hierarchies } = client(xmlResponse(getUnknown));

		const error = await caught(hierarchies.get('UNKNOWN'));

		expect(error).toBeInstanceOf(HierarchyNotFoundError);
		expect((error as HierarchyNotFoundError).hierarchyCode).toBe('UNKNOWN');
		expect((error as HierarchyNotFoundError).reason).toContain('URS-TIQX-QRJ-VQVJJ');
	});

	it('finds a reporting structure, or not', async () => {
		const { hierarchies } = client(xmlResponse(get), xmlResponse(getUnknown));

		expect((await hierarchies.find('HPDMHJ_BT'))?.code).toBe('HPDMHJ_BT');
		expect(await hierarchies.find('UNKNOWN')).toBeUndefined();
	});

	it('passes on other errors of find', async () => {
		const { hierarchies } = client(xmlResponse(deleteNotAllowed.replaceAll('Delete', 'Load')));

		await expect(hierarchies.find('MGMT')).rejects.toBeInstanceOf(HierarchyError);
	});

	it('refuses an unknown balance type', async () => {
		const { hierarchies } = client(xmlResponse(getInvalidBalanceType));

		await expect(hierarchies.get('MGMT')).rejects.toThrow('BalanceType');
	});

	it('refuses an empty code', async () => {
		const { hierarchies } = client(xmlResponse(save.replace('<Code>R</Code>', '<Code></Code>')));

		await expect(hierarchies.save(MGMT)).rejects.toThrow(
			new UnexpectedResponseError('SaveResponse/hierarchy/RootNode/ChildNodes/HierarchyNode[1]/Code is empty.'),
		);
	});

	it('saves a reporting structure', async () => {
		const { hierarchies, requests } = client(xmlResponse(save));
		let input: HierarchyInput = {
			...MGMT,
			accessRights: [{ type: 'edit', userCode: 'SUPER' }, { type: 'use' }],
		};

		input = addHierarchyNode(input, {
			code: 'R',
			name: 'Revenue',
			description: 'Net revenue',
			accounts: [{ type: 'PNL', code: '8000' }],
		});

		const saved = await hierarchies.save(input);

		expect(requests[0]?.headers.get('SOAPAction')).toBe('http://www.twinfield.com/Save');
		expect(body(requests[0])).toBe(
			'<Save><hierarchy><Code>MGMT</Code><Name>Management report</Name>' +
				'<RootNode><Code>MGMT</Code><Name>Management report</Name><Accounts/><ChildNodes>' +
				'<HierarchyNode><Code>R</Code><Name>Revenue</Name><Description>Net revenue</Description>' +
				'<Accounts><HierarchyAccount><Type>PNL</Type><Code>8000</Code><BalanceType>Balance</BalanceType>' +
				'</HierarchyAccount></Accounts><ChildNodes/><Touched>0</Touched></HierarchyNode>' +
				'</ChildNodes><Touched>0</Touched></RootNode>' +
				'<AccessRights><HierarchyAccess><Type>Edit</Type><UserCode>SUPER</UserCode>' +
				'<AccessRightTabAccesible>true</AccessRightTabAccesible></HierarchyAccess>' +
				'<HierarchyAccess><Type>Use</Type><AccessRightTabAccesible>false</AccessRightTabAccesible>' +
				'</HierarchyAccess></AccessRights><Touched>0</Touched></hierarchy></Save>',
		);
		expect(findHierarchyNode(saved, 'R')?.id).toBe(9002);
		expect(saved.touched).toBe(1);
	});

	it('saves an edited reporting structure with the node IDs', async () => {
		const { hierarchies, requests } = client(xmlResponse(save), xmlResponse(save));

		const saved = await hierarchies.save(MGMT);

		await hierarchies.save(
			changeHierarchyNode(hierarchyInput(saved), 'R', (node) => ({ ...node, name: 'Sales', description: '' })),
		);

		expect(body(requests[1])).toContain(
			'<RootNode><Id>9001</Id><Code>MGMT</Code><Name>Management report</Name><Accounts/><ChildNodes>' +
				'<HierarchyNode><Id>9002</Id><Code>R</Code><Name>Sales</Name><Accounts>',
		);
		expect(body(requests[1])).toContain(
			'<HierarchyAccess><Type>Edit</Type><UserCode>SUPER</UserCode><AccessRightTabAccesible>true',
		);
		expect(body(requests[1])).toContain('</AccessRights><Touched>1</Touched></hierarchy>');
	});

	it('updates a reporting structure: reads, changes and saves', async () => {
		const { hierarchies, requests } = client(
			xmlResponse(save.replaceAll('SaveResponse', 'LoadResponse').replaceAll('SaveResult', 'LoadResult')),
			xmlResponse(save),
		);

		await hierarchies.update('MGMT', (input) => ({ ...input, description: 'For the board' }));

		expect(body(requests[0])).toBe('<Load><hierarchyCode>MGMT</hierarchyCode></Load>');
		expect(body(requests[1])).toContain(
			'<Name>Management report</Name><Description>For the board</Description><RootNode><Id>9001</Id>',
		);
	});

	it('throws the errors of the nodes when saving', async () => {
		const { hierarchies } = client(xmlResponse(saveNodeError));

		const error = (await caught(hierarchies.save(MGMT))) as HierarchyError;

		expect(error).toBeInstanceOf(HierarchyError);
		expect(error.operation).toBe('Save');
		// The warning of the access right is left out.
		expect(error.messages).toHaveLength(2);
		expect(error.messages[0]?.code).toBe('InvalidNodes');
		expect(error.messages[0]?.node).toBeNull();
		expect(error.messages[1]?.code).toBe('NodeNotUnique');
		expect(error.messages[1]?.node).toBe('R');
		expect(error.messages[1]?.parameters).toEqual(['R']);
		expect(error.message).toBe('Save: De niveaus zijn niet geldig. (InvalidNodes) (and 1 more errors)');
	});

	it('names the node in the message of a node error', async () => {
		const { hierarchies } = client(
			xmlResponse(saveNodeError.replace(/<SaveResult>.*<\/SaveResult>/s, '<SaveResult/>')),
		);

		await expect(hierarchies.save(MGMT)).rejects.toThrow(
			new HierarchyError('Save', [
				{
					type: 'Error',
					code: 'NodeNotUnique',
					text: 'De code van het niveau bestaat al.',
					parameters: ['R'],
					node: 'R',
				},
			]),
		);
	});

	it('needs a message for an error', () => {
		expect(() => new HierarchyError('Save', [])).toThrow(
			new TypeError('A hierarchy error needs at least one message.'),
		);
	});

	it('throws Touched when someone else saved it', async () => {
		const { hierarchies } = client(xmlResponse(saveTouched));

		const error = (await caught(hierarchies.save(MGMT))) as HierarchyError;

		expect(error.messages[0]?.code).toBe('Touched');
	});

	it('throws when Save gives no hierarchy and no error', async () => {
		const { hierarchies } = client(xmlResponse(saveTouched.replace(/<SaveResult>.*<\/SaveResult>/s, '<SaveResult/>')));

		await expect(hierarchies.save(MGMT)).rejects.toThrow(
			new UnexpectedResponseError('SaveResponse has no hierarchy and no error message.'),
		);
	});

	it('binds accounts to a node', async () => {
		const { hierarchies, requests } = client(xmlResponse(bind));

		await hierarchies.bind(9002, [
			{ type: 'BAS', code: '1100' },
			{ type: 'BAS', code: '1110', balanceType: 'debit' },
		]);

		expect(requests[0]?.headers.get('SOAPAction')).toBe('http://www.twinfield.com/Bind');
		expect(body(requests[0])).toBe(
			'<Bind><node>9002</node><office>1000</office><accounts>' +
				'<HierarchyAccount><Type>BAS</Type><Code>1100</Code><BalanceType>Balance</BalanceType></HierarchyAccount>' +
				'<HierarchyAccount><Type>BAS</Type><Code>1110</Code><BalanceType>Debit</BalanceType></HierarchyAccount>' +
				'</accounts></Bind>',
		);
	});

	it('binds to a node of a reporting structure', async () => {
		const { hierarchies, requests } = client(xmlResponse(get), xmlResponse(bind));
		const node = findHierarchyNode(await hierarchies.get('HPDMHJ_BT'), 'PIP186') as HierarchyNode;

		await hierarchies.bind(node, [{ type: 'BAS', code: '1100', balanceType: 'credit' }]);

		expect(body(requests[1])).toContain(`<Bind><node>${node.id}</node>`);
		expect(body(requests[1])).toContain('<BalanceType>Credit</BalanceType>');
	});

	it('throws the errors of bind', async () => {
		const { hierarchies } = client(xmlResponse(bindNotUnique));

		const error = (await caught(hierarchies.bind(9002, [{ type: 'BAS', code: '1100' }]))) as HierarchyError;

		expect(error.operation).toBe('Bind');
		expect(error.messages[0]?.code).toBe('BindingNotUnique');
		expect(error.messages[0]?.parameters).toEqual(['1100', null]);
	});

	it('unbinds accounts from a node', async () => {
		const { hierarchies, requests } = client(xmlResponse(unbind));

		await hierarchies.unbind(9002, [{ type: 'PNL', code: '8000' }]);

		expect(requests[0]?.headers.get('SOAPAction')).toBe('http://www.twinfield.com/Unbind');
		expect(body(requests[0])).toBe(
			'<Unbind><node>9002</node><office>1000</office><accounts><HierarchyAccount><Type>PNL</Type>' +
				'<Code>8000</Code><BalanceType>Balance</BalanceType></HierarchyAccount></accounts></Unbind>',
		);
	});

	it('hides a reporting structure', async () => {
		const { hierarchies, requests } = client(xmlResponse(hide));

		await hierarchies.hide('MGMT');

		expect(requests[0]?.headers.get('SOAPAction')).toBe('http://www.twinfield.com/Hide');
		expect(body(requests[0])).toBe('<Hide><hierarchyCode>MGMT</hierarchyCode></Hide>');
	});

	it('deletes a reporting structure', async () => {
		const { hierarchies, requests } = client(xmlResponse(deleted));

		await hierarchies.delete('MGMT');

		expect(requests[0]?.headers.get('SOAPAction')).toBe('http://www.twinfield.com/Delete');
		expect(body(requests[0])).toBe('<Delete><hierarchyCode>MGMT</hierarchyCode></Delete>');
	});

	it('throws when not allowed', async () => {
		const { hierarchies } = client(xmlResponse(deleteNotAllowed));

		const error = (await caught(hierarchies.delete('MGMT'))) as HierarchyError;

		expect(error).toBeInstanceOf(HierarchyError);
		expect(error.messages[0]?.code).toBe('UserRoleNotAllowedToPerformThisAction');
		expect(error.message).toBe(
			'Delete: U heeft geen rechten om deze actie uit te voeren. (UserRoleNotAllowedToPerformThisAction)',
		);
	});

	it('throws on an unexpected response', async () => {
		const { hierarchies } = client(xmlResponse(deleted));

		await expect(hierarchies.hide('MGMT')).rejects.toThrow(
			new UnexpectedResponseError('Expected <HideResponse>, got <DeleteResponse>.'),
		);
	});

	it('needs a company', async () => {
		const { fetch } = mockFetch();
		const twinfield = new Twinfield({ tokens: staticTokens(), fetch });

		expect(() => twinfield.hierarchies.search()).toThrow(CompanyError);
		expect(() => twinfield.hierarchies.searchNodes('MGMT')).toThrow(CompanyError);
		await expect(twinfield.hierarchies.get('MGMT')).rejects.toBeInstanceOf(CompanyError);
	});

	it.each<[string, () => Promise<unknown>, string]>([
		['an empty code', () => client().hierarchies.save({ ...MGMT, code: '' }), 'code of a reporting structure'],
		['an empty name', () => client().hierarchies.save({ ...MGMT, name: '' }), 'name of reporting structure MGMT'],
		[
			'a node without code',
			() => client().hierarchies.save(addHierarchyNode(MGMT, { code: '', name: 'X' })),
			'code of a reporting structure node',
		],
		[
			'a node without name',
			() => client().hierarchies.save(addHierarchyNode(MGMT, { code: 'R', name: '' })),
			'name of reporting structure node R',
		],
		[
			'an invalid node ID',
			() => client().hierarchies.save(addHierarchyNode(MGMT, { id: 0, code: 'R', name: 'Revenue' })),
			'The ID of node R must be a whole number',
		],
		['an invalid touched value', () => client().hierarchies.save({ ...MGMT, touched: -1 }), 'Touched must be'],
		[
			'an empty account code',
			() => client().hierarchies.bind(1, [{ type: 'BAS', code: '' }]),
			'code of a general ledger account',
		],
		[
			'an unknown account type',
			() => client().hierarchies.bind(1, [{ type: 'DEB' as never, code: '1300' }]),
			'Account type must be BAS or PNL',
		],
		[
			'an unknown balance type',
			() => client().hierarchies.bind(1, [{ type: 'BAS', code: '1100', balanceType: 'saldo' as never }]),
			'Balance type must be',
		],
		['an invalid node', () => client().hierarchies.unbind(1.5, []), 'Node ID must be a whole number'],
		[
			'an empty user code',
			() => client().hierarchies.save({ ...MGMT, accessRights: [{ type: 'edit', userCode: '' }] }),
			'Leave out the user code',
		],
		[
			'an unknown access type',
			() => client().hierarchies.save({ ...MGMT, accessRights: [{ type: 'all' as never }] }),
			'Access type must be',
		],
	])('refuses %s before sending', async (_, call, message) => {
		const error = (await caught(call())) as Error;

		expect(error.message).toContain(message);
	});
});

describe('hierarchy inputs', () => {
	it('gives a new structure a root node with its code and name', () => {
		expect(addHierarchyNode(MGMT, { code: 'R', name: 'Revenue' }).rootNode).toEqual({
			code: 'MGMT',
			name: 'Management report',
			children: [{ code: 'R', name: 'Revenue' }],
		});
	});

	it('adds nodes under a parent', () => {
		let input = addHierarchyNode(MGMT, { code: 'C', name: 'Costs' });

		input = addHierarchyNode(input, { code: 'C1', name: 'Staff' }, 'C');
		input = addHierarchyNode(input, { code: 'C2', name: 'Housing' }, 'C');

		expect(input.rootNode?.children?.[0]?.children?.map((node) => node.code)).toEqual(['C1', 'C2']);
	});

	it('changes and removes nodes', () => {
		let input = addHierarchyNode(MGMT, {
			code: 'C',
			name: 'Costs',
			children: [
				{ code: 'C1', name: 'Staff' },
				{ code: 'C2', name: 'Housing', children: [{ code: 'C21', name: 'Rent' }] },
			],
		});

		input = changeHierarchyNode(input, 'C2', (node) => ({ ...node, accounts: [{ type: 'PNL', code: '4300' }] }));
		input = removeHierarchyNode(input, 'C21');
		input = removeHierarchyNode(input, 'C1');

		const costs = input.rootNode?.children?.[0];

		expect(costs?.children?.map((node) => node.code)).toEqual(['C2']);
		expect(costs?.children?.[0]?.accounts).toEqual([{ type: 'PNL', code: '4300' }]);
		expect(costs?.children?.[0]?.children).toEqual([]);
	});

	it('refuses an unknown node', () => {
		expect(() => removeHierarchyNode(MGMT, 'X')).toThrow(new RangeError('There is no node X below node MGMT.'));
		expect(() => changeHierarchyNode(MGMT, 'X', (node) => node)).toThrow(RangeError);
		expect(() => addHierarchyNode(MGMT, { code: 'R', name: 'Revenue' }, 'X')).toThrow(RangeError);
	});

	it('refuses to remove the root node', () => {
		expect(() => removeHierarchyNode(MGMT, 'MGMT')).toThrow(RangeError);
	});

	it('keeps the IDs and touched values of a read structure', () => {
		const input = hierarchyInput(hierarchy());

		expect(input.rootNode?.id).toBe(5);
		expect(input.rootNode?.touched).toBe(1);
		expect(input.rootNode?.children?.[0]?.children?.[0]).toEqual({
			id: 11,
			code: '11',
			name: 'Liquide middelen',
			description: null,
			accounts: hierarchy().rootNode.children[0]?.children[0]?.accounts,
			children: [],
			touched: 1,
		});
		expect(input.touched).toBe(1);
	});
});

describe('hierarchy trees', () => {
	it('draws the nodes and accounts', () => {
		expect(hierarchyTree(hierarchy()).join('\n')).toBe(
			[
				'\\-MGMT Management report',
				'  |-1 Activa',
				'  | |-11 Liquide middelen',
				'  | | |-1100 (BAS, balance)',
				'  | | |-1110 (BAS, debit)',
				'  | | \\-1110 (BAS, credit)',
				'  | \\-12 Debiteuren',
				'  \\-2 Resultaat',
				'    \\-8000 (PNL, balance)',
			].join('\n'),
		);
	});

	it('draws the nodes only', () => {
		expect(hierarchyTree(hierarchy(), { accounts: false })).toEqual([
			'\\-MGMT Management report',
			'  |-1 Activa',
			'  | |-11 Liquide middelen',
			'  | \\-12 Debiteuren',
			'  \\-2 Resultaat',
		]);
	});

	it('draws a node without itself', () => {
		expect(hierarchyTree(findHierarchyNode(hierarchy(), '1') as HierarchyNode)).toEqual([
			'|-11 Liquide middelen',
			'| |-1100 (BAS, balance)',
			'| |-1110 (BAS, debit)',
			'| \\-1110 (BAS, credit)',
			'\\-12 Debiteuren',
		]);
	});

	it('walks the nodes depth first', () => {
		expect(allHierarchyNodes(hierarchy()).map((node) => node.code)).toEqual(['MGMT', '1', '11', '12', '2']);
		expect(allHierarchyNodes(hierarchy().rootNode)).toEqual(allHierarchyNodes(hierarchy()));
	});

	it('collects all accounts', () => {
		expect(allHierarchyAccounts(hierarchy()).map((account) => account.code)).toEqual(['1100', '1110', '1110', '8000']);
	});
});
