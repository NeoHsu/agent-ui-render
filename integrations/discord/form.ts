import { randomUUID } from "node:crypto";
import { type Answer, initialAnswers, isChinese, reviewMessage } from "../shared/form.ts";
import { botForm, type Member, type Policy } from "../shared/bot.ts";
import { calculate } from "../shared/preview.ts";
import { modal, pageSize, submitted } from "./modal.ts";

// Trusted Bot inputs, never part of the agent's form. The Bot authenticates
// each event and binds the original card and its replies to the same scope.
export type { Policy };
export type Context = Member & { ephemeral: boolean };
export type Interaction = {
  type: number;
  data: { custom_id: string; component_type?: number; components?: unknown };
};
type Action = "edit" | "next" | "preview" | "confirm" | "cancel";
type Draft = {
  answers: Answer[];
  page: number;
  modal?: string;
  buttons: Map<string, Action>;
  review?: string;
};
type Result = { response: { type: number; data: object }; confirmed?: string };

const id = () => `auir:${randomUUID()}`;
const noMentions = { parse: [] };

function privateReply(content: string, buttons: object[] = [], review?: string): Result {
  return {
    response: {
      type: 4,
      data: {
        flags: 64,
        allowed_mentions: noMentions,
        content,
        ...(buttons.length && { components: [{ type: 1, components: buttons }] }),
        ...(review && { embeds: [{ description: `\`\`\`\n${review}\n\`\`\`` }] }),
      },
    },
  };
}

export async function createForm(definition: unknown, policy: Policy) {
  const { form, draftFor, cancel, consume, close } = await botForm<Draft>(definition, policy);
  const zh = isChinese(form);
  const t = (cn: string, en: string) => (zh ? cn : en);
  const labels = {
    edit: t("修改", "Edit"),
    next: t("繼續填寫", "Continue"),
    preview: form.preview ? t("試算並預覽", "Calculate & review") : t("預覽", "Review"),
    confirm: t("確認交給 AI", "Confirm for AI"),
    cancel: t("取消", "Cancel"),
  };
  const open = id();
  const message = {
    allowed_mentions: noMentions,
    content: `\`${form.title.replaceAll("`", "ˋ")}\`\n${t("填寫資料會交給 Bot 私下試算，確認後才交給 AI。", "The Bot processes entries privately. Only confirmed answers go to AI.")}`,
    components: [
      { type: 1, components: [{ type: 2, style: 1, label: t("填寫表單", "Open form"), custom_id: open }] },
    ],
  };

  function prompt(draft: Draft, text: string, actions: Action[], review?: string) {
    draft.modal = undefined;
    draft.review = review;
    draft.buttons.clear();
    const buttons = actions.map((action, index) => {
      const custom_id = id();
      draft.buttons.set(custom_id, action);
      const style = index === 0 ? 1 : 2;
      return { type: 2, custom_id, label: labels[action], style: action === "confirm" ? 3 : style };
    });
    return privateReply(text, buttons, review);
  }

  function edit(draft: Draft, page: number): Result {
    draft.buttons.clear();
    draft.review = undefined;
    draft.page = page;
    draft.modal = id();
    return { response: modal(form, page, draft.answers, draft.modal) };
  }

  function preview(draft: Draft) {
    const result = form.preview && calculate(form.preview, draft.answers, zh);
    if (form.preview && !result) {
      draft.page = 0;
      return prompt(draft, t("請檢查試算金額、成長率與月數。", "Check the base, rate and months."), [
        "edit",
        "cancel",
      ]);
    }
    const review = reviewMessage(form, draft.answers, result?.summary, zh);
    // Never truncate a review, let a fence escape, or send invisible text.
    if (review.length > 4088 || /```|[\p{Cf}\u2028\u2029]/u.test(review)) {
      draft.page = 0;
      return prompt(
        draft,
        t(
          "無法完整預覽。請縮短內容並移除程式碼圍欄或隱形字元。",
          "Cannot show a complete review. Shorten it and remove code fences or invisible controls.",
        ),
        ["edit", "cancel"],
      );
    }
    return prompt(
      draft,
      t("請核對以下完整內容。", "Check the complete message below."),
      ["confirm", "edit", "cancel"],
      review,
    );
  }

  const stale = () => privateReply(t("操作無效或已過期。", "Unavailable or expired interaction."));

  function submitPage(draft: Draft, components: unknown) {
    try {
      const page = submitted(form, draft.page, components);
      draft.answers.splice(draft.page * pageSize, page.length, ...page);
    } catch {
      return prompt(draft, t("格式或選項有誤，請重新填寫本頁。", "Check the fields and retry this page."), [
        "edit",
        "cancel",
      ]);
    }
    // Discord cannot open another modal in response to MODAL_SUBMIT.
    if ((draft.page + 1) * pageSize < form.fields.length) {
      return prompt(draft, t("本頁已填寫，請繼續。", "Page complete. Continue to the next page."), [
        "next",
        "cancel",
      ]);
    }
    draft.page = 0;
    return prompt(draft, t("尚未交給 AI，請先預覽。", "Review before sharing with AI."), [
      "preview",
      "edit",
      "cancel",
    ]);
  }

  function press(actor: string, draft: Draft, custom: string): Result {
    switch (draft.buttons.get(custom)) {
      case "next":
        return edit(draft, draft.page + 1);
      case "edit":
        return edit(draft, draft.page);
      case "cancel":
        cancel(actor);
        return privateReply(t("已取消，沒有送出。", "Cancelled. Nothing sent."));
      case "preview":
        return preview(draft);
      case "confirm": {
        if (!draft.review) return stale();
        consume(actor);
        const receipt = privateReply(t("已確認，等待 Bot 處理。", "Confirmed. Awaiting Bot delivery."));
        return { ...receipt, confirmed: draft.review };
      }
      default:
        return stale();
    }
  }
  // Synchronous, consume-before-return transitions. No network, model call,
  // delivery acknowledgement or retry happens in the renderer.
  function handle(context: Context, event: Interaction): Result {
    if (context.ephemeral !== true) throw new Error("Private interaction response required");
    const custom = event?.data?.custom_id;
    if (typeof custom !== "string") return stale();
    if (event.type === 5) {
      const draft = draftFor(context);
      return draft?.modal === custom ? submitPage(draft, event.data.components) : stale();
    }
    if (event.type !== 3 || event.data.component_type !== 2) return stale();
    const start = (): Draft => ({ answers: initialAnswers(form), page: 0, buttons: new Map() });
    const draft = draftFor(context, custom === open ? start : undefined);
    if (!draft) return stale();
    return custom === open ? edit(draft, 0) : press(context.actor, draft, custom);
  }
  return { message, handle, close };
}
