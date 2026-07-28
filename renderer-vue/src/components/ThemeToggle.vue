<script setup lang="ts">
import { computed } from "vue";
import type { UITheme } from "../types.js";

const props = defineProps<{
  theme: UITheme;
}>();

const emit = defineEmits<{
  toggle: [];
}>();

const isDark = computed(() => props.theme === "technical-dark");
const actionLabel = computed(() =>
  isDark.value ? "Use light theme" : "Use dark theme",
);
</script>

<template>
  <button
    type="button"
    class="theme-toggle"
    :aria-label="actionLabel"
    :aria-pressed="isDark"
    @click="emit('toggle')"
  >
    <svg
      v-if="isDark"
      viewBox="0 0 24 24"
      width="20"
      height="20"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
    </svg>
    <svg
      v-else
      viewBox="0 0 24 24"
      width="20"
      height="20"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M20 15.2A8.3 8.3 0 0 1 8.8 4a8.3 8.3 0 1 0 11.2 11.2Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" />
    </svg>
    <span>{{ actionLabel }}</span>
  </button>
</template>
