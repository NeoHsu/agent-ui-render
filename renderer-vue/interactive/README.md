# Embedding a chat form in Vue

`AgentForm.vue` is an optional **client-side** Vue 3.5 / Vite adapter. It uses
exactly the controls, local calculations and review text of the MCP Apps widget.
It is not part of `render vue`, the standalone HTML files or the Rust bundle.
Keep `integrations/web` and `integrations/shared` available to the bundler.

1. On the **trusted server**, use the matching CLI (`cargo build --locked -p
   agent-ui-render`, with `target/debug` first on `PATH`). Call `await
   planForm(definition)` from `integrations/shared/planner.ts` and return only
   the validated result through your own trusted application boundary. See the
   [definition example](../../integrations/mcp-apps/README.md#form-contract).
   Do not bundle the planner in the browser or cast arbitrary JSON to pass the
   type check.
2. Pass the validated definition as immutable data. Bind a stable, optional
   chat callback written by the host application. Never accept a URL, action
   or callback from the model. For example, from a sibling SFC:

```vue
<script setup lang="ts">
import type { ValidatedForm } from "../../integrations/shared/form.ts";
import AgentForm from "./AgentForm.vue";

defineProps<{
  form: ValidatedForm;
  send?: (reviewedText: string) => Promise<boolean>;
}>();
</script>

<template>
  <AgentForm :form="form" :send="send" />
</template>
```

`send` runs only after review and an explicit click. Resolve `true` for host
acceptance, `false` for a rejection, or throw if delivery is uncertain. Without
a callback the user can select the text and paste it manually. Replacing the
form object or callback discards the previous draft; use a new component key
when switching chats. This does not retract a request already sent.

Shadow DOM scopes the bundled stylesheet; it is not a security sandbox. Run
only in a trusted page. Do not collect secrets. Test with `make test` or, in
`renderer-vue`, `bun run test tests/AgentForm.test.ts`.
