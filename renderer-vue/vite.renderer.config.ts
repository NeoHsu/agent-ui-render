import vue from "@vitejs/plugin-vue";
import type { UserConfig } from "vite";

type RendererBuild = {
	entry: string;
	name: string;
	fileName: string;
};

export function rendererConfig(build: RendererBuild): UserConfig {
	return {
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
				entry: build.entry,
				name: build.name,
				formats: ["iife"],
				fileName: () => build.fileName,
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
	};
}
