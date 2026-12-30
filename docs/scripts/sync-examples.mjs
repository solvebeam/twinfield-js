// Copies examples/**/README.md and PORTING.md into the docs, so the repository files stay the single source.
//
// examples/README.md      → src/content/docs/examples/index.md
// examples/node/README.md → src/content/docs/examples/node.md
// PORTING.md              → src/content/docs/reference/porting.md

import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const docsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoDir = path.resolve(docsDir, '..');
const examplesDir = path.join(repoDir, 'examples');
const outDir = path.join(docsDir, 'src/content/docs/examples');

const repoUrl = 'https://github.com/solvebeam/twinfield-js';

// Repository files that have their own page in the docs.
const pageForRepoFile = {
	'README.md': '/',
	'PORTING.md': '/reference/porting/',
};

// Title and description in search results. A file without an entry gets its heading and first paragraph.
const searchMeta = {
	'examples/README.md': {
		title: 'Twinfield API examples in JavaScript and TypeScript',
		description:
			'Example apps for the Twinfield API in JavaScript: a Node.js script and a Cloudflare Worker that log in and list your offices.',
	},
	'examples/node/README.md': {
		title: 'Twinfield API example for Node.js: list offices',
		description:
			'Example Node.js script for the Twinfield API: log in once with npx twf login and list the offices you have access to.',
	},
	'examples/cloudflare-worker/README.md': {
		title: 'Twinfield API example for Cloudflare Workers',
		description:
			'Example Cloudflare Worker for the Twinfield API: log in with OAuth 2.0, keep the refresh token in KV and list the offices as JSON.',
	},
	'PORTING.md': {
		title: 'From twinfield-php to the Twinfield JavaScript SDK',
		description:
			'What changes when you move from the PHP Twinfield SDK to the JavaScript SDK: async calls, plain objects, error classes and fetch.',
	},
};

async function findReadmes(dir) {
	const found = [];

	for (const entry of await readdir(dir, { withFileTypes: true })) {
		const full = path.join(dir, entry.name);

		if (entry.isDirectory()) {
			if (entry.name !== 'node_modules' && !entry.name.startsWith('.')) {
				found.push(...(await findReadmes(full)));
			}
		} else if (entry.name === 'README.md') {
			found.push(full);
		}
	}

	return found;
}

/** Rewrites a relative link in a README so it works on the docs site. */
function rewriteLink(href, fileDir) {
	if (/^[a-z]+:/i.test(href) || href.startsWith('#') || href.startsWith('/')) {
		return href;
	}

	const [target, hash = ''] = href.split('#');
	const resolved = path
		.relative(repoDir, path.resolve(fileDir, target))
		.split(path.sep)
		.join('/');
	const withHash = hash ? `${resolved}#${hash}` : resolved;

	if (pageForRepoFile[resolved]) {
		return pageForRepoFile[resolved] + (hash ? `#${hash}` : '');
	}

	const isExamplePage = resolved.startsWith('examples') && existsSync(path.join(repoDir, resolved, 'README.md'));

	if (isExamplePage) {
		const page = resolved === 'examples' ? '/examples/' : `/${resolved}/`;

		return page + (hash ? `#${hash}` : '');
	}

	const kind = existsSync(path.join(repoDir, resolved)) && !path.extname(resolved) ? 'tree' : 'blob';

	return `${repoUrl}/${kind}/main/${withHash}`;
}

/** Turns a Markdown file with a "# Title" into a Starlight page. */
function toPage(markdown, filePath, { order, source } = {}) {
	const fileDir = path.dirname(filePath);
	const relativeFile = path.relative(repoDir, filePath).split(path.sep).join('/');

	const titleMatch = markdown.match(/^# (.+)\n+/m);

	if (!titleMatch) {
		throw new Error(`${relativeFile} has no "# Title" heading.`);
	}

	const title = titleMatch[1].trim();
	let body = markdown.replace(titleMatch[0], '');

	const firstParagraph = body.split(/\n\s*\n/)[0];
	const meta = searchMeta[relativeFile];
	const firstParagraphText = firstParagraph
		.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
		.replace(/`/g, '')
		.replace(/\s+/g, ' ')
		.trim();
	const description = meta?.description ?? firstParagraphText;

	// Leave fenced code blocks alone, only rewrite links in the prose.
	body = body
		.split(/(```[\s\S]*?```)/)
		.map((part, index) =>
			index % 2 === 1 ? part : part.replace(/\]\(([^)\s]+)\)/g, (_match, href) => `](${rewriteLink(href, fileDir)})`),
		)
		.join('');

	if (source) {
		body = `${body.trimEnd()}\n\n## Source\n\nView [\`${source}\`](${repoUrl}/tree/main/${source}) on GitHub.\n`;
	}

	const frontmatter = [
		'---',
		`title: ${JSON.stringify(title)}`,
		description ? `description: ${JSON.stringify(description)}` : null,
		`editUrl: ${JSON.stringify(`${repoUrl}/edit/main/${relativeFile}`)}`,
		order === undefined ? null : `sidebar:\n  order: ${order}`,
		meta ? `head:\n  - tag: title\n    content: ${JSON.stringify(meta.title)}` : null,
		'---',
		'',
		`<!-- Generated from ${relativeFile} by docs/scripts/sync-examples.mjs, do not edit. -->`,
		'',
	]
		.filter((line) => line !== null)
		.join('\n');

	return frontmatter + body;
}

const indexMarkdown = await readFile(path.join(examplesDir, 'README.md'), 'utf8');

// The order of the list items in examples/README.md is the order in the sidebar.
const order = [...indexMarkdown.matchAll(/^- \[[^\]]+\]\(([^)#]+)\/\)/gm)].map((match) => match[1]);

await rm(outDir, { recursive: true, force: true });

const readmes = (await findReadmes(examplesDir)).sort();

for (const readme of readmes) {
	const relativeDir = path.relative(examplesDir, path.dirname(readme)).split(path.sep).join('/');
	const target = relativeDir === '' ? path.join(outDir, 'index.md') : path.join(outDir, `${relativeDir}.md`);
	const position = order.indexOf(relativeDir);

	await mkdir(path.dirname(target), { recursive: true });
	await writeFile(
		target,
		toPage(await readFile(readme, 'utf8'), readme, {
			order: position === -1 ? undefined : position,
			source: relativeDir === '' ? undefined : `examples/${relativeDir}`,
		}),
	);

	console.log(`${path.relative(repoDir, readme)} → ${path.relative(docsDir, target)}`);
}

const porting = path.join(repoDir, 'PORTING.md');
const portingTarget = path.join(docsDir, 'src/content/docs/reference/porting.md');

await mkdir(path.dirname(portingTarget), { recursive: true });
await writeFile(portingTarget, toPage(await readFile(porting, 'utf8'), porting));

console.log(`PORTING.md → ${path.relative(docsDir, portingTarget)}`);
console.log(`Synced ${readmes.length} example pages and PORTING.md.`);
