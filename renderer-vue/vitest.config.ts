import viteConfig from "./vite.config.js";

export default {
	...viteConfig,
	// The optional host adapter imports the same DOM controls as MCP Apps.
	server: { fs: { allow: [".", "../integrations/web", "../integrations/shared"] } },
	test: {
		environment: "happy-dom",
		css: { include: [/integrations\/web\/style\.css/] },
		include: ["tests/**/*.test.ts"],
		clearMocks: true,
		restoreMocks: true,
		coverage: {
			provider: "v8",
			reportsDirectory: "../target/coverage/vue",
			reporter: ["text", "json-summary"],
			include: ["src/**/*.{ts,vue}", "interactive/**/*.vue"],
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
