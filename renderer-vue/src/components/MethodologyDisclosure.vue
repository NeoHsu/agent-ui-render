<script setup lang="ts">
import { computed, nextTick, shallowRef, useId, useTemplateRef } from "vue";
import SafeMarkdownContent from "./SafeMarkdownContent.vue";

const props = withDefaults(
  defineProps<{
    content: string;
    label: string;
    headingOffset?: 2 | 3;
  }>(),
  {
    headingOffset: 2,
  },
);

const trigger = useTemplateRef<HTMLButtonElement>("trigger");
const expanded = shallowRef(false);
const contentId = `agent-methodology-${useId().replace(/[^a-z0-9-]/gi, "")}`;
const actionLabel = computed(
  () => `${expanded.value ? "Hide" : "Show"} methodology for ${props.label}`,
);

function toggle(): void {
  expanded.value = !expanded.value;
}

async function closeAndRestoreFocus(): Promise<void> {
  if (!expanded.value) return;
  expanded.value = false;
  await nextTick();
  trigger.value?.focus();
}
</script>

<template>
  <div class="methodology-disclosure" @keydown.esc="closeAndRestoreFocus">
    <button
      ref="trigger"
      type="button"
      class="methodology-trigger"
      :aria-label="actionLabel"
      :aria-expanded="expanded"
      :aria-controls="contentId"
      @click="toggle"
    >
      <svg
        viewBox="0 0 24 24"
        width="20"
        height="20"
        aria-hidden="true"
        focusable="false"
      >
        <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2" />
        <path d="M12 10v7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
        <circle cx="12" cy="7" r="1.2" fill="currentColor" />
      </svg>
    </button>
    <div
      v-show="expanded"
      :id="contentId"
      class="methodology-content"
      role="region"
      :aria-label="`Methodology for ${label}`"
    >
      <SafeMarkdownContent
        :content="content"
        :heading-offset="headingOffset"
      />
    </div>
  </div>
</template>
