import { expect, spyOn, test } from "bun:test";
import { filters, forecast, trip } from "../../shared/fixtures.ts";
import { createForm, type Context, type Interaction } from "../form.ts";

const scope = "tenant:thread:card";
const member = (actor: string): Context => ({ scope, actor, authorized: true, privateView: true });
const neo = member("Neo");
type Session = Awaited<ReturnType<typeof createForm>>;
type Result = ReturnType<Session["handle"]>;
type Button = Interaction["value"]["action"];
type View = {
  body: { id?: string; type: string; value?: unknown; inlines?: { text: string }[] }[];
  actions: Button[];
  refresh: { action: Button; userIds: string[] };
};
function invoke(action: Button, inputs: Record<string, unknown> = {}, trigger = "manual"): Interaction {
  return { type: "invoke", name: "adaptiveCard/action", value: { trigger,
    action: { ...action, data: { ...action.data, ...inputs } } } };
}
function start(session: Session, actor = neo) {
  return session.handle(actor, invoke(session.message.attachments[0].content.actions[0]));
}
function view(result: Result): View {
  expect(result.response.statusCode).toBe(200);
  expect(result.response.type).toBe("application/vnd.microsoft.card.adaptive");
  expect(result.confirmed).toBeUndefined();
  const card = result.response.value as unknown as View;
  expect(Buffer.byteLength(JSON.stringify(card))).toBeLessThanOrEqual(24 * 1024);
  expect(card.refresh.userIds).toEqual([]);
  return card;
}
function action(card: View, verb: string) {
  const action = card.actions.find((a) => a.verb === verb);
  if (!action) throw new Error(`Missing ${verb}`);
  expect(action.type).toBe("Action.Execute");
  return action;
}
function review(s: Session, actor: Context, edit: View, rate: number) {
  return view(s.handle(actor, invoke(action(edit, "review"), { f0: "140000", f1: rate, f2: "1" })));
}
function text(card: View) {
  return card.body.map((b) => b.inlines?.[0].text).join("\n");
}
function denied(reply: Result) {
  expect(reply.confirmed).toBeUndefined();
  expect(reply.response.type).toBe("application/vnd.microsoft.activity.message");
}

test("one public card, isolated private views, exact review once, no automatic approval", async () => {
  const s = await createForm(forecast, { scope });
  const original = JSON.stringify(s.message);
  expect(original).not.toMatch(/140000|Input\.|Action.Submit|rows/);
  const actors = [neo, member("Alice"), member("Bob")];
  const rates = [11, 15, 8];
  const reviews = actors.map((a, i) => review(s, a, view(start(s, a)), rates[i]));
  for (const [i, actor] of actors.entries()) {
    const card = reviews[i];
    const expected = text(card);
    expect(expected).toContain(`每月成長率 (%): ${rates[i]}`);
    if (!i) expect(expected).toContain("261,858.04 USD");
    const confirm = action(card, "confirm");
    const other = actors[(i + 1) % 3];
    denied(s.handle(other, invoke(confirm)));
    denied(s.handle(actor, invoke(confirm, {}, "automatic")));
    denied(s.handle(actor, invoke(confirm, { f0: 1 })));
    denied(s.handle(actor, invoke({ ...confirm, type: "Action.Submit" })));
    denied(s.handle(actor, invoke({ ...confirm, verb: "edit" })));
    denied(s.handle(actor, { ...invoke(confirm), name: "task/submit" }));
    denied(s.handle({ ...actor, authorized: false }, invoke(confirm)));
    expect(() => s.handle({ ...actor, privateView: false }, invoke(confirm))).toThrow("Private");
    const firstLine = card.body[0].inlines?.[0];
    if (!firstLine) throw new Error("Missing review text");
    firstLine.text = "forged";
    const refreshed = view(s.handle(actor, invoke(card.refresh.action)));
    expect(text(refreshed)).toBe(expected);
    const receipt = s.handle(actor, invoke(confirm));
    expect(receipt.confirmed).toBe(expected);
    expect(JSON.stringify(receipt.response)).not.toContain("140000");
    denied(s.handle(actor, invoke(confirm)));
    denied(start(s, actor));
  }
  expect(JSON.stringify(s.message)).toBe(original);
  s.close();
});

test("requester restriction, changing a review, cancellation and expiry invalidate old controls", async () => {
  const s = await createForm(forecast, { scope, requesterOnly: neo.actor });
  for (const actor of [member("Alice"), { ...neo, scope: "other" }, { ...neo, authorized: false }]) denied(start(s, actor));
  const old = review(s, neo, view(start(s)), 11);
  const edit = view(s.handle(neo, invoke(action(old, "edit"))));
  expect(edit.body.find((b) => b.id === "f1")?.value).toBe(11);
  const current = review(s, neo, edit, 12);
  denied(s.handle(neo, invoke(action(old, "confirm"))));
  view(s.handle(neo, invoke(action(current, "cancel"))));
  denied(s.handle(neo, invoke(action(current, "confirm"))));
  const reset = view(start(s));
  expect(reset.body.find((b) => b.id === "f1")?.value).toBe(10);
  const last = review(s, neo, reset, 10);
  const clock = spyOn(Date, "now").mockReturnValue(Date.now() + 901000);
  try { denied(s.handle(neo, invoke(action(last, "confirm")))); } finally { clock.mockRestore(); }
  denied(start(s));
});

