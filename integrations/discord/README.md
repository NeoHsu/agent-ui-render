# Discord: native messages and private forms

This is a renderer for an **existing trusted Bot**, not a Discord client, HTTP
server, webhook verifier or model service. No token is needed here. The Bot
owns event authentication, authorization, audience, delivery and retention.
Local tests use synthetic interactions, not a signed-in Discord client.

## Run without an account

From the repository root (Rust and Bun):

```bash
make discord-test
export AGENT_UI_RENDER_CLI="$PWD/target/debug/agent-ui-render"
"$AGENT_UI_RENDER_CLI" render discord examples/revenue-overview.input.json --theme dark > target/message.json
```

Adjust the absolute path for a custom Cargo target directory or Windows
`.exe`. Use this checkout's CLI, not an older global release. The native
report commands need no Bun or Node at runtime. Install a supported local
outline font, e.g. DejaVu Sans or Noto Sans CJK TC for Chinese charts.

## Reports: one compact report in, one envelope out

Pass compact v1–v3 to `render discord -` on stdin. `payload_json` is a normal
Discord message (standard embeds, no Components V2 flag). `files` contains
base64-encoded PNGs; **do not send the envelope itself**. The following builds
an outgoing body without sending it:

```ts
const envelope = JSON.parse(stdout);
const body = new FormData();
body.set("payload_json", JSON.stringify(envelope.payload_json));
for (const file of envelope.files) {
  const image = new Blob([Buffer.from(file.base64, "base64")], { type: file.content_type });
  body.set(`files[${file.id}]`, image, file.filename);
}
```

If `files` is empty, send just the message as JSON. The Bot must enforce
upload limits and choose a permitted channel. Match each `files[i]` with
`attachments[i].id`, filename and `attachment://chart-i.png` in the embed.
Do not expose this report or the underlying data outside its allowed audience.

- The renderer includes a header and up to five blocks in global then panel
  order. The footer notes further blocks. This is not a full document export.
- Metrics are native fields, records are text (up to ten rows and four columns,
  further bounded by the embed budget). Values are not aggregated by the Bot.
- One-measure semantic trends and comparisons use [the PNG renderer](../../docs/cli-reference.md#render-png).
  A missing font, unsupported view, duplicate ranking label or missing value
  produces a labeled source-row fallback, not a fabricated image. For an
  advanced view this may show original columns; pass only permitted data.

## Forms: one session per card

TypeScript Bots can import `createForm` from `./form.ts`. Before posting the
public button, call `await createForm(form, { scope })`. `form` is the shared
[form definition](../mcp-apps/README.md#form-contract), not `{ form }`, and
is checked by Rust. Use a unique opaque card key bound to the conversation
as `scope`. Post `session.message` only; keep `session` on the Bot. Supply
`{ scope, requesterOnly: originalActor }` to restrict the card to its requester.
By default each authorized member gets an independent draft.

For each authenticated interaction, find the session the Bot associated with
that card or its private replies. Never derive authority from `custom_id`.
Use the actual actor from the verified event, check access again, and provide
`ephemeral: true` only when the Bot can respond privately. Pass only the
Discord event's `type` and `data`, **not** its interaction token.

```ts
const result = session.handle({ scope, actor, authorized, ephemeral }, { type, data });
// Return only result.response as the Discord interaction callback.
// Only result.confirmed, when present, is input for the private AI conversation.
```

`response` is a modal (type 9) or ephemeral message (type 4, flags 64).
Refuse delivery if privacy is not available. Never repost a failed private
response to the channel. Pre-create the card/session; Discord expects an
initial interaction response within three seconds. A modal must be opened as
the direct response to the button, not after deferring it.

1. The public button opens a private modal. The Bot receives submitted edits,
   not keystrokes. Discord and the Bot can see those values **before** review.
   Do not collect secrets, identifiers or sensitive data.
2. Up to five controls fit per modal. A private Continue button opens the
   next page. Choices use String Select with indexed values, toggles use
   Checkbox, and text, numbers, sliders and dates use Text Input. Enter ranges
   as `YYYY-MM-DD / YYYY-MM-DD`. No action or formula comes from the model.
3. **Calculate & review** runs shared growth or filter logic without an LLM.
   The preview is the exact message in a code block. Oversized messages
   (over 4088 UTF-16 units), code fences and invisible format controls cannot
   be confirmed. Edit invalidates the old review immediately.
4. **Confirm for AI** consumes that actor's slot before returning `confirmed`.
   Do not pass any other part of the result to the model. Receipt means user
   approval, **not** successful downstream delivery. A repeated or stale
   interaction does not produce another `confirmed` string. Do not retry an
   uncertain delivery automatically. Cancel clears the actor's pending draft;
   dismissing a modal may send no event.

The session holds up to 100 pending or consumed slots for 15 minutes from
creation. Call `session.close()` to clear it earlier. Use one live owner per
card; process loss discards drafts. The Bot must deduplicate inbound event IDs,
route all events consistently, keep logs private, and provide any durable
idempotency needed across workers. No shared editing or public AI reply is implied.

### Other Bot languages: local JSON Lines

Run `bun integrations/discord/stdio.ts` as a private child process per card
with `AGENT_UI_RENDER_CLI` pinned as above. Send one UTF-8 JSON object per line
(maximum 96 KiB including the request envelope), read one response before
sending the next, and close stdin when retiring the session. No HTTP or SDK
is involved. For example, these are **Bot protocol frames**, not compact reports:

```text
{"op":"open","policy":{"scope":"card-1"},"form":{"title":"Trip","fields":[{"type":"text","label":"City","required":true}]}}
{"op":"interaction","context":{"scope":"card-1","actor":"member-1","authorized":true,"ephemeral":true},"event":{"type":3,"data":{"component_type":2,"custom_id":"REPLACE_WITH_OPEN_BUTTON_ID"}}}
```

The first response is `{message}`. Use the actual generated button ID from
`message.components[0].components[0].custom_id`. Subsequent requests carry
`MESSAGE_COMPONENT` (3) or `MODAL_SUBMIT` (5) event data; replies are
`{response, confirmed?}`. Treat `{error}` or EOF as failure, never consent.
`tests/transport.test.ts` exercises the whole pipe, including duplicate delivery.

References: [interaction callbacks](https://docs.discord.com/developers/interactions/receiving-and-responding),
[components](https://docs.discord.com/developers/components/reference),
[uploading files](https://docs.discord.com/developers/reference#uploading-files).
