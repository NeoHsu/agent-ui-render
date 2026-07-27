import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite";

export default defineConfig({
	plugins: [vue()],
	define: {
		"process.env.NODE_ENV": JSON.stringify("production"),
	},
	build: {
		outDir: "../generated",
		emptyOutDir: false,
		minify: "esbuild",
		cssMinify: true,
		lib: {
			entry: "src/main-lite.ts",
			name: "AgentUiRenderLite",
			formats: ["iife"],
			fileName: () => "renderer-lite.js",
		},
		rollupOptions: {
			output: {
				assetFileNames: (assetInfo: { names?: string[] }) =>
					assetInfo.names?.some((name) => name.endsWith(".css"))
						? "renderer.css"
						: "[name][extname]",
			},
		},
	},
});
