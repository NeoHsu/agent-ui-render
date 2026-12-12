import { expect, test } from "bun:test";
import { stripVTControlCharacters } from "node:util";
import { initTheme } from "@earendil-works/pi-coding-agent";
import { getKeybindings, visibleWidth } from "@earendil-works/pi-tui";
import { filters, forecast, trip } from "../../shared/fixtures.ts";
import { initialAnswers, reviewMessage } from "../../shared/form.ts";
import register from "../index.ts";

initTheme("dark");
const tools = new Map();
register({ registerTool: (tool) => tools.set(tool.name, tool) });
const form = tools.get("show_form");
const theme = { bold: (s) => s, fg: (_, s) => s };
const tab = "\t", back = "\x1b[Z", reset = "\x12", review = "\x13", esc = "\x1b", right = "\x1b[C", down = "\x1b[B";
const paste = (text) => `\x1b[200~${text}\x1b[201~`;

// Use Pi's actual input, editor, bindings and width functions. Only mounting
// and the terminal are substituted. Capture exactly what execute returns.
async function interact(spec, run) {
  const controller = new AbortController();
  const tui = { terminal: { rows: 30, columns: 80 }, requestRender() {} };
  let calls = 0;
  const ui = {
    custom(factory, options) {
      expect(options.blocked.kind).toBe("question");
      return new Promise((resolve, reject) => {
        const editor = factory(tui, theme, getKeybindings(), (value) => {
          calls++;
          resolve(value);
        });
        editor.focused = true;
        const frame = (width = 80) => {
          editor.invalidate();
          const lines = editor.render(width);
          expect(lines.every((line) => visibleWidth(line) <= width)).toBe(true);
          return lines.map(stripVTControlCharacters).join("\n");
        };
        const key = (...keys) => {
          for (const data of keys) editor.handleInput(data);
        };
        try {
          run({ frame, key, controller, editor });
          expect(calls).toBe(1);
        } catch (e) { reject(e); throw e; }
      });
    },
  };
  const result = await form.execute("form", { form: spec }, controller.signal, undefined, { mode: "tui", ui });
  expect(calls).toBe(1);
  return result;
}

test("Pi waits for explicit confirmation; changing rate and period redraws a live line", async () => {
  expect([...tools.keys()].sort()).toEqual(["show_form", "show_report"]);
  expect(form.executionMode).toBe("sequential");
  const answer = await interact(forecast, ({ key, frame }) => {
    for (const width of [24, 32, 60, 100]) expect(frame(width)).toMatch(/[\u2801-\u28ff]/u);
    expect(frame()).toContain("248,018.54 USD");
    key(tab, right);
    expect(frame()).toContain("261,858.04 USD");
    key(tab, down);
    expect(frame()).toContain("第 12 個月");
    key(reset, review, "\r");
    expect(frame()).toContain("確認傳回對話的內容");
    key(tab, tab, right, review);
    expect(frame()).toContain("261,858.04 USD");
    key("y", "y");
  });
  expect(answer.details).toEqual({ status: "submitted" });
  expect(answer.content[0].text).toContain("261,858.04 USD");
  expect(answer.content[0].text).not.toContain("248,018.54");
  expect(form.renderResult(answer, { expanded: false }, theme).render(80).join("")).not.toContain("261,858");
});

test("a long forecast discloses sampling; review scrolls, resizes and remains inert on Enter or paste", async () => {
  const spec = {
    ...forecast,
    fields: [...forecast.fields.slice(0, 2), { type: "number", label: "月數", initial: 60 },
      { type: "textarea", label: "備註", initial: "很長的備註".repeat(50) }],
  };
  const answer = await interact(spec, ({ key, frame }) => {
    expect(frame()).toContain("of 61 points plotted");
    key(review, "\r", paste("y"));
    expect(frame(24)).toContain("確認傳回對話的內容");
    for (let i = 0; i < 50; i++) key(down);
    expect(frame(32)).toContain("期間累計");
    key(tab, review, esc);
  });
  expect(answer.details.status).toBe("cancelled");
  expect(answer.content[0].text).not.toContain("備註");
});

test("date range and multi-select always filter all source records; raw rows are not sent", async () => {
  const answer = await interact(filters, ({ key, frame }) => {
    expect(frame()).toContain("360,000 USD");
    key(" ");
    expect(frame()).toContain("230,000 USD");
    key(tab, paste("2026-02-01 2026-03-01"));
    expect(frame()).toContain("170,000 USD");
    key(back, " ");
    expect(frame()).toContain("260,000 USD");
    key(review, "y");
  });
  expect(answer.content[0].text).toContain("260,000 USD");
  expect(JSON.stringify(answer)).not.toMatch(/60000|\brows\b/);
});

test("Pi field errors, IME text, multiline editing, toggles and choices match the portable review", async () => {
  const answer = await interact(trip, ({ key, frame, editor }) => {
    key(review);
    expect(frame()).toContain("請填寫");
    editor.focused = false;
    editor.focused = true;
    key(paste("東京"), tab, paste("599"), tab, paste("2027-05-06 2027-04-02"), review);
    expect(frame()).toContain("1000");
    key("\x15", paste("50000"), review);
    expect(frame()).toContain("結束日不能早於開始日");
    key("\x15", paste("2027-05-06 2027-05-11"), tab, down, tab, " ", down, " ", tab, " ", tab, " ", tab, paste("2027-02-28"), tab);
    key(paste("車站附近\n和室"));
    for (const width of [24, 32, 60, 100]) frame(width);
    key(review);
    expect(frame()).toContain("東京");
    key("y");
  });
  const expected = reviewMessage(trip, ["東京", 50000, ["2027-05-06", "2027-05-11"], "緊湊", ["美食", "自然"], true, true, "2027-02-28", "車站附近\n和室"], undefined, true);
  expect(answer.content[0].text).toBe(expected);
});

test("cancel, abort, reset, terminal control stripping and fallback never submit the draft", async () => {
  const spec = { title: "Travel", fields: [{ type: "text", label: "Where" }] };
  for (const abort of [false, true]) {
    const result = await interact(spec, ({ key, frame, controller }) => {
      key(paste("private\x1b[2J\u202e"), review);
      expect(frame()).not.toContain("\u202e");
      if (abort) controller.abort();
      else key(esc);
      key("y");
    });
    expect(result.details).toEqual({ status: "cancelled" });
    expect(JSON.stringify(result)).not.toContain("private");
  }
  const empty = await interact(spec, ({ key }) => key(paste("discard"), reset, review, "y"));
  expect(empty.content[0].text).toEqual(reviewMessage(spec, initialAnswers(spec), undefined, false));
  for (const mode of ["rpc", "json", "print", "tui"]) {
    const fallback = await form.execute("form", { form: forecast }, undefined, undefined, { mode });
    expect(fallback.details).toEqual({ status: "unavailable" });
    expect(fallback.content[0].text).toContain("Awaiting user input");
    expect(fallback.content[0].text).toContain("每月成長率 (%) [slider] (min -20 / max 30)");
    expect(fallback.content[0].text).toContain("預測月數 * [select] (3 / 6 / 12)");
    expect(fallback.content[0].text).not.toContain("140000");
  }
  await expect(form.execute("form", { form: { ...spec, action: "run" } }, undefined, undefined, { mode: "tui" })).rejects.toThrow(/Form validation failed/);
});
