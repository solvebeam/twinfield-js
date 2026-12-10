import activate from '@solvebeam/twinfield-fixtures/soap/article-activate.xml?raw';
import deleted from '@solvebeam/twinfield-fixtures/soap/article-delete.xml?raw';
import deleteHidden from '@solvebeam/twinfield-fixtures/soap/article-delete-hidden.xml?raw';
import read from '@solvebeam/twinfield-fixtures/soap/article-read.xml?raw';
import readDiscount from '@solvebeam/twinfield-fixtures/soap/article-read-discount.xml?raw';
import notFound from '@solvebeam/twinfield-fixtures/soap/article-read-not-found.xml?raw';
import save from '@solvebeam/twinfield-fixtures/soap/article-save.xml?raw';
import saveError from '@solvebeam/twinfield-fixtures/soap/article-save-error.xml?raw';
import finderArticles from '@solvebeam/twinfield-fixtures/soap/finder-articles.xml?raw';
import finderSubArticles from '@solvebeam/twinfield-fixtures/soap/finder-sub-articles.xml?raw';
import finderSubArticlesNone from '@solvebeam/twinfield-fixtures/soap/finder-sub-articles-none.xml?raw';
import finderSubArticlesWithoutCode from '@solvebeam/twinfield-fixtures/soap/finder-sub-articles-without-code.xml?raw';
import { describe, expect, it } from 'vitest';
import {
	ArticleAlreadyExistsError,
	type ArticleInput,
	ArticleNotFoundError,
	activeSubArticles,
	articleInput,
	CompanyError,
	ProcessXmlError,
	subArticleInput,
	subArticleOf,
	Twinfield,
	UnexpectedResponseError,
} from '../../src/index.js';
import { mockFetch, organisation, processXmlRequest, staticTokens, xmlResponse } from '../helpers.js';

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);
	const twinfield = new Twinfield({ tokens: staticTokens(), fetch });

	return { articles: twinfield.company('1000').articles, requests };
}

const company = { organisation, code: '1000' };

const READ_REQUEST = '<read><type>article</type><office>1000</office><code>BIKE</code></read>';

const BIKE: ArticleInput = {
	code: 'BIKE',
	name: 'Bike summer edition',
	shortName: 'Bike summer',
	unitNameSingular: 'Piece',
	unitNamePlural: 'Pieces',
	vatCode: 'VH',
	allowChangeVatCode: false,
	allowDiscountOrPremium: true,
	allowChangeUnitPrice: false,
	allowDecimalQuantity: false,
	subArticles: [
		{
			code: 'BIKE.L',
			name: "Lady's bike summer edition",
			shortName: 'Lady summer',
			generalLedgerAccount: '8050',
			unitPriceExcl: '750',
		},
		{
			code: 'BIKE.M',
			name: "Man's bike summer edition",
			generalLedgerAccount: '8051',
			unitPriceInc: '919.6',
			costCenter: '00001',
			freeText3: 'Summer',
		},
	],
};

const BIKE_REQUEST =
	'<article><header><office>1000</office><code>BIKE</code><type>normal</type>' +
	'<name>Bike summer edition</name><shortname>Bike summer</shortname>' +
	'<unitnamesingular>Piece</unitnamesingular><unitnameplural>Pieces</unitnameplural>' +
	'<vatcode>VH</vatcode><allowchangevatcode>false</allowchangevatcode>' +
	'<allowdiscountorpremium>true</allowdiscountorpremium>' +
	'<allowchangeunitsprice>false</allowchangeunitsprice>' +
	'<allowdecimalquantity>false</allowdecimalquantity></header><lines>' +
	'<line><unitspriceexcl>750.00</unitspriceexcl><unitspriceinc/><units>1</units>' +
	'<name>Lady&apos;s bike summer edition</name><shortname>Lady summer</shortname>' +
	'<subcode>BIKE.L</subcode><freetext1>8050</freetext1><freetext2/><freetext3/></line>' +
	'<line><unitspriceexcl/><unitspriceinc>919.60</unitspriceinc><units>1</units>' +
	'<name>Man&apos;s bike summer edition</name><shortname/>' +
	'<subcode>BIKE.M</subcode><freetext1>8051</freetext1><freetext2>00001</freetext2>' +
	'<freetext3>Summer</freetext3></line></lines></article>';