test("multi-page controls, numeric steps, combined dates and indexed choices survive correction", async () => {
  const s = await createForm(trip, { scope });
  let page = view(start(s));
  expect(page.body.slice(1).map((b) => b.type)).toEqual(["Input.Text", "Input.Number", "Input.Date", "Input.Date", "Input.ChoiceSet"]);
  const values = { f0: "大阪", f1: 50000, f2: "2027-03-09", f2End: "2027-03-15", f3: "1" };
  for (const bad of [{ f2End: "2027-03-01" }, { f1: 49999 }, { f0: null }, { f2End: "" }, { f1: "0x10" }, { f4: "0" }]) {
    page = view(s.handle(neo, invoke(action(page, "next"), { ...values, ...bad })));
    expect(page.body[1].type).toBe("RichTextBlock");
    expect(page.actions.some((b) => b.verb === "confirm")).toBeFalse();
  }
  const next = invoke(action(page, "next"), values);
  page = view(s.handle(neo, next));
  denied(s.handle(neo, next));
  expect(page.body.slice(1).map((b) => b.type)).toEqual(["Input.ChoiceSet", "Input.Toggle", "Input.Toggle", "Input.Date"]);
  page = view(s.handle(neo, invoke(action(page, "next"), { f4: "0,2", f5: "false", f6: "true", f7: "2027-01-01" })));
  expect(page.body[1].type).toBe("Input.Text");
  const last = view(s.handle(neo, invoke(action(page, "review"), { f8: "a\r\nb" })));
  expect(text(last)).toContain('旅行日期: ["2027-03-09","2027-03-15"]');
  expect(text(last)).toContain('偏好: ["美食","溫泉"]');
  expect(text(last)).toContain('帶小孩: 否\n安排自駕: 是');
  expect(text(last)).toContain('其他需求: "a\\nb"');
  expect(s.handle(neo, invoke(action(last, "confirm"))).confirmed).toBe(text(last));
  s.close();
});

test("private filter uses all original rows; invalid filter cannot reach confirmation", async () => {
  const s = await createForm(filters, { scope });
  let edit = view(start(s));
  expect(JSON.stringify(edit)).not.toContain("95000");
  const index = String(filters.fields[0].options?.indexOf("雲端"));
  for (const input of ["33", `${index},${index}`, "1,", "01"]) {
    edit = view(s.handle(neo, invoke(action(edit, "review"), { f0: input })));
    expect(edit.actions.some((a) => a.verb === "confirm")).toBeFalse();
  }
  const card = view(s.handle(neo, invoke(action(edit, "review"), { f0: index, f1: "2026-02-01", f1End: "2026-03-01" })));
  expect(text(card)).toContain("期間合計 170,000 USD");
  expect(text(card)).not.toContain("95000");
  s.close();
  denied(s.handle(neo, invoke(action(card, "confirm"))));
});

test("clearing optional inputs never reinstates defaults, even on a manual refresh", async () => {
  const s = await createForm({ title: "Options", fields: [
    { type: "text", label: "Destination", initial: "UnconfirmedCity" },
    { type: "multi", label: "Extras", options: ["Option A"], initial: ["Option A"] },
    { type: "dateRange", label: "Dates", initial: ["2027-03-01", "2027-03-02"] },
    { type: "number", label: "Guests", initial: 5 },
  ] }, { scope });
  const edit = view(start(s));
  const card = view(s.handle(neo, invoke(action(edit, "review"), { f0: "", f2: "", f3: 0 })));
  expect(text(card)).toBe("Please continue using these form answers.\nOptions\nGuests: 0");
  const back = view(s.handle(neo, invoke(action(card, "edit"))));
  expect(JSON.stringify(back)).not.toMatch(/UnconfirmedCity|2027-03/);
  expect(back.body.find((b) => b.id === "f1")?.value).toBeUndefined();
  expect(view(s.handle(neo, invoke(back.refresh.action)))).toEqual(back);
  denied(s.handle(neo, invoke(action(card, "confirm"))));
  s.close();
});

test("definition boundary, incomplete answers, hostile text and oversized reviews fail closed", async () => {
  await expect(createForm({ ...forecast, url: "https://example.com" }, { scope })).rejects.toThrow();
  await expect(createForm(forecast, { scope, privateView: true } as { scope: string })).rejects.toThrow();
  const s = await createForm(forecast, { scope });
  const bad = view(s.handle(neo, invoke(action(view(start(s)), "review"), { f0: "140000", f2: "1" })));
  expect(bad.actions.some((a) => a.verb === "confirm")).toBeFalse();
  s.close();
  const fields = Array.from({ length: 5 }, (_, i) => ({ label: `Field ${i}`, type: "textarea" }));
  const long = await createForm({ title: "Review", fields }, { scope });
  for (const v of ["x".repeat(1000), "a\u200bb", "{{DATE(2021-01-01)}}"]) {
    const page = view(long.handle(neo, invoke(action(view(start(long)), "next"), { f0: v, f1: v, f2: v, f3: v })));
    const retry = view(long.handle(neo, invoke(action(page, "review"), { f4: v })));
    expect(retry.actions.some((a) => a.verb === "confirm")).toBeFalse();
  }
  long.close();
});
