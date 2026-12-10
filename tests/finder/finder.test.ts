import users from '@solvebeam/twinfield-fixtures/soap/finder-users.xml?raw';
import { describe, expect, it } from 'vitest';
import { FinderType, Twinfield } from '../../src/index.js';
import { mockFetch, staticTokens, xmlResponse } from '../helpers.js';

const warning = `<SearchResult>
        <MessageOfErrorCodes>
          <Type>Warning</Type>
          <Text>Optie foo wordt genegeerd.</Text>
          <Code>OptionNotAllowed</Code>
          <Parameters>
            <string>foo</string>
          </Parameters>
        </MessageOfErrorCodes>
      </SearchResult>`;

function client(xml: string) {
	const { fetch } = mockFetch(xmlResponse(xml));

	return new Twinfield({ tokens: staticTokens(), fetch }).company('1000');
}

describe('FinderQuery', () => {
	it('has no messages when the search succeeds without them', async () => {
		const page = await client(users).finder(FinderType.Users).get();

		expect(page.rows).toHaveLength(2);
		expect(page.messages).toEqual([]);
	});

	it('keeps warnings with the rows', async () => {
		const page = await client(users.replace('<SearchResult />', warning)).finder(FinderType.Users).get();

		expect(page.rows).toHaveLength(2);
		expect(page.messages).toEqual([
			{ type: 'Warning', code: 'OptionNotAllowed', text: 'Optie foo wordt genegeerd.', parameters: ['foo'] },
		]);
	});
});
