import { expect, test, spyOn } from "bun:test";
import { filters, forecast, trip } from "../../shared/fixtures.ts";
import { type Context, createForm, type Interaction } from "../form.ts";

// Stand-in for a Bot which authenticated an interaction. No token or HTTP.
const scope = "fixture:thread:card";
const member = (actor: string): Context => ({ scope, actor, authorized: true, ephemeral: true });
const neo = member("Neo");
const button = (custom_id: string): Interaction => ({ type: 3, data: { component_type: 2, custom_id } });
type Session = Awaited<ReturnType<typeof createForm>>;
type Reply = ReturnType<Session["handle"]>;
type Data = {
  custom_id: string;
  flags: number;
  content: string;
  components: {
    components: { custom_id: string; label: string }[];
    type: number;
    component: { type: number; custom_id: string; value: string };
  }[];
  embeds?: { description: string }[];
};
function body(reply: Reply): Data {
  return reply.response.data as Data;
}
function click(reply: Reply, i = 0) {
  expect(body(reply).flags).toBe(64);
  return button(body(reply).components[0].components[i].custom_id);
}
function start(session: Session, actor: Context) {
  return session.handle(actor, button(session.message.components[0].components[0].custom_id));
}
function submit(reply: Reply, answers: (string | string[] | boolean)[]): Interaction {
  expect(reply.response.type).toBe(9);
  expect(body(reply).components.length).toBeLessThanOrEqual(5);
  const components = body(reply).components.map(({ type, component }, i) => ({
    type,
    component: {
      type: component.type,
      custom_id: component.custom_id,
      ...(component.type === 3 ? { values: answers[i] } : { value: answers[i] }),
    },
  }));
  return { type: 5, data: { custom_id: body(reply).custom_id, components } };
}
function review(reply: Reply): string {
  expect(reply.confirmed).toBeUndefined();
  expect(body(reply).flags).toBe(64);
  const text = body(reply).embeds?.[0].description ?? "";
  expect(text.startsWith("```\n") && text.endsWith("\n```")).toBeTrue();
  return text.slice(4, -4);
}
function forecastReview(s: Session, actor: Context, modal: Reply, rate: string) {
  const sent = submit(modal, ["140000", rate, ["1"]]);
  const draft = s.handle(actor, sent);
  expect(draft.confirmed).toBeUndefined();
  expect(body(draft).embeds).toBeUndefined();
  expect(body(s.handle(actor, sent)).components).toBeUndefined();
  return s.handle(actor, click(draft));
}

test("same public message, three private calculations, exact one-shot delivery per actor", async () => {
  const s = await createForm(forecast, { scope });
  const actors = [neo, member("Alice"), member("Bob")];
  const publicText = JSON.stringify(s.message);
  expect(publicText).not.toContain("140000");
  const modals = actors.map((a) => start(s, a));
  expect(body(modals[0]).components[2].component.type).toBe(3);
  const rates = ["11", "15", "8"];
  const reviews = actors.map((a, i) => forecastReview(s, a, modals[i], rates[i]));
  const inbox: string[] = [];
  for (const [i, a] of actors.entries()) {
    const expected = review(reviews[i]);
    expect(expected).toContain(`每月成長率 (%): ${rates[i]}`);
    if (!i) expect(expected).toContain("261,858.04 USD");
    const send = click(reviews[i]);
    expect(s.handle(actors[(i + 1) % 3], send).confirmed).toBeUndefined();
    for (let retry = 0; retry < 2; retry++) {
      const reply = s.handle(a, send);
      if (reply.confirmed) inbox.push(reply.confirmed);
      expect(body(reply).flags).toBe(64);
    }
    expect(inbox[i]).toBe(expected);
    expect(start(s, a).response.type).toBe(4);
  }
  expect(inbox.length).toBe(3);
  expect(JSON.stringify(s.message)).toBe(publicText);
  s.close();
});

