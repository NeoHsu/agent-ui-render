<script setup lang="ts">
import type { AxisTick } from "../../chart-model";

withDefaults(
  defineProps<{
    chartLabel: string;
    yTicks: AxisTick[];
    xTicks?: AxisTick[];
    viewBox?: string;
    showPlotBackground?: boolean;
  }>(),
  {
    xTicks: () => [],
    viewBox: "0 0 760 270",
    showPlotBackground: true,
  },
);
</script>

<template>
  <svg :viewBox="viewBox" role="img" :aria-label="chartLabel">
    <rect
      v-if="showPlotBackground"
      x="72"
      y="32"
      width="644"
      height="190"
      rx="12"
      fill="var(--agent-chart-bg)"
      stroke="var(--agent-chart-border)"
    />

    <g v-for="tick in yTicks" :key="tick.key">
      <line
        x1="72"
        :y1="tick.position"
        x2="716"
        :y2="tick.position"
        class="chart-grid-line"
      />
      <text
        x="62"
        :y="Number(tick.position) + 4"
        text-anchor="end"
        class="chart-axis-label"
      >
        {{ tick.label }}
      </text>
    </g>

    <g v-for="tick in xTicks" :key="tick.key">
      <line
        :x1="tick.position"
        y1="32"
        :x2="tick.position"
        y2="222"
        class="chart-grid-line chart-grid-line-vertical"
      />
      <text
        :x="tick.position"
        y="246"
        text-anchor="middle"
        class="chart-axis-label"
      >
        {{ tick.label }}
      </text>
    </g>

    <slot />
  </svg>
</template>
