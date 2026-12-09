/**
 * Lists the offices the user has access to.
 *
 *   npm run offices
 */
import { RefreshTokenProvider, Twinfield } from '@solvebeam/twinfield';
import { oauthClient, required } from './shared.ts';

const tokens = new RefreshTokenProvider({
	oauth: oauthClient(),
	refreshToken: required('TWINFIELD_REFRESH_TOKEN'),
	onRefreshToken: (refreshToken) => {
		// Twinfield may rotate the refresh token: store the new one.
		console.error(`New refresh token: TWINFIELD_REFRESH_TOKEN=${refreshToken}`);
	},
});

const twinfield = new Twinfield({ tokens });
const offices = await twinfield.offices.list();

console.table(offices.map(({ code, name, country, companyId }) => ({ code, name, country, companyId })));
console.log(`${offices.length} offices, rate limit remaining: ${twinfield.lastRateLimit?.remaining ?? 'unknown'}`);
