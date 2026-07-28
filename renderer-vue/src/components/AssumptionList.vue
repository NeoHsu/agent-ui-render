<script setup lang="ts">
withDefaults(
  defineProps<{
    assumptions: string[];
    title?: string;
    headingLevel?: 2 | 3;
  }>(),
  {
    title: "Assumptions and limitations",
    headingLevel: 2,
  },
);
</script>

<template>
  <section v-if="assumptions.length" class="card muted">
    <component :is="`h${headingLevel}`">{{ title }}</component>
    <ul>
      <li
        v-for="(assumption, index) in assumptions"
        :key="`assumption-${index}`"
      >
        {{ assumption }}
      </li>
    </ul>
  </section>
</template>
