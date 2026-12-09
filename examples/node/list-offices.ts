/**
 * Lists the offices you have access to.
 *
 *   npx twf login      # once: log in with your browser
 *   npm run offices
 */
import { Twinfield } from '@solvebeam/twinfield';
import { defaultCredentials } from '@solvebeam/twinfield/node';

const twinfield = new Twinfield({ tokens: await defaultCredentials() });
const offices = await twinfield.offices.list();

console.log(`Offices (${offices.length}):`);

for (const office of offices) {
	console.log(`- ${office.code} ${office.name}`);
}
