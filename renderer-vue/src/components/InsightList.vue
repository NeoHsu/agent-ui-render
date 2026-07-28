<script setup lang="ts">
withDefaults(
  defineProps<{
    insights: string[];
    title?: string;
    headingLevel?: 2 | 3;
  }>(),
  {
    title: "Key insights",
    headingLevel: 2,
  },
);
</script>

<template>
  <section v-if="insights.length" class="card">
    <component :is="`h${headingLevel}`">{{ title }}</component>
    <ul class="insights">
      <li v-for="(insight, index) in insights" :key="`insight-${index}`">
        {{ insight }}
      </li>
    </ul>
  </section>
</template>
