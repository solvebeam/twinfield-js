// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import mermaid from 'astro-mermaid';

export default defineConfig({
	site: 'https://js.twinfield.solvebeam.com',
	integrations: [
		// Before Starlight, so ```mermaid code blocks are rendered as diagrams instead of code.
		mermaid({ theme: 'default', autoTheme: true }),
		starlight({
			title: 'JavaScript Twinfield SDK',
			description: 'Modern JavaScript SDK for the Twinfield API, built on web standards.',
			logo: {
				src: './src/assets/brand/twinfield/twinfield-icon.svg',
				alt: 'Twinfield',
			},
			favicon: '/favicon.svg',
			head: [
				// Social preview image for every page; the source is src/assets/og-image.svg.
				{ tag: 'meta', attrs: { property: 'og:image', content: 'https://js.twinfield.solvebeam.com/og-image.png' } },
				{ tag: 'meta', attrs: { property: 'og:image:width', content: '1200' } },
				{ tag: 'meta', attrs: { property: 'og:image:height', content: '630' } },
				{
					tag: 'meta',
					attrs: {
						property: 'og:image:alt',
						content: 'JavaScript Twinfield SDK: a modern TypeScript SDK for the Twinfield accounting API.',
					},
				},
			],
			editLink: {
				baseUrl: 'https://github.com/solvebeam/twinfield-js/edit/main/docs/',
			},
			lastUpdated: true,
			customCss: ['./src/styles/custom.css'],
			components: {
				Footer: './src/components/Footer.astro',
				SocialIcons: './src/components/SocialIcons.astro',
			},
			expressiveCode: {
				themes: ['github-dark-default', 'github-light-default'],
				styleOverrides: {
					borderRadius: '0.6rem',
				},
			},
			sidebar: [
				{
					label: 'Start here',
					items: [
						{ label: 'Installation', slug: 'getting-started/installation' },
						{ label: 'Command line and scripts', slug: 'getting-started/command-line' },
						{ label: 'Log in (OAuth 2.0)', slug: 'guides/oauth2' },
						{ label: 'Twinfield Connect', slug: 'guides/twinfield-connect' },
						{ label: 'Access tokens', slug: 'guides/access-tokens' },
						{ label: 'Offices and companies', slug: 'guides/companies' },
						{ label: 'Errors', slug: 'guides/errors' },
						{ label: 'Rate limits', slug: 'guides/rate-limits' },
						{ label: 'Custom fetch and timeouts', slug: 'guides/fetch' },
					],
				},
				{
					label: 'Examples',
					items: [
						{ label: 'Overview', slug: 'examples' },
						{ slug: 'examples/node' },
						{ slug: 'examples/cloudflare-worker' },
					],
				},
				// The groups below follow the API reference on developers.twinfield.com/documentation, with the same names and order.
				{
					label: 'Web services',
					items: [
						{ label: 'XML web services (ProcessXml)', slug: 'guides/process-xml' },
						{ label: 'Command & Query', slug: 'guides/command-query' },
						{ label: 'REST API', slug: 'guides/rest-api' },
						{ label: 'Finder', slug: 'guides/finder' },
					],
				},
				{
					label: 'Master Data',
					items: [
						{ label: 'Articles', slug: 'guides/articles' },
						{ label: 'Bank books and cash books', slug: 'guides/bank-and-cash-books' },
						{ label: 'Budgets', slug: 'guides/budgets' },
						{ label: 'Currencies', slug: 'guides/currencies' },
						{ label: 'Customers and suppliers', slug: 'guides/customers-and-suppliers' },
						{ label: 'Dimensions', slug: 'guides/dimensions' },
						{ label: 'Dimension types and groups', slug: 'guides/dimension-types-and-groups' },
						{ label: 'Fixed assets', slug: 'guides/fixed-assets' },
						{ label: 'Rates', slug: 'guides/rates' },
						{ label: 'Users', slug: 'guides/users' },
						{ label: 'VAT codes', slug: 'guides/vat-codes' },
					],
				},
				{
					// Named after the tags of the Swagger definition of the REST API.
					label: 'REST API',
					items: [
						{ label: 'Bank feeds', slug: 'guides/bank-feeds' },
						{ label: 'Ledger accounts', slug: 'guides/ledger-accounts' },
						{ label: 'Posting rules', slug: 'guides/posting-rules' },
						{ label: 'Sales articles', slug: 'guides/sales-articles' },
					],
				},
				{
					label: 'Transaction Data',
					items: [
						{ label: 'Transactions', slug: 'guides/transactions' },
						{ label: 'Deleted transactions and blocked values', slug: 'guides/deleted-transactions' },
						{ label: 'Electronic bank statements', slug: 'guides/electronic-bank-statements' },
						{ label: 'Sales invoices', slug: 'guides/sales-invoices' },
						{ label: 'Time entries', slug: 'guides/time-entries' },
					],
				},
				{
					label: 'Request Data',
					items: [{ label: 'Browse data', slug: 'guides/browse-data' }],
				},
				{
					label: 'Miscellaneous',
					items: [
						{ label: 'VAT returns', slug: 'guides/declarations' },
						{ label: 'Reporting structures', slug: 'guides/hierarchies' },
						{ label: 'Matching', slug: 'guides/matching' },
						{ label: 'Pay & Collect', slug: 'guides/pay-and-collect' },
						{ label: 'Periods', slug: 'guides/periods' },
					],
				},
				{
					label: 'Twinfield knowledge base',
					items: [{ autogenerate: { directory: 'knowledge-base' } }],
				},
				{
					label: 'Reference',
					items: [
						{ label: 'Coming from PHP', slug: 'reference/porting' },
						{ label: 'Development and testing', slug: 'reference/development' },
						{ label: 'Twinfield web services manuals', slug: 'reference/manuals' },
						{ label: 'Changelog', link: 'https://github.com/solvebeam/twinfield-js/blob/main/CHANGELOG.md' },
						{ label: 'PHP Twinfield SDK', link: 'https://php.twinfield.solvebeam.com/' },
					],
				},
			],
		}),
	],
});
