import { defineConfig } from "vite";

import { rendererConfig } from "./vite.renderer.config";

export default defineConfig(
	rendererConfig({
		entry: "src/main.ts",
		name: "AgentUiRender",
		fileName: "renderer.js",
	}),
);
