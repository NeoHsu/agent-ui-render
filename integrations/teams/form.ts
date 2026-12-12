import { randomUUID } from "node:crypto";
import { botForm, type Member, type Policy } from "../shared/bot.ts";
import { type Answer, initialAnswers, isChinese, reviewMessage } from "../shared/form.ts";
import { calculate, growthIssue } from "../shared/preview.ts";
import { controls, pageSize, submitted } from "./inputs.ts";

export type { Policy };
export type Context = Member & { privateView: boolean };
export type Interaction = {
  type: string;
  name: string;
  value: { trigger: string; action: { type: string; verb: string; data: Record<string, unknown> } };
};
const mime = "application/vnd.microsoft.card.adaptive";
type Verb = "open" | "refresh" | "next" | "review" | "edit" | "confirm" | "cancel";
function action(verb: Verb, title: string) {
  return {
    type: "Action.Execute", verb, title, data: { nonce: randomUUID() },
    associatedInputs: verb === "next" || verb === "review" ? "auto" : "none",
  };
}

// TextRun does not interpret Markdown. Use one element per review line so
// collapsing whitespace between inlines cannot hide the field boundaries.
function text(value: string, bold = false) {
  return {
    type: "RichTextBlock",
    inlines: [{ type: "TextRun", text: value, weight: bold ? "bolder" : "default" }],
  };
}

type Button = ReturnType<typeof action>;
type Card = { type: string; version: string; body: object[]; actions: Button[]; fallbackText: string };
type Draft = { answers: Answer[]; page: number; current?: Card; review?: string };
type Result = { response: { statusCode: number; type: string; value: Card | string }; confirmed?: string };

function reply(card: Card): Result {
  return { response: { statusCode: 200, type: mime, value: structuredClone(card) } };
}

export async function createForm(definition: unknown, policy: Policy) {
  const { form, draftFor, cancel, consume, close } = await botForm<Draft>(definition, policy);
  const zh = isChinese(form);
  const t = (cn: string, en: string) => (zh ? cn : en);
  const pages = Math.ceil(form.fields.length / pageSize);
  const open = action("open", t("填寫表單", "Open form"));
  const refresh = action("refresh", t("重新整理", "Refresh"));
  const fallbackText = t("請使用支援私人表單的 Teams 用戶端。", "Use a Teams client that supports private forms.");
  function card(body: object[], actions: Button[]): Card {
    const value = {
      type: "AdaptiveCard", version: "1.5", body, actions, fallbackText,
      refresh: { action: refresh, userIds: [] },
    };
    if (Buffer.byteLength(JSON.stringify(value)) > 24 * 1024) throw new Error("Card too large");
    return value;
  }
  const start = card([
    text(form.title, true),
    text(t("Teams 和 Bot 會收到填答。私人試算後，只有你確認的內容會交給 AI。",
      "Teams and the Bot receive your entries. Only your confirmed review goes to AI.")),
  ], [open]);
  const message = { type: "message", attachments: [{ contentType: mime, content: structuredClone(start) }] };
  const notice = (value: string): Result => ({
    response: { statusCode: 200, type: "application/vnd.microsoft.activity.message", value },
  });
  const stale = () => notice(t("操作無效或已過期。", "Unavailable or expired interaction."));
  const discard = () => action("cancel", t("取消", "Cancel"));

  function edit(draft: Draft, page: number, issue?: string): Result {
    draft.review = undefined;
    draft.page = page;
    const last = page + 1 === pages;
    const label = form.preview ? t("試算並預覽", "Calculate & review") : t("預覽", "Review");
    const title = pages === 1 ? form.title : `${form.title} · ${page + 1}/${pages}`;
    draft.current = card([
      text(title, true), ...(issue ? [text(issue, true)] : []),
      ...controls(form, page, draft.answers, zh),
    ], [last ? action("review", label) : action("next", t("下一頁", "Next")), discard()]);
    return reply(draft.current);
  }

  function preview(draft: Draft): Result {
    const result = form.preview && calculate(form.preview, draft.answers, zh);
    if (form.preview && !result) return edit(draft, 0, growthIssue(zh));
    const review = reviewMessage(form, draft.answers, result?.summary, zh);
    // Teams can localize DATE/TIME macros. Never accept an incomplete or
    // transformed review, and never take confirmation text from the client.
    if (review.length > 4088 || /\{\{|[\p{Cf}\u2028\u2029]/u.test(review)) {
      return edit(draft, 0, t("無法完整預覽，請縮短內容並移除隱形字元或範本。",
        "Cannot show the full review. Shorten it and remove invisible controls or templates."));
    }
    draft.current = card(review.split("\n").map((line) => text(line)), [
      action("confirm", t("確認交給 AI", "Confirm for AI")), action("edit", t("修改", "Edit")), discard(),
    ]);
    draft.review = review;
    return reply(draft.current);
  }

  function handle(context: Context, event: Interaction): Result {
    if (context.privateView !== true) throw new Error("Private Teams response required");
    const a = event?.value?.action;
    if (event?.type !== "invoke" || event.name !== "adaptiveCard/action" || event.value?.trigger !== "manual" ||
        a?.type !== "Action.Execute" || !a.data || typeof a.data !== "object" || Array.isArray(a.data)) return stale();
    const { nonce, ...inputs } = a.data;
    if (typeof nonce !== "string") return stale();
    if (a.verb !== "review" && a.verb !== "next" && Object.keys(inputs).length) return stale();
    const opening = a.verb === "open" && nonce === open.data.nonce;
    const draft = draftFor(context, opening ? () => ({ answers: initialAnswers(form), page: 0 }) : undefined);
    if (!draft) return stale();
    if (opening) return edit(draft, 0);
    if (a.verb === "refresh" && nonce === refresh.data.nonce && draft.current) return reply(draft.current);
    const button = draft.current?.actions.find((b) => b.verb === a.verb && b.data.nonce === nonce);
    switch (button?.verb) {
      case "next":
      case "review": {
        const values = submitted(form, draft.page, inputs, zh);
        if (typeof values === "string") return edit(draft, draft.page, values);
        draft.answers.splice(draft.page * pageSize, values.length, ...values);
        return button.verb === "next" ? edit(draft, draft.page + 1) : preview(draft);
      }
      case "edit": return edit(draft, 0);
      case "confirm": {
        if (!draft.review) return stale();
        consume(context.actor);
        return { ...reply(card([text(t("已確認，等待 Bot 處理。", "Confirmed. Awaiting Bot delivery."))], [])),
          confirmed: draft.review };
      }
      case "cancel":
        cancel(context.actor);
        return reply(card([text(t("已取消，沒有送出。", "Cancelled. Nothing sent."))], []));
      default: return stale();
    }
  }
  return { message, handle, close };
}