describe('articles', () => {
	it('searches articles with the Finder', async () => {
		const { articles, requests } = client(xmlResponse(finderArticles));

		const page = await articles.search('*BIKE*').articleVat('exclusive').get();

		expect(requests[0]?.body).toContain('<type>ART</type>');
		expect(requests[0]?.body).toContain('<pattern>*BIKE*</pattern>');
		expect(requests[0]?.body).toMatch(/<string>vat<\/string>\s*<string>exclusive<\/string>/);
		expect(page.items).toEqual([
			{ company, code: '5DISCOUNT', name: '5% discount' },
			{ company, code: 'BIKE', name: 'Bike summer edition' },
		]);
	});

	it('lists the sub-articles of an article', async () => {
		const { articles, requests } = client(xmlResponse(finderSubArticles));

		const subArticles = await articles.subArticles('BIKE');

		expect(requests[0]?.body).toContain('<type>SAR</type>');
		expect(requests[0]?.body).toMatch(/<string>article<\/string>\s*<string>BIKE<\/string>/);
		expect(subArticles).toEqual([
			{ company, articleCode: 'BIKE', code: 'BIKE.L', name: "Lady's bike summer edition" },
			{ company, articleCode: 'BIKE', code: 'BIKE.M', name: "Man's bike summer edition" },
		]);
	});

	it('lists the only sub-article without code, and none for an unknown article', async () => {
		expect(await client(xmlResponse(finderSubArticlesWithoutCode)).articles.subArticles('5DISCOUNT')).toEqual([
			{ company, articleCode: '5DISCOUNT', code: null, name: '5% discount' },
		]);
		expect(await client(xmlResponse(finderSubArticlesNone)).articles.subArticles('NOPE')).toEqual([]);
	});

	it('throws on a sub-article row without name', async () => {
		const xml = finderSubArticlesWithoutCode.replace('<string>5% discount</string>', '<string />');

		await expect(client(xmlResponse(xml)).articles.subArticles('5DISCOUNT')).rejects.toThrow(
			'Finder sub-article row 0 of article 5DISCOUNT has no code column or no name',
		);
	});

	it('reads an article with its sub-articles', async () => {
		const { articles, requests } = client(xmlResponse(read));

		const article = await articles.get('BIKE');

		expect(processXmlRequest(requests[0]?.body)).toBe(READ_REQUEST);
		expect(article).toMatchObject({
			company,
			code: 'BIKE',
			status: 'active',
			type: 'normal',
			name: 'Bike summer edition',
			shortName: 'Bike summer',
			unitNameSingular: 'Piece',
			unitNamePlural: 'Pieces',
			vatCode: 'VH',
			allowChangeVatCode: false,
			performanceType: null,
			allowChangePerformanceType: false,
			percentage: false,
			allowDiscountOrPremium: true,
			allowChangeUnitPrice: false,
			allowDecimalQuantity: false,
		});
		expect(article.subArticles).toEqual([
			{
				code: 'BIKE.L',
				name: "Lady's bike summer edition",
				shortName: 'Lady summer',
				units: 1,
				unitPriceExcl: '750.00',
				unitPriceInc: '907.50',
				generalLedgerAccount: { code: '8050', name: 'Bike lady', shortName: null },
				costCenter: null,
				freeText3: null,
				status: 'active',
				inUse: true,
			},
			{
				code: 'BIKE.M',
				name: "Man's bike summer edition",
				shortName: null,
				units: 1,
				unitPriceExcl: '760.00',
				unitPriceInc: '919.60',
				generalLedgerAccount: { code: '8051', name: 'Bike man', shortName: null },
				costCenter: { code: '00001', name: 'Sales', shortName: null },
				freeText3: 'Summer',
				status: 'active',
				inUse: false,
			},
			expect.objectContaining({
				code: 'BIKE.K',
				generalLedgerAccount: { code: '8052', name: null, shortName: null },
				status: 'deleted',
			}),
		]);
		expect(subArticleOf(article, 'BIKE.M')?.name).toBe("Man's bike summer edition");
		expect(subArticleOf(article, null)).toBeUndefined();
		expect(activeSubArticles(article).map((subArticle) => subArticle.code)).toEqual(['BIKE.L', 'BIKE.M']);
	});

	it('reads a discount without performance type and sub-article code', async () => {
		const article = await client(xmlResponse(readDiscount)).articles.get('5DISCOUNT');

		expect(article).toMatchObject({
			type: 'discount',
			vatCode: null,
			unitNameSingular: null,
			performanceType: null,
			allowChangePerformanceType: null,
			percentage: true,
		});
		expect(article.subArticles[0]).toMatchObject({ code: null, unitPriceExcl: '5.00' });
		expect(subArticleOf(article, null)?.name).toBe('5% discount');
	});

	it('reads a performance type', async () => {
		const xml = read.replace('&lt;performancetype/&gt;', '&lt;performancetype&gt;services&lt;/performancetype&gt;');

		expect((await client(xmlResponse(xml)).articles.get('BIKE')).performanceType).toBe('services');
	});

	it.each([
		['an unknown type', '&lt;type&gt;normal', '&lt;type&gt;special', 'type'],
		['an invalid price', '750.00&lt;/unitspriceexcl', '750,00&lt;/unitspriceexcl', 'unitspriceexcl'],
		['no ledger account', '&gt;8050&lt;/freetext1', '&gt;&lt;/freetext1', 'expected a code'],
		['no sub-articles', /&lt;lines&gt;.*&lt;\/lines&gt;/s, '&lt;lines/&gt;', 'article/lines has no sub-articles.'],
	])('throws on %s', async (_name, search, replace, message) => {
		const xml = read.replace(search, replace);

		expect(xml).not.toBe(read);
		await expect(client(xmlResponse(xml)).articles.get('BIKE')).rejects.toThrow(UnexpectedResponseError);
		await expect(client(xmlResponse(xml)).articles.get('BIKE')).rejects.toThrow(message);
	});

	it('throws not found', async () => {
		const error = await client(xmlResponse(notFound))
			.articles.get('NOPE')
			.catch((error: unknown) => error);

		expect(error).toBeInstanceOf(ArticleNotFoundError);
		expect(error).toMatchObject({
			articleCode: 'NOPE',
			reason: 'Artikel NOPE bestaat niet.',
			message: 'Article NOPE not found: Artikel NOPE bestaat niet.',
		});
	});

	it('finds an article, or undefined', async () => {
		expect((await client(xmlResponse(read)).articles.find('BIKE'))?.code).toBe('BIKE');
		expect(await client(xmlResponse(notFound)).articles.find('NOPE')).toBeUndefined();
		await expect(client(xmlResponse(saveError)).articles.find('BIKE')).rejects.toBeInstanceOf(ProcessXmlError);
	});

	it('saves and reads back', async () => {
		const { articles, requests } = client(xmlResponse(save), xmlResponse(read));

		const article = await articles.save(BIKE);

		expect(article.subArticles[0]?.inUse).toBe(true);
		expect(requests).toHaveLength(2);
		expect(processXmlRequest(requests[0]?.body)).toBe(BIKE_REQUEST);
		expect(processXmlRequest(requests[1]?.body)).toBe(READ_REQUEST);
	});

	it('does not map save errors to not found', async () => {
		const error = await client(xmlResponse(saveError))
			.articles.save(BIKE)
			.catch((error: unknown) => error);

		expect(error).toBeInstanceOf(ProcessXmlError);
		expect((error as ProcessXmlError).result.errors()[0]?.text).toBe('Btw-code XX bestaat niet.');
	});

	it('sends only the settings that are set, and a discount percentage', async () => {
		const { articles, requests } = client(xmlResponse(save), xmlResponse(read), xmlResponse(save), xmlResponse(read));

		await articles.save({ code: 'BIKE', name: 'Bike', subArticles: [{ name: 'Bike', generalLedgerAccount: '8050' }] });
		await articles.save({
			code: '5DISCOUNT',
			type: 'discount',
			name: '5% discount',
			percentage: true,
			performanceType: 'services',
			allowChangePerformanceType: true,
			subArticles: [{ name: '5% discount', generalLedgerAccount: '8199', unitPriceExcl: '5', units: 2 }],
		});

		expect(processXmlRequest(requests[0]?.body)).toBe(
			'<article><header><office>1000</office><code>BIKE</code><type>normal</type><name>Bike</name>' +
				'<shortname/><unitnamesingular/><unitnameplural/><vatcode/></header><lines><line>' +
				'<unitspriceexcl/><unitspriceinc/><units>1</units><name>Bike</name><shortname/><subcode/>' +
				'<freetext1>8050</freetext1><freetext2/><freetext3/></line></lines></article>',
		);

		const discount = processXmlRequest(requests[2]?.body);

		expect(discount).toContain('<type>discount</type>');
		expect(discount).toContain(
			'<performancetype>services</performancetype><allowchangeperformancetype>true</allowchangeperformancetype>' +
				'<percentage>true</percentage>',
		);
		expect(discount).toContain('<unitspriceexcl>5.00</unitspriceexcl><unitspriceinc/><units>2</units>');
	});

	it('creates after checking the code is free', async () => {
		const { articles, requests } = client(xmlResponse(notFound), xmlResponse(save), xmlResponse(read));

		await articles.create(BIKE);

		expect(requests).toHaveLength(3);
		expect(processXmlRequest(requests[1]?.body)).toBe(BIKE_REQUEST);
	});

	it('refuses to create an existing code', async () => {
		const { articles, requests } = client(xmlResponse(read));

		const error = await articles.create(BIKE).catch((error: unknown) => error);

		expect(error).toBeInstanceOf(ArticleAlreadyExistsError);
		expect(error).toMatchObject({ articleCode: 'BIKE', message: 'Article BIKE already exists.' });
		expect(requests).toHaveLength(1);
	});

	it('updates a price, deletes and recovers sub-articles, and keeps the rest', async () => {
		const { articles, requests } = client(xmlResponse(read), xmlResponse(read), xmlResponse(save), xmlResponse(read));
		const article = await articles.get('BIKE');
		const [lady, , kid] = article.subArticles;

		if (lady === undefined || kid === undefined) {
			throw new Error('The fixture has three sub-articles.');
		}

		await articles.update('BIKE', {
			name: 'Bike winter edition',
			subArticles: [{ ...subArticleInput(lady), unitPriceExcl: '799.00', unitPriceInc: null }, subArticleInput(kid)],
			removeSubArticles: ['BIKE.M'],
		});

		expect(requests).toHaveLength(4);
		expect(processXmlRequest(requests[2]?.body)).toBe(
			'<article><header><office>1000</office><code>BIKE</code><type>normal</type>' +
				'<name>Bike winter edition</name><shortname>Bike summer</shortname>' +
				'<unitnamesingular>Piece</unitnamesingular><unitnameplural>Pieces</unitnameplural>' +
				'<vatcode>VH</vatcode><allowchangevatcode>false</allowchangevatcode>' +
				'<allowchangeperformancetype>false</allowchangeperformancetype><percentage>false</percentage>' +
				'<allowdiscountorpremium>true</allowdiscountorpremium>' +
				'<allowchangeunitsprice>false</allowchangeunitsprice>' +
				'<allowdecimalquantity>false</allowdecimalquantity></header><lines>' +
				'<line><unitspriceexcl>799.00</unitspriceexcl><unitspriceinc/><units>1</units>' +
				'<name>Lady&apos;s bike summer edition</name><shortname>Lady summer</shortname>' +
				'<subcode>BIKE.L</subcode><freetext1>8050</freetext1><freetext2/><freetext3/></line>' +
				'<line status="deleted"><unitspriceexcl>760.00</unitspriceexcl>' +
				'<unitspriceinc>919.60</unitspriceinc><units>1</units>' +
				'<name>Man&apos;s bike summer edition</name><shortname/>' +
				'<subcode>BIKE.M</subcode><freetext1>8051</freetext1><freetext2>00001</freetext2>' +
				'<freetext3>Summer</freetext3></line>' +
				'<line status="active"><unitspriceexcl>350.00</unitspriceexcl>' +
				'<unitspriceinc>423.50</unitspriceinc><units>1</units>' +
				'<name>Kid&apos;s bike summer edition</name><shortname>Kid summer</shortname>' +
				'<subcode>BIKE.K</subcode><freetext1>8052</freetext1><freetext2/><freetext3/></line>' +
				'</lines></article>',
		);
	});

	it('adds and removes an unsaved sub-article, and refuses an unknown one', async () => {
		const { articles, requests } = client(xmlResponse(readDiscount), xmlResponse(save), xmlResponse(read));

		await articles.update('5DISCOUNT', {
			subArticles: [{ code: 'X', name: 'X', generalLedgerAccount: '8199' }],
			removeSubArticles: ['X'],
		});

		expect(processXmlRequest(requests[1]?.body)).not.toContain('<subcode>X</subcode>');
		await expect(
			client(xmlResponse(readDiscount)).articles.update('5DISCOUNT', { removeSubArticles: ['NOPE'] }),
		).rejects.toThrow(new TypeError('Article 5DISCOUNT has no sub-article NOPE.'));
	});

	it('update refuses a missing article without saving', async () => {
		const { articles, requests } = client(xmlResponse(notFound));

		await expect(articles.update('NOPE', { name: 'Nope' })).rejects.toBeInstanceOf(ArticleNotFoundError);
		expect(requests).toHaveLength(1);
	});

	it('round trips a read article', async () => {
		const { articles, requests } = client(xmlResponse(read), xmlResponse(save), xmlResponse(read));

		await articles.save(articleInput(await articles.get('BIKE')));

		const request = processXmlRequest(requests[1]?.body);

		expect(request).toContain('<line status="deleted"><unitspriceexcl>350.00</unitspriceexcl>');
		expect(request).toContain('<freetext2>00001</freetext2>');
	});

	it('deletes an article, after checking it exists', async () => {
		const { articles, requests } = client(xmlResponse(read), xmlResponse(deleted));

		expect(await articles.delete('BIKE')).toBe('deleted');
		expect(processXmlRequest(requests[1]?.body)).toBe(
			'<article><header status="deleted"><office>1000</office><code>BIKE</code></header></article>',
		);
	});

	it('hides an article in use', async () => {
		expect(await client(xmlResponse(read), xmlResponse(deleteHidden)).articles.delete('BIKE')).toBe('hidden');
	});

	it('throws when the article stays active, and never creates a missing one', async () => {
		await expect(client(xmlResponse(read), xmlResponse(activate)).articles.delete('BIKE')).rejects.toThrow(
			new UnexpectedResponseError('Article BIKE is still active after deleting it.'),
		);

		const { articles, requests } = client(xmlResponse(notFound));

		await expect(articles.delete('NOPE')).rejects.toBeInstanceOf(ArticleNotFoundError);
		expect(requests).toHaveLength(1);
	});

	it('activates an article', async () => {
		const { articles, requests } = client(xmlResponse(read), xmlResponse(activate));

		await articles.activate('BIKE');

		expect(processXmlRequest(requests[1]?.body)).toBe(
			'<article><header status="active"><office>1000</office><code>BIKE</code></header></article>',
		);
	});

	it('needs a company', async () => {
		const articles = new Twinfield({ tokens: staticTokens(), fetch: mockFetch().fetch }).articles;

		await expect(articles.get('BIKE')).rejects.toThrow(
			new CompanyError("Articles belong to a company: use company('1000') first."),
		);
	});

	const sub = { name: 'Bike', generalLedgerAccount: '8050' };

	it.each<[string, ArticleInput, ErrorConstructor, string]>([
		['an empty code', { code: '', name: 'Bike', subArticles: [sub] }, TypeError, 'Article code must be 1 to 16'],
		['a long code', { code: 'A'.repeat(17), name: 'Bike', subArticles: [sub] }, TypeError, 'Article code'],
		['an empty name', { code: 'BIKE', name: '', subArticles: [sub] }, TypeError, 'Article name must not be empty.'],
		['a long name', { code: 'BIKE', name: 'a'.repeat(41), subArticles: [sub] }, TypeError, 'Article name'],
		[
			'a long short name',
			{ code: 'BIKE', name: 'Bike', shortName: 'a'.repeat(21), subArticles: [sub] },
			TypeError,
			'Article short name',
		],
		[
			'a long unit name',
			{ code: 'BIKE', name: 'Bike', unitNamePlural: 'a'.repeat(21), subArticles: [sub] },
			TypeError,
			'Article unit name (plural)',
		],
		['an invalid VAT code', { code: 'BIKE', name: 'Bike', vatCode: 'v h', subArticles: [sub] }, TypeError, 'v h'],
		[
			'a normal article with a percentage',
			{ code: 'BIKE', name: 'Bike', percentage: true, subArticles: [sub] },
			TypeError,
			'only a discount or premium can be a percentage',
		],
		['no sub-articles', { code: 'BIKE', name: 'Bike', subArticles: [] }, TypeError, 'needs at least one sub-article'],
		[
			'only deleted sub-articles',
			{ code: 'BIKE', name: 'Bike', subArticles: [{ ...sub, status: 'deleted' }] },
			TypeError,
			'needs at least one sub-article',
		],
		[
			'several sub-articles, one without code',
			{ code: 'BIKE', name: 'Bike', subArticles: [sub, { ...sub, code: 'M' }] },
			TypeError,
			'each of them needs a code',
		],
		[
			'a sub-article twice',
			{
				code: 'BIKE',
				name: 'Bike',
				subArticles: [
					{ ...sub, code: 'M' },
					{ ...sub, code: 'M' },
				],
			},
			TypeError,
			'Article BIKE has sub-article M twice.',
		],
		[
			'an empty sub-article name',
			{ code: 'BIKE', name: 'Bike', subArticles: [{ ...sub, name: '' }] },
			TypeError,
			'Sub-article name must not be empty.',
		],
		[
			'a long sub-article name',
			{ code: 'BIKE', name: 'Bike', subArticles: [{ ...sub, name: 'a'.repeat(81) }] },
			TypeError,
			'Sub-article name',
		],
		[
			'an empty sub-article code',
			{ code: 'BIKE', name: 'Bike', subArticles: [{ ...sub, code: '' }] },
			TypeError,
			'Sub-article code must be 1 to 16',
		],
		[
			'a long sub-article code',
			{ code: 'BIKE', name: 'Bike', subArticles: [{ ...sub, code: 'A'.repeat(17) }] },
			TypeError,
			'Sub-article code',
		],
		[
			'no general ledger account',
			{ code: 'BIKE', name: 'Bike', subArticles: [{ ...sub, generalLedgerAccount: '' }] },
			TypeError,
			'Sub-article general ledger account must not be empty.',
		],
		[
			'a long cost center',
			{ code: 'BIKE', name: 'Bike', subArticles: [{ ...sub, costCenter: '1'.repeat(17) }] },
			TypeError,
			'Sub-article cost center',
		],
		[
			'units 0',
			{ code: 'BIKE', name: 'Bike', subArticles: [{ ...sub, units: 0 }] },
			RangeError,
			'Sub-article units must be a whole number of 1 or more, 0 given.',
		],
		[
			'an invalid price',
			{ code: 'BIKE', name: 'Bike', subArticles: [{ ...sub, unitPriceExcl: '7,50' }] },
			TypeError,
			'7,50',
		],
	])('refuses %s without sending', async (_name, input, ErrorClass, message) => {
		const { articles, requests } = client();

		const error = await articles.create(input).catch((error: unknown) => error);

		expect(error).toBeInstanceOf(ErrorClass);
		expect((error as Error).message).toContain(message);
		expect(requests).toHaveLength(0);
	});
});
