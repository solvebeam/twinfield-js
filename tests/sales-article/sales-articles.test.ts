import cultures from '@solvebeam/twinfield-fixtures/rest/sales-articles-cultures.json?raw';
import getArticle from '@solvebeam/twinfield-fixtures/rest/sales-articles-get.json?raw';
import list from '@solvebeam/twinfield-fixtures/rest/sales-articles-list.json?raw';
import { describe, expect, it } from 'vitest';
import {
	NotFoundError,
	type SalesArticleInput,
	salesArticleInput,
	Twinfield,
	UnexpectedResponseError,
	ValidationError,
	VersionConflictError,
} from '../../src/index.js';
import { mockFetch, organisation, staticTokens } from '../helpers.js';

const COMPANY_ID = 'ffe2c8b3-e7f0-4793-a059-ffbfe3c154a9';
const ARTICLE_ID = 'c8399ffa-1ace-d26b-0e98-d06f96dc3691';
const VAT_CODE_ID = '439518ff-cec0-3268-535d-dc208afe8f62';
const OTHER_VAT_CODE_ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const REVENUE_TYPE_ID = '8b0dd650-9456-377b-9a27-1b2749e8de54';
const BASE = `https://example.twinfield.com/Api/organisations/${organisation.id}/companies/${COMPANY_ID}/sales`;

function json(text: string, init: ResponseInit = {}): Response {
	return new Response(text, { status: 200, ...init, headers: { 'Content-Type': 'application/json', ...init.headers } });
}

function raw(status: number, body: string | null = null, headers: Record<string, string> = {}): Response {
	return new Response(body, { status, headers });
}

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);
	const articles = new Twinfield({ tokens: staticTokens(), fetch }).company('1000', COMPANY_ID).salesArticles;

	return { articles, requests };
}

const company = { organisation, code: '1000' };

const BIKE: SalesArticleInput = { name: 'Bike', vatCodeId: VAT_CODE_ID };

