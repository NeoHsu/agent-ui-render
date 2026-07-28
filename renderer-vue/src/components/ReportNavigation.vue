<script setup lang="ts">
import { nextTick, useTemplateRef } from "vue";
import type { ReportPanel } from "../types.js";

const props = defineProps<{
  panels: readonly ReportPanel[];
  idPrefix: string;
}>();

const activeId = defineModel<string>({ required: true });
const tablist = useTemplateRef<HTMLElement>("tablist");

function tabId(panel: ReportPanel): string {
  return `${props.idPrefix}-tab-${panel.id}`;
}

function panelId(panel: ReportPanel): string {
  return `${props.idPrefix}-panel-${panel.id}`;
}

function activate(id: string): void {
  if (props.panels.some((panel) => panel.id === id)) activeId.value = id;
}

async function activateAndFocus(index: number): Promise<void> {
  const panel = props.panels[index];
  if (!panel) return;
  activeId.value = panel.id;
  await nextTick();
  tablist.value
    ?.querySelectorAll<HTMLButtonElement>(".report-tab")
    .item(index)
    .focus();
}

function onTabKeydown(event: KeyboardEvent, index: number): void {
  let nextIndex: number | undefined;
  switch (event.key) {
    case "ArrowLeft":
      nextIndex = (index - 1 + props.panels.length) % props.panels.length;
      break;
    case "ArrowRight":
      nextIndex = (index + 1) % props.panels.length;
      break;
    case "Home":
      nextIndex = 0;
      break;
    case "End":
      nextIndex = props.panels.length - 1;
      break;
    default:
      return;
  }
  event.preventDefault();
  void activateAndFocus(nextIndex);
}

function onSelect(event: Event): void {
  const select = event.currentTarget as HTMLSelectElement;
  activate(select.value);
}
</script>

<template>
  <nav class="report-navigation" aria-label="Report sections">
    <div ref="tablist" class="report-tablist" role="tablist">
      <button
        v-for="(panel, index) in panels"
        :id="tabId(panel)"
        :key="panel.id"
        type="button"
        class="report-tab"
        role="tab"
        :aria-selected="panel.id === activeId"
        :aria-controls="panelId(panel)"
        :tabindex="panel.id === activeId ? 0 : -1"
        @click="activate(panel.id)"
        @keydown="onTabKeydown($event, index)"
      >
        {{ panel.label }}
      </button>
    </div>
    <div class="report-panel-select-wrap">
      <label :for="`${idPrefix}-panel-select`">Report section</label>
      <select
        :id="`${idPrefix}-panel-select`"
        class="report-panel-select"
        :value="activeId"
        @change="onSelect"
      >
        <option
          v-for="panel in panels"
          :key="panel.id"
          :value="panel.id"
        >
          {{ panel.label }}
        </option>
      </select>
    </div>
  </nav>
</template>