test("trusted requester restriction, private-only handling, revision, cancel, expiry", async () => {
  const s = await createForm(forecast, { scope, requesterOnly: "Neo" });
  expect(() => start(s, { ...neo, ephemeral: false })).toThrow("Private");
  for (const a of [member("Alice"), { ...neo, authorized: false }, { ...neo, scope: "other" }]) {
    expect(body(start(s, a)).components).toBeUndefined();
  }
  const old = forecastReview(s, neo, start(s, neo), "11");
  const edit = s.handle(neo, click(old, 1));
  expect(body(edit).components[1].component.value).toBe("11");
  expect(s.handle(neo, click(old)).confirmed).toBeUndefined();
  const fresh = forecastReview(s, neo, edit, "12");
  expect(s.handle(neo, click(old)).confirmed).toBeUndefined();
  expect(s.handle({ ...neo, authorized: false }, click(fresh)).confirmed).toBeUndefined();
  expect(s.handle(neo, click(fresh, 2)).confirmed).toBeUndefined();
  expect(s.handle(neo, click(fresh)).confirmed).toBeUndefined();
  const again = start(s, neo);
  expect(body(again).components[1].component.value).toBe("10");
  const last = forecastReview(s, neo, again, "10");
  const clock = spyOn(Date, "now").mockReturnValue(Date.now() + 901000);
  try {
    expect(s.handle(neo, click(last)).confirmed).toBeUndefined();
  } finally {
    clock.mockRestore();
  }
  expect(start(s, neo).response.type).toBe(4);
});

test("private filter uses complete source, not a clipped card; invalid submissions cannot confirm", async () => {
  const s = await createForm(filters, { scope });
  expect(JSON.stringify(s.message)).not.toContain("rows");
  const index = String(filters.fields[0].options?.indexOf("雲端"));
  for (const selection of [["99"], [index, index], [index]]) {
    const event = submit(start(s, neo), [selection, "2026-04-01 / 2026-01-01"]);
    const bad = s.handle(neo, event);
    expect(body(bad).embeds).toBeUndefined();
    expect(body(bad).components[0].components[0].label).toBe("修改");
  }
  const data = submit(start(s, neo), [[index], "2026-02-01 / 2026-03-01"]);
  const result = s.handle(neo, click(s.handle(neo, data)));
  expect(review(result)).toContain("170,000 USD");
  expect(review(result)).not.toContain("服務");
  s.close();
});

test("multi-page modal never follows MODAL_SUBMIT directly, and requires every page", async () => {
  const s = await createForm(trip, { scope });
  const event = submit(start(s, neo), ["京都", "60000", "2026-03-01 / 2026-03-08", ["0"], ["0", "1"]]);
  const next = s.handle(neo, event);
  expect(next.response.type).toBe(4);
  const page = s.handle(neo, click(next));
  expect(body(page).components.map((c) => c.component.type)).toEqual([23, 23, 4, 4]);
  const draft = s.handle(neo, submit(page, [true, false, "2026-02-10", "兩人\n同行"]));
  const check = s.handle(neo, click(draft));
  expect(review(check)).toContain("帶小孩: 是");
  expect(review(check)).toContain('城市: "京都"');
  expect(review(check)).toContain('偏好: ["美食","自然"]');
  expect(s.handle(neo, click(check)).confirmed).toBe(review(check));
  s.close();
});

test("malformed, incomplete, unsafe or oversized input cannot generate a confirm action", async () => {
  const invalidForm = await createForm({ ...trip, action: "post" }, { scope }).catch((e: Error) => e);
  expect(invalidForm).toBeInstanceOf(Error);
  const badPolicy = { scope, requester: "Neo" };
  const invalidPolicy = await createForm(forecast, badPolicy).catch((e: Error) => e);
  expect(invalidPolicy).toBeInstanceOf(Error);
  const s = await createForm(forecast, { scope });
  const partial = submit(start(s, neo), ["1", "2", ["0"]]);
  partial.data.components = [];
  expect(body(s.handle(neo, partial)).components[0].components[0].label).toBe("修改");
  for (const value of [" ", "-21", "1.1", "NaN", "0x11"]) {
    const event = submit(start(s, neo), ["1", value, ["0"]]);
    expect(body(s.handle(neo, event)).components[0].components[0].label).toBe("修改");
  }
  s.close();
  const fields = Array.from({ length: 5 }, (_, i) => ({ type: "textarea", label: `Field ${i}` }));
  const large = await createForm({ title: "Notes", fields }, { scope });
  for (const v of ["a".repeat(1000), "```@everyone", "ab\u200bcd"]) {
    const draft = large.handle(
      neo,
      submit(
        start(large, neo),
        fields.map(() => v),
      ),
    );
    const reply = large.handle(neo, click(draft));
    expect(body(reply).embeds).toBeUndefined();
    expect(body(reply).components[0].components.map((b) => b.label)).toEqual(["Edit", "Cancel"]);
  }
  large.close();
});
