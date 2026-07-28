<script setup lang="ts">
import {
  computed,
  defineComponent,
  h,
  type PropType,
  type VNodeChild,
} from "vue";
import {
  parseSafeMarkdown,
  type MarkdownBlockNode,
  type MarkdownInlineNode,
} from "../markdown.js";

const props = withDefaults(
  defineProps<{
    content: string;
    headingOffset?: 2 | 3;
  }>(),
  {
    headingOffset: 2,
  },
);

const blocks = computed(() => parseSafeMarkdown(props.content));

const SafeMarkdownNode = defineComponent({
  name: "SafeMarkdownNode",
  props: {
    block: {
      type: Object as PropType<MarkdownBlockNode>,
      required: true,
    },
    index: {
      type: Number,
      required: true,
    },
    headingOffset: {
      type: Number as PropType<2 | 3>,
      required: true,
    },
  },
  setup(nodeProps) {
    return () =>
      renderBlock(
        nodeProps.block,
        nodeProps.index,
        nodeProps.headingOffset,
      );
  },
});

function renderBlock(
  block: MarkdownBlockNode,
  index: number,
  headingOffset: 2 | 3,
): VNodeChild {
  switch (block.type) {
    case "heading": {
      const level = Math.min(6, block.level + headingOffset);
      return h(`h${level}`, { key: index }, renderInline(block.children));
    }
    case "paragraph":
      return h("p", { key: index }, renderInline(block.children));
    case "list":
      return h(
        block.ordered ? "ol" : "ul",
        { key: index },
        block.items.map((item, itemIndex) =>
          h("li", { key: itemIndex }, renderInline(item)),
        ),
      );
    case "blockquote":
      return h("blockquote", { key: index }, [
        h("p", renderInline(block.children)),
      ]);
    case "code":
      return h("pre", { key: index, "data-language": block.language }, [
        h("code", block.text),
      ]);
    case "hr":
      return h("hr", { key: index });
    default:
      return null;
  }
}

function renderInline(nodes: MarkdownInlineNode[]): VNodeChild[] {
  return nodes.map((node, index) => {
    switch (node.type) {
      case "text":
        return node.text;
      case "strong":
        return h("strong", { key: index }, renderInline(node.children));
      case "em":
        return h("em", { key: index }, renderInline(node.children));
      case "code":
        return h("code", { key: index }, node.text);
      case "semantic":
        return h(
          "span",
          { key: index, class: ["semantic", `semantic-${node.tone}`] },
          renderInline(node.children),
        );
      case "link": {
        const external = /^https?:\/\//i.test(node.href);
        return h(
          "a",
          {
            key: index,
            href: node.href,
            target: external ? "_blank" : undefined,
            rel: external ? "noopener noreferrer" : undefined,
          },
          renderInline(node.children),
        );
      }
      default:
        return "";
    }
  });
}
</script>

<template>
  <div class="report-prose">
    <SafeMarkdownNode
      v-for="(block, index) in blocks"
      :key="index"
      :block="block"
      :index="index"
      :heading-offset="headingOffset"
    />
  </div>
</template>
