import { defineConfig } from "vite";

import { rendererConfig } from "./vite.renderer.config";

export default defineConfig(
	rendererConfig({
		entry: "src/main-lite.ts",
		name: "AgentUiRenderLite",
		fileName: "renderer-lite.js",
	}),
);
