<script setup lang="ts">
import { onMounted, toRaw, useTemplateRef, watch } from "vue";
import type { ValidatedForm } from "../../integrations/shared/form.ts";
import { renderForm, type Send } from "../../integrations/web/form.ts";
import styles from "../../integrations/web/style.css?inline";

// Optional, client-side adapter, deliberately not part of the report handoff.
// The host must validate the definition with planForm before crossing into Vue.
const props = defineProps<{ form: ValidatedForm; send?: Send }>();
const host = useTemplateRef<HTMLDivElement>("host");

onMounted(() => {
	const node = host.value;
	if (!node) return;
	const shadow = node.attachShadow({ mode: "open" });
	const style = document.createElement("style");
	style.textContent = styles;
	shadow.append(style);
	watch(
		[() => props.form, () => props.send],
		([form, deliver], _, onCleanup) => {
			// Never reroute an existing review if the host switches chats.
			const container = document.createElement("div");
			const send: Send = async (text) => {
				if (!container.isConnected || props.form !== form || !deliver || props.send !== deliver) return false;
				return deliver(text);
			};
			container.append(renderForm(structuredClone(toRaw(form)), deliver ? send : undefined));
			shadow.append(container);
			onCleanup(() => container.remove());
		},
		{ immediate: true },
	);
});
</script>

<template>
	<div ref="host" />
</template>
