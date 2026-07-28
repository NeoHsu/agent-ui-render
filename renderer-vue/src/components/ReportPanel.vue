<script setup lang="ts">
import { computed, type Component } from "vue";
import type { Dataset, ReportPanel, UITheme } from "../types.js";
import MethodologyDisclosure from "./MethodologyDisclosure.vue";
import ReportContent from "./ReportContent.vue";

const props = defineProps<{
  panel: ReportPanel;
  active: boolean;
  datasets: Record<string, Dataset>;
  idPrefix: string;
  theme: UITheme;
  advancedChartComponent?: Component;
}>();

const title = computed(() => props.panel.title || props.panel.label);
const panelId = computed(() => `${props.idPrefix}-panel-${props.panel.id}`);
const tabId = computed(() => `${props.idPrefix}-tab-${props.panel.id}`);
</script>

<template>
  <section
    :id="panelId"
    class="report-panel"
    role="tabpanel"
    :aria-labelledby="tabId"
    :hidden="!active"
  >
    <template v-if="active">
      <div class="panel-heading">
        <div class="card-title-row">
          <h2>{{ title }}</h2>
          <MethodologyDisclosure
            v-if="panel.methodology"
            :content="panel.methodology"
            :label="title"
            :heading-offset="2"
          />
        </div>
        <p v-if="panel.summary" class="panel-summary">
          {{ panel.summary }}
        </p>
      </div>
      <ReportContent
        :content="panel"
        :datasets="datasets"
        :heading-level="3"
        :theme="theme"
        :advanced-chart-component="advancedChartComponent"
      />
    </template>
  </section>
</template>
