<script setup lang="ts">
import { computed, type Component, useId, watch } from "vue";
import type {
  UIEmphasis,
  UIDensity,
  Report,
  UITheme,
} from "./types";
import ReportContent from "./components/ReportContent.vue";
import ReportFooter from "./components/ReportFooter.vue";
import ReportHeader from "./components/ReportHeader.vue";
import ReportNavigation from "./components/ReportNavigation.vue";
import ReportPanel from "./components/ReportPanel.vue";
import ThemeToggle from "./components/ThemeToggle.vue";
import { usePanelNavigation } from "./composables/usePanelNavigation.js";
import { useThemeControl } from "./composables/useThemeControl.js";

const emit = defineEmits<{
  themeChange: [theme: UITheme];
}>();

const props = withDefaults(
  defineProps<{
    input: Report;
    theme?: UITheme;
    density?: UIDensity;
    emphasis?: UIEmphasis;
    syncFragment?: boolean;
    advancedChartComponent?: Component;
  }>(),
  {
    syncFragment: true,
  },
);

const title = computed(() => props.input.title || "Agent UI Report");
const summary = computed(() => props.input.summary);
const densityName = computed(
  () => props.density ?? props.input.density ?? "comfortable",
);
const emphasisName = computed(
  () => props.emphasis ?? props.input.emphasis ?? "strong",
);
const datasets = computed(() => props.input.datasets ?? {});
const panels = computed(() =>
  props.input.version === 3 ? (props.input.panels ?? []) : [],
);
const themeControl = computed(() => props.input.themeControl);
const idPrefix = `agent-report-${useId().replace(/[^a-z0-9-]/gi, "")}`;

const { theme: themeName, canToggle, toggle } = useThemeControl({
  hostTheme: computed(() => props.theme),
  fixedTheme: computed(() => props.input.theme),
  control: themeControl,
});
watch(themeName, (theme) => emit("themeChange", theme), { immediate: true });

const { activeId, activate } = usePanelNavigation({
  panels,
  syncFragment: computed(() => props.syncFragment),
});
const activePanelId = computed({
  get: () => activeId.value,
  set: (id: string) => activate(id),
});
</script>

<template>
  <article
    class="agent-ui-render"
    :data-theme="themeName"
    :data-report-version="input.version"
    :data-theme-control="themeControl ? 'true' : undefined"
    :data-light-theme="themeControl?.light"
    :data-density="densityName"
    :data-emphasis="emphasisName"
  >
    <ReportHeader :title="title" :summary="summary">
      <template #actions>
        <ThemeToggle
          v-if="canToggle"
          :theme="themeName"
          @toggle="toggle"
        />
      </template>
    </ReportHeader>

    <ReportContent
      :content="input"
      :datasets="datasets"
      :heading-level="2"
      :theme="themeName"
      :advanced-chart-component="advancedChartComponent"
    />

    <ReportNavigation
      v-if="panels.length"
      v-model="activePanelId"
      :panels="panels"
      :id-prefix="idPrefix"
    />
    <ReportPanel
      v-for="panel in panels"
      :key="panel.id"
      :panel="panel"
      :active="panel.id === activePanelId"
      :datasets="datasets"
      :id-prefix="idPrefix"
      :theme="themeName"
      :advanced-chart-component="advancedChartComponent"
    />

    <ReportFooter />
  </article>
</template>

<style src="./agent-ui.css"></style>