describe('salesArticles', () => {
	it('searches articles with filters', async () => {
		const { articles, requests } = client(json(list));

		const page = await articles
			.search('1*')
			.scope('anyTranslation')
			.inCulture('nl-NL')
			.vatCodes(VAT_CODE_ID.toUpperCase(), OTHER_VAT_CODE_ID)
			.grossPriceBetween('10', null)
			.orderBy('name')
			.get();

		expect(requests[0]?.url).toBe(
			`${BASE}/articles?searchPattern=1*&searchScope=anyTranslation&customerCultureCode=nl-NL` +
				`&vats=${VAT_CODE_ID}&vats=${OTHER_VAT_CODE_ID}&grossPriceFrom=10.0000&orderBy=name&asc=true`,
		);
		expect(page).toMatchObject({ total: 8, filteredTotal: 8, hasMore: false });
		expect(page.items[0]).toEqual({
			company,
			id: ARTICLE_ID,
			name: '1 ecnjlqtoi ocpia ardp',
			code: null,
			netPrice: '12.0000',
			grossPrice: '14.4100',
			vatCodeId: VAT_CODE_ID,
			revenueTypeId: REVENUE_TYPE_ID,
			costCenterId: null,
			translations: {},
			version: 2,
		});
		expect(page.items[2]?.costCenterId).toBe('e9bb54e1-1ee9-580e-6bea-e5705c37fd3e');
	});

	it('checks and removes the search filters', async () => {
		const { articles, requests } = client(json(list));

		expect(() => articles.search().vatCodes('VH')).toThrow('VAT code ID "VH" is not a GUID');
		expect(() => articles.search().grossPriceBetween('1,5', null)).toThrow(TypeError);
		expect(() => articles.search().grossPriceBetween(null, '-1')).toThrow(TypeError);

		await articles
			.search()
			.vatCodes(VAT_CODE_ID)
			.vatCodes()
			.grossPriceBetween(null, '99.5')
			.orderBy('code', false)
			.get();

		expect(requests[0]?.url).toBe(`${BASE}/articles?grossPriceTo=99.5000&orderBy=code&asc=false`);
	});

	it('reads an article, and finds undefined for an unknown one', async () => {
		const { articles, requests } = client(json(getArticle), raw(404, '"Article not found"'));

		expect((await articles.get(ARTICLE_ID.toUpperCase())).id).toBe(ARTICLE_ID);
		expect(requests[0]?.url).toBe(`${BASE}/articles/${ARTICLE_ID}`);
		expect(await articles.find(ARTICLE_ID)).toBeUndefined();
		expect((await client(json(getArticle)).articles.find(ARTICLE_ID))?.version).toBe(2);
		await expect(client(raw(500, 'Oops')).articles.find(ARTICLE_ID)).rejects.not.toBeInstanceOf(NotFoundError);
		await expect(articles.get('BIKE')).rejects.toThrow('Sales article ID "BIKE" is not a GUID');
	});

	it.each([
		['a negative price', getArticle.replace('12.0000', '-12'), 'netPrice is -12, expected a unit price'],
		['five decimals', getArticle.replace('14.4100', '14.41001'), 'grossPrice is 14.41001'],
		['no VAT code', getArticle.replace(`"${VAT_CODE_ID}"`, 'null'), 'vatId is null.'],
	])('throws on %s', async (_name, body, message) => {
		await expect(client(json(body)).articles.get(ARTICLE_ID)).rejects.toThrow(
			expect.objectContaining({ constructor: UnexpectedResponseError, message: expect.stringContaining(message) }),
		);
	});

	it('creates an article', async () => {
		const { articles, requests } = client(json(getArticle, { status: 201 }));

		const article = await articles.create({
			...BIKE,
			code: 'BIKE',
			netPrice: '825',
			translations: { 'en-GB': 'Bike' },
		});

		expect(article.id).toBe(ARTICLE_ID);
		expect(requests[0]?.method).toBe('POST');
		expect(requests[0]?.url).toBe(`${BASE}/articles`);
		expect(requests[0]?.body).toBe(
			`{"name":"Bike","code":"BIKE","vatId":"${VAT_CODE_ID}","translations":{"en-GB":"Bike"},"netPrice":825.0000}`,
		);
	});

	it('reads a created article without body by its Id header', async () => {
		const { articles, requests } = client(raw(201, null, { Id: ARTICLE_ID }), json(getArticle));

		const article = await articles.create({ ...BIKE, grossPrice: '998.25', code: '' });

		expect(article.id).toBe(ARTICLE_ID);
		expect(requests[0]?.body).toBe(
			`{"name":"Bike","code":"","vatId":"${VAT_CODE_ID}","translations":{},"grossPrice":998.2500}`,
		);
		expect(requests[1]?.url).toBe(`${BASE}/articles/${ARTICLE_ID}`);
	});

	it('throws when a created article has no body and no Id header', async () => {
		await expect(client(raw(201)).articles.create(BIKE)).rejects.toThrow(
			new UnexpectedResponseError('Twinfield saved the sales article (HTTP 201) but sent no article and no Id header.'),
		);
	});

	it('refuses to create an input with an ID', async () => {
		const { articles, requests } = client();

		await expect(articles.create({ ...BIKE, id: ARTICLE_ID, version: 2 })).rejects.toThrow('use update()');
		expect(requests).toHaveLength(0);
	});

	it('updates an article with the version it read', async () => {
		const { articles, requests } = client(json(getArticle), json(getArticle));

		await articles.update(ARTICLE_ID, { name: 'Grass', netPrice: '13', costCenterId: undefined });

		expect(requests[1]?.method).toBe('PUT');
		expect(requests[1]?.url).toBe(`${BASE}/articles/${ARTICLE_ID}`);
		expect(requests[1]?.headers.get('If-Match')).toBe('2');
		expect(requests[1]?.body).toBe(
			`{"id":"${ARTICLE_ID}","version":2,"name":"Grass","code":"","vatId":"${VAT_CODE_ID}","translations":{},` +
				`"netPrice":13.0000,"revenueTypeId":"${REVENUE_TYPE_ID}"}`,
		);
	});

	it('replaces the net price with a gross price, and keeps the net price otherwise', async () => {
		const body = async (changes: Parameters<ReturnType<typeof client>['articles']['update']>[1]) => {
			const { articles, requests } = client(json(getArticle), json(getArticle));

			await articles.update(ARTICLE_ID, changes);

			return JSON.parse(requests[1]?.body ?? '{}') as Record<string, unknown>;
		};

		expect(await body({ grossPrice: '15' })).toMatchObject({ grossPrice: 15 });
		expect(await body({ grossPrice: '15' })).not.toHaveProperty('netPrice');
		expect(await body({ code: 'GRASS', grossPrice: null })).toMatchObject({ code: 'GRASS', netPrice: 12 });
		expect(await body({ netPrice: null })).not.toHaveProperty('netPrice');
	});

	it('saves over an article from salesArticleInput, and creates without ID', async () => {
		const { articles, requests } = client(
			json(getArticle),
			json(getArticle, { status: 201 }),
			raw(204),
			json(getArticle),
		);
		const article = await articles.get(ARTICLE_ID);

		await articles.save({ ...BIKE, netPrice: '825' });
		await articles.save({ ...salesArticleInput(article), name: 'Grass' });

		expect(requests[1]?.method).toBe('POST');
		expect(requests).toHaveLength(4);
		expect(requests[2]?.method).toBe('PUT');
		expect(requests[2]?.headers.get('If-Match')).toBe('2');
		expect(requests[3]?.url).toBe(`${BASE}/articles/${ARTICLE_ID}`);
	});

	it('needs the version to save over an article', async () => {
		const { articles, requests } = client();

		await expect(articles.save({ ...BIKE, id: ARTICLE_ID })).rejects.toThrow(
			'Saving over a sales article needs the version you read',
		);
		expect(requests).toHaveLength(0);
	});

	it('throws a version conflict and a validation error', async () => {
		const { articles } = client(
			raw(412, '"Article with specified version was modified since last request"'),
			raw(422, '"Article code is already in use"'),
		);

		await expect(articles.save({ ...BIKE, id: ARTICLE_ID, version: 1 })).rejects.toBeInstanceOf(VersionConflictError);
		await expect(articles.create({ ...BIKE, code: 'BIKE' })).rejects.toThrow(
			expect.objectContaining({
				constructor: ValidationError,
				message: expect.stringContaining('Article code is already in use'),
			}),
		);
	});

	it('deletes an article with or without version', async () => {
		const { articles, requests } = client(raw(204), raw(204));

		await articles.delete(ARTICLE_ID, 3);
		await articles.delete(ARTICLE_ID);

		expect(requests[0]?.method).toBe('DELETE');
		expect(requests[0]?.headers.get('If-Match')).toBe('3');
		expect(requests[1]?.headers.get('If-Match')).toBe('*');
	});

	it('lists the cultures', async () => {
		const { articles, requests } = client(json(cultures));

		const result = await articles.cultures();

		expect(result).toHaveLength(6);
		expect(result[0]).toEqual({ code: 'en-GB', name: 'Bsgmvvh (Dzrete Rwgqlry)' });
		expect(requests[0]?.url).toBe(`${BASE}/articlecultures`);
	});

	it('exports and imports articles', async () => {
		const csv =
			'Name,Code,NetPrice,GrossPrice,VatCode,RevenueTypeCode,CostCenterCode,ArticleId\r\n' +
			'Bike,BIKE,825.00,998.25,VH,8000,,\r\n';
		const { articles, requests } = client(
			raw(200, csv, { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename=articles.csv' }),
			json('[{"row":1}]'),
		);

		const file = await articles.export();
		const result = await articles.import(file.contents);

		expect(file).toMatchObject({ fileName: 'articles.csv', contentType: 'text/csv' });
		expect(requests[0]?.url).toBe(`${BASE}/articles/export?fileType=csv`);
		expect(result).toEqual([{ row: 1 }]);
		expect(requests[1]?.url).toBe(`${BASE}/articles/import`);
		expect(requests[1]?.headers.get('Content-Type')).toMatch(/^multipart\/form-data; boundary=/);
		expect(requests[1]?.body).toContain('name="file"; filename="articles.csv"');
		expect(requests[1]?.body).toContain(csv);
	});

	it('exports XLSX', async () => {
		const { articles, requests } = client(raw(200, 'PK'));

		expect((await articles.export('xlsx')).fileName).toBe('articles.xlsx');
		expect(requests[0]?.url).toBe(`${BASE}/articles/export?fileType=xlsx`);
	});

	it.each<[string, SalesArticleInput, string]>([
		['an empty name', { ...BIKE, name: '' }, 'Sales article name must not be empty.'],
		['both prices', { ...BIKE, netPrice: '1', grossPrice: '1.21' }, 'not both'],
		['an invalid price', { ...BIKE, netPrice: '0.12345' }, '"0.12345" is not a unit price'],
		['an invalid VAT code', { ...BIKE, vatCodeId: 'VH' }, 'VAT code ID "VH" is not a GUID'],
		['an invalid revenue type', { ...BIKE, revenueTypeId: '8000' }, 'Revenue type ID "8000"'],
		['an invalid cost center', { ...BIKE, costCenterId: 'KPL' }, 'Cost center ID "KPL"'],
		['an invalid culture', { ...BIKE, translations: { dutch: 'Fiets' } }, 'Translation "dutch" needs'],
		['an empty translation', { ...BIKE, translations: { 'nl-NL': '' } }, 'Translation "nl-NL" needs'],
	])('refuses %s without sending', async (_name, input, message) => {
		const { articles, requests } = client();

		const error = await articles.create(input).catch((error: unknown) => error);

		expect(error).toBeInstanceOf(TypeError);
		expect((error as Error).message).toContain(message);
		expect(requests).toHaveLength(0);
	});
});
