# Microsoft Teams: Adaptive Cards for an existing Bot

Use this adapter **inside a trusted Bot**. It does not authenticate activities,
post messages, host files or run a model. The Bot owns those decisions. The
local fixture does not require tenant access, credentials or a tunnel.

```bash
make teams-test
export AGENT_UI_RENDER_CLI="$PWD/target/debug/agent-ui-render"
"$AGENT_UI_RENDER_CLI" render teams examples/revenue-overview.input.json target/teams.json
```

Use the matching checkout binary. Adjust the absolute path for a custom Cargo
target directory or Windows `.exe`. The report CLI needs no JavaScript runtime.

## Reports: a usable attachment even without image hosting

`render teams -` reads a report on stdin and returns `{attachment, files}`.
Send `{type: "message", attachments: [envelope.attachment]}` as the activity,
**not** the envelope. The default Adaptive Card 1.5 uses non-Markdown text runs,
metrics, native tables and readable chart summaries. It contains no image URL,
inline binary or executable action. It shows up to five blocks in global then
panel order. Tables show at most ten rows and four columns, subject to a text
budget. Unsupported charts or missing fonts produce labeled source rows.
Filter data for the audience **before** rendering, including fallback columns.

Each optional `files[i]` has a `slot` matching an element ID, a `filename`,
`content_type` and PNG `base64`. The trusted Bot can replace individual
summaries with charts using `attachImages` from `./report.ts`:

```ts
// envelope comes from this checkout's CLI, never directly from the model.
// urls is a Map<slot, URL string> from the Bot's approved image service.
const attachment = attachImages(envelope, "https://images.example.com", urls);
const activity = { type: "message", attachments: [attachment] };
```

Only use this path if the audience permits external image retrieval. Teams
needs directly accessible HTTPS images (no redirects), not Discord's
`attachment://` references. Treat retrievable URLs as shareable, including in
proxies, caches and logs. Do not use this for private form answers. The helper
checks exact HTTPS origin, slot and size, rejects credentials and fragments,
and never fetches or uploads. It cannot check the server, redirects, retention
or authorization. The Bot must enforce these and verify the URL serves the
matching bytes. Omitted URLs keep summaries. On any error use the original
attachment if authorized, never an arbitrary replacement URL. PNGs are under
1 MB and at most 1024 × 1024; the adapter limits a card to 24 KiB of compact
JSON. Check the final activity size in the Bot too.

## Forms: manual, user-specific invokes only

```ts
import { createForm } from "./form.ts";

const session = await createForm(definition, { scope });
// Post only session.message. Keep one owner per card and route by verified context.
// actor, authorized and privateView come from the Bot's verified route, not the card.
const { response, confirmed } = session.handle(
  { scope, actor, authorized, privateView },
  { type: activity.type, name: activity.name, value: activity.value },
);
// HTTP 200 with response as the adaptiveCard/action invoke response body.
// Only confirmed, when present, may be forwarded to this actor's private AI chat.
// Call session.close() when retiring the card, not after each invoke.
```

1. Use the [shared definition](../mcp-apps/README.md#form-contract), not a
   custom card. The Bot supplies a unique opaque `scope` bound to tenant,
   conversation and card. Derive `actor` from the authenticated Teams event,
   recheck authorization on every call and deduplicate incoming activity IDs.
   Add `requesterOnly: originalActor` to the policy to limit access. Otherwise
   each authorized member has an independent draft. IDs and `nonce` are not
   authorization. Do not pass tokens or trust client-provided actor IDs.
2. The public message shows only the title, notice and open action. Set
   `privateView: true` only when a **user-specific invoke response** is
   supported. Missing private delivery is rejected. Never use a channel post
   or shared message update to display a response. In unsupported clients,
   continue privately in text; no legacy `Action.Submit` fallback is issued.
3. Forward `type: "invoke"`, `name: "adaptiveCard/action"`, and the actual
   `value` containing a manual `Action.Execute`. Do not manufacture a manual
   trigger. The refresh list is explicitly empty: no automatic refresh or
   roster is required. A manual refresh can restore the actor's current view;
   it never approves or calculates. Unsubmitted client edits may be lost.
4. Teams and the Bot receive edits on **Next** or **Review**, before approval.
   No LLM runs during editing or calculation. Four fields per page map to
   `Input.Text`, `Input.Number` (including sliders), `Input.Date` (two for a
   range), `Input.Toggle` and `Input.ChoiceSet`. Choice values are decimal
   indices, comma-separated for multiple choices. The Bot checks bounds,
   steps, date order and required values. Missing optional values never
   inherit defaults. A malformed page must be corrected before proceeding.
5. The user sees the complete `reviewMessage` as literal lines before
   **Confirm for AI**. A revision invalidates old controls. Oversized reviews
   (over 4088 UTF-16 units), invisible format controls or template delimiters
   cannot be confirmed. Only a current confirmation yields `confirmed` once,
   separately from the response. Never forward drafts, the card, raw event or
   whole result to a model. This is approval, not a delivery guarantee.
6. A card expires after 15 minutes and holds at most 100 pending or consumed
   slots. Cancel clears a pending slot. Restart loses state. Keep one live
   owner per card and provide any required durable idempotency outside this
   adapter. Do not retry uncertain delivery or send a public AI response.

For other Bot languages, start `bun integrations/teams/stdio.ts` as one private
child process per card with `AGENT_UI_RENDER_CLI` set. Use the same bounded
[JSON Lines framing](../discord/README.md#other-bot-languages-local-json-lines)
(`open` and `interaction`, one request at a time, 96 KiB per line, EOF closes).
Use **Teams** `context.privateView` and the invoke shape above, not Discord
`ephemeral` or modal data. `{error}` and EOF are never consent. See
[`tests/transport.test.ts`](tests/transport.test.ts) for a full pipe exchange.

## Evidence and limits

`make teams-test` tests synthetic Bot events, the real Rust renderer and a
local subprocess. `make teams-smoke` also loads the pinned Microsoft Adaptive
Cards SDK in Chromium, exercises the native controls and intercepts all image
requests locally. Set `CHROME_BIN` to a Chromium executable if needed. Both
packages are test-only. This does not verify Teams desktop/mobile behavior,
tenant policy, image delivery or visibility to other members. Verify those
separately before enabling private views or hosting any image.

References: [Teams universal actions](https://learn.microsoft.com/en-us/microsoftteams/platform/task-modules-and-cards/cards/universal-actions-for-adaptive-cards/work-with-universal-actions-for-adaptive-cards),
[invoke response format](https://learn.microsoft.com/en-us/adaptive-cards/authoring-cards/universal-action-model),
[card images](https://learn.microsoft.com/en-us/microsoftteams/platform/task-modules-and-cards/cards/cards-reference#inline-card-images),
[Adaptive Cards schema](https://adaptivecards.io/schemas/adaptive-card.json).
