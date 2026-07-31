<script setup lang="ts">
import type { ScatterChartModel } from "../../chart-model";
import CartesianChartFrame from "./CartesianChartFrame.vue";

defineProps<{
  model: ScatterChartModel;
  color: string;
  chartLabel: string;
}>();
</script>

<template>
  <div class="chart scatter-chart">
    <CartesianChartFrame
      :chart-label="chartLabel"
      :y-ticks="model.yTicks"
      :x-ticks="model.xTicks"
      view-box="0 0 760 300"
    >
      <text x="394" y="282" text-anchor="middle" class="chart-axis-title">
        {{ model.xLabel }}
      </text>
      <text
        x="18"
        y="127"
        text-anchor="middle"
        class="chart-axis-title"
        transform="rotate(-90 18 127)"
      >
        {{ model.yLabel }}
      </text>
      <text x="72" y="19" :fill="color" class="svg-label">
        {{ model.label }}
      </text>

      <g v-for="item in model.points" :key="item.key">
        <circle
          class="scatter-point"
          :cx="item.cx"
          :cy="item.cy"
          r="6"
          :fill="color"
          stroke="var(--agent-surface)"
          stroke-width="2"
        >
          <title>{{ item.title }}</title>
        </circle>
        <text
          v-if="item.label"
          :x="Number(item.cx) + 9"
          :y="Number(item.cy) - 9"
          class="scatter-label"
        >
          {{ item.label }}
        </text>
      </g>
    </CartesianChartFrame>
  </div>
</template>
