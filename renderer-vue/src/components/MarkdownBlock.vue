<script setup lang="ts">
import SafeMarkdownContent from "./SafeMarkdownContent.vue";

withDefaults(
  defineProps<{
    title?: string;
    content: string;
    headingLevel?: 2 | 3;
  }>(),
  {
    headingLevel: 2,
  },
);
</script>

<template>
  <section class="card markdown-card">
    <component :is="`h${headingLevel}`" v-if="title">
      {{ title }}
    </component>
    <SafeMarkdownContent
      :content="content"
      :heading-offset="headingLevel"
    />
  </section>
</template>
