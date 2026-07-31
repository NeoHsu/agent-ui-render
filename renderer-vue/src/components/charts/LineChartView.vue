<script setup lang="ts">
import type { LineChartModel } from "../../chart-model";
import CartesianChartFrame from "./CartesianChartFrame.vue";

defineProps<{
  model: LineChartModel;
  chartLabel: string;
}>();
</script>

<template>
  <div class="chart line-chart">
    <h3 v-if="model.title" class="chart-subtitle">{{ model.title }}</h3>
    <CartesianChartFrame
      :chart-label="chartLabel"
      :y-ticks="model.yTicks"
      :x-ticks="model.xTicks"
    >
      <g v-for="(item, index) in model.series" :key="item.key">
        <line
          :x1="72 + index * 170"
          y1="15"
          :x2="88 + index * 170"
          y2="15"
          :stroke="item.color"
          :stroke-dasharray="item.dashArray"
          stroke-width="4"
          stroke-linecap="round"
        />
        <text
          :x="94 + index * 170"
          y="19"
          :fill="item.color"
          class="svg-label"
        >
          {{ item.label }}
        </text>
        <polyline
          fill="none"
          :stroke="item.color"
          :stroke-dasharray="item.dashArray"
          stroke-width="3"
          stroke-linecap="round"
          stroke-linejoin="round"
          :points="item.points"
        />
        <g v-for="point in item.markers" :key="point.key">
          <circle
            :cx="point.cx"
            :cy="point.cy"
            r="4.5"
            :fill="item.color"
            stroke="var(--agent-surface)"
            stroke-width="2"
          >
            <title>{{ point.title }}</title>
          </circle>
          <text
            v-if="model.showPointLabels"
            :x="point.cx"
            :y="Number(point.cy) - 9"
            text-anchor="middle"
            class="chart-point-label"
          >
            {{ point.label }}
          </text>
        </g>
      </g>
    </CartesianChartFrame>
  </div>
</template>
