import viteConfig from "./vite.config.js";

export default {
	...viteConfig,
	test: {
		environment: "happy-dom",
		include: ["tests/**/*.test.ts"],
		clearMocks: true,
		restoreMocks: true,
		coverage: {
			provider: "v8",
			reportsDirectory: "../target/coverage/vue",
			reporter: ["text", "json-summary"],
			include: ["src/**/*.{ts,vue}"],
			exclude: ["src/env.d.ts", "src/main.ts", "src/main-lite.ts"],
			thresholds: {
				statements: 80,
				branches: 60,
				functions: 82,
				lines: 85,
			},
		},
	},
};
