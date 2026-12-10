// Checks that the recorded SOAP and REST responses in tests/fixtures are the same as in twinfield-php, so a fix in
// one SDK's fixtures reaches the other. Usage: node scripts/check-fixtures.mjs ../php-twinfield/tests/Fixtures
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const php = process.argv[2];

if (php === undefined) {
	console.error('Usage: node scripts/check-fixtures.mjs <tests/Fixtures of twinfield-php>');
	process.exit(2);
}

const problems = [];
let checked = 0;

for (const directory of ['rest', 'soap']) {
	for (const name of await readdir(join('tests/fixtures', directory))) {
		const ours = await readFile(join('tests/fixtures', directory, name));
		const theirs = await readFile(join(php, directory, name)).catch(() => undefined);

		checked++;

		if (theirs === undefined) {
			problems.push(`${directory}/${name}: not in twinfield-php`);
		} else if (!ours.equals(theirs)) {
			problems.push(`${directory}/${name}: differs from twinfield-php`);
		}
	}
}

for (const problem of problems) {
	console.error(problem);
}

console.log(`${checked} fixtures checked, ${problems.length} problems.`);
process.exit(problems.length === 0 ? 0 : 1);
