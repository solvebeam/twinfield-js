import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		include: ['tests/**/*.test.ts'],
		coverage: {
			provider: 'v8',
			include: ['src/**'],
			// Interactive: a browser login with a loopback server, and the command line around it.
			exclude: ['src/node/cli.ts', 'src/node/login.ts'],
			reporter: ['text-summary', 'html'],
			thresholds: {
				statements: 95,
				branches: 90,
				functions: 95,
				lines: 95,
			},
		},
	},
});
