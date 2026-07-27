import VegaLiteChart from "./components/charts/VegaLiteChart.vue";
import {
	createAgentUiRuntime,
	installAgentUiRuntime,
} from "./renderer-runtime.js";
import "./agent-ui.css";

const runtime = createAgentUiRuntime(VegaLiteChart);

export const { mount, readEmbeddedPayload, autoMount } = runtime;

installAgentUiRuntime(runtime);
