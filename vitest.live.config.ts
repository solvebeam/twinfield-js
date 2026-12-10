import { defineConfig } from 'vitest/config';

// Opt-in tests against the live Twinfield API, see tests/live. Not part of `npm test`.
export default defineConfig({
	test: {
		include: ['tests/live/**/*.live.ts'],
		testTimeout: 60_000,
		hookTimeout: 60_000,
		// One at a time: the rate limit of Twinfield is per user.
		fileParallelism: false,
	},
});
