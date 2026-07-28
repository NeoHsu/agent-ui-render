<script setup lang="ts">
import { computed, type Component } from "vue";
import type {
  Dataset,
  ReportContent,
  UITheme,
  ViewIntent,
} from "../types.js";
import { resolveViewLayout } from "../view-layout.js";
import AlertList from "./AlertList.vue";
import AssumptionList from "./AssumptionList.vue";
import InsightList from "./InsightList.vue";
import MarkdownBlock from "./MarkdownBlock.vue";
import MetricGrid from "./MetricGrid.vue";
import ReportViewBlock from "./ReportViewBlock.vue";

const props = withDefaults(
  defineProps<{
    content: ReportContent;
    datasets: Record<string, Dataset>;
    headingLevel?: 2 | 3;
    theme?: UITheme;
    advancedChartComponent?: Component;
  }>(),
  {
    headingLevel: 2,
    theme: "report-light",
  },
);

const alerts = computed(() => props.content.alerts ?? []);
const metrics = computed(() => props.content.metrics ?? []);
const insights = computed(() => props.content.insights ?? []);
const markdownSections = computed(() => props.content.markdown ?? []);
const views = computed(() => props.content.views ?? []);
const orderedViews = computed(() => [
  ...views.value.filter((view) => view.intent !== "precise_records"),
  ...views.value.filter((view) => view.intent === "precise_records"),
]);
const assumptions = computed(() => props.content.assumptions ?? []);

function layoutForView(view: ViewIntent): "full" | "half" {
  return resolveViewLayout(view, orderedViews.value);
}
</script>

<template>
  <div class="report-content">
    <AlertList :alerts="alerts" />
    <MetricGrid :metrics="metrics" />
    <InsightList :insights="insights" :heading-level="headingLevel" />
    <MarkdownBlock
      v-for="(section, index) in markdownSections"
      :key="`markdown-${index}`"
      :title="section.title"
      :content="section.content"
      :heading-level="headingLevel"
    />

    <div v-if="orderedViews.length" class="report-views">
      <ReportViewBlock
        v-for="(view, index) in orderedViews"
        :key="`${view.data}-${view.intent}-${index}`"
        :view="view"
        :dataset="datasets[view.data]"
        :datasets="datasets"
        :index="index"
        :layout="layoutForView(view)"
        :heading-level="headingLevel"
        :theme="theme"
        :advanced-chart-component="advancedChartComponent"
      />
    </div>

    <AssumptionList
      :assumptions="assumptions"
      :heading-level="headingLevel"
    />
  </div>
</template>
