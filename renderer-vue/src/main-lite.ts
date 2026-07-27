import {
	createAgentUiRuntime,
	installAgentUiRuntime,
} from "./renderer-runtime.js";
import "./agent-ui.css";

const runtime = createAgentUiRuntime();

export const { mount, readEmbeddedPayload, autoMount } = runtime;

installAgentUiRuntime(runtime);
