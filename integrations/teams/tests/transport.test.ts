import { expect, test } from "bun:test";
import { execFileSync, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { details, forecast, ranking, trend } from "../../shared/fixtures.ts";
import { attachImages, type Envelope } from "../report.ts";

const source = {
  version: 1, t: "Quarter", m: [["Net", 40000, "cur", "USD"]],
  d: [["sales", [["month", "s"], ["sales", "cur", "USD"]], [["Jan", -5000], ["Feb", 10000], ["Mar", 35000]]]],
  v: [["t", 0, 0, [1]], ["b", 0, 0, [1]]],
};
const origin = "https://images.example.com";
function render(input: object, ...args: string[]) {
  return execFileSync(process.env.AGENT_UI_RENDER_CLI ?? "agent-ui-render", ["--warnings-as-errors", "render", ...args],
    { input: JSON.stringify(input), timeout: 10000, maxBuffer: 8 * 1024 * 1024 });
}
function teams(input: object) {
  return JSON.parse(render(input, "teams", "-", "--theme", "dark", "--width", "375").toString()) as Envelope;
}

test("sendable summary by default, exact PNG bytes and optionally resolved HTTPS slots", () => {
  const report = teams(source);
  expect(report.attachment.contentType).toBe("application/vnd.microsoft.card.adaptive");
  const original = JSON.stringify(report.attachment);
  expect(original).toContain("40,000 USD");
  expect(original).not.toMatch(/attachment:|data:image|https?:|base64|Action\./);
  expect(report.files).toHaveLength(2);
  for (const [i, file] of report.files.entries()) {
    const png = Buffer.from(file.base64, "base64");
    expect(png.length).toBeLessThan(1_000_000);
    expect(png.equals(render(source, "png", "-", "-", "--view", String(i + 1), "--theme", "dark", "--width", "375"))).toBeTrue();
    expect(file.slot).toBe(`chart-${i}`);
    expect(file.filename).toBe(`${file.slot}.png`);
    expect(file.content_type).toBe("image/png");
  }
  const url = `${origin}/random.png?signature=synthetic`;
  const card = attachImages(report, origin, new Map([["chart-1", url]]));
  const images = card.content.body.filter((e) => "url" in e);
  expect(images).toHaveLength(1);
  expect(images[0]).toMatchObject({ type: "Image", size: "stretch", url });
  expect(JSON.stringify(images)).toContain("+35,000");
  expect(JSON.stringify(card)).toContain("chart-0");
  expect(JSON.stringify(report.attachment)).toBe(original);
}, 20000);

test("reject URL substitutions and mismatched slots without leaking an alternate card", () => {
  const report = teams(source);
  for (const url of ["http://images.example.com/a", "https://images.example.com.evil.test/a", "data:image/png;base64,AAAA",
    "https://owner@images.example.com/a", `${origin}/a#token`, `${origin}/a/../b`, `${origin}/x\ny`, `${origin}/`, `${origin}/${"a".repeat(2048)}`]) {
    expect(() => attachImages(report, origin, new Map([["chart-0", url]]))).toThrow();
  }
  expect(() => attachImages(report, origin, new Map([["wrong", `${origin}/x`]]))).toThrow();
  expect(() => attachImages(report, "http://images.example.com", new Map())).toThrow();
  expect(attachImages(report, origin, new Map())).toEqual(report.attachment);
});

test("original CSV projections use accessible text, no synthetic data on font fallback", () => {
  for (const [input, expected] of [[trend, "140,000"], [ranking, "-5,000"], [details, "95,000"]] as const) {
    const report = teams(input);
    const text = JSON.stringify(report.attachment);
    expect(text).toContain(expected);
    if (input === details) {
      expect(report.files).toHaveLength(0);
      expect(report.attachment.content.body.find((item) => item.type === "Table")?.rows).toHaveLength(4);
      expect(text).not.toContain("桌面");
    } else if (!report.files.length) expect(text).toContain("No supported system font");
  }
}, 20000);

test("JSONL child process handles only the private invoke response and a separate one-shot confirmation", async () => {
  const proc = spawn(process.execPath, ["integrations/teams/stdio.ts"], { stdio: ["pipe", "pipe", "pipe"] });
  const lines = createInterface({ input: proc.stdout })[Symbol.asyncIterator]();
  async function send(frame: object) {
    proc.stdin.write(`${JSON.stringify(frame)}\n`);
    const line = await lines.next();
    if (line.done) throw new Error("Missing child response");
    return JSON.parse(line.value);
  }
  const scope = "synthetic";
  const invoke = (action: object, privateView = true) => send({ op: "interaction",
    context: { actor: "Neo", scope, authorized: true, privateView },
    event: { type: "invoke", name: "adaptiveCard/action", value: { trigger: "manual", action } } });
  try {
    const { message } = await send({ op: "open", policy: { scope }, form: forecast });
    const open = message.attachments[0].content.actions[0];
    expect(await invoke(open, false)).toEqual({ error: "Rejected request" });
    const form = (await invoke(open)).response.value;
    const review = form.actions[0];
    const result = await invoke({ ...review, data: { ...review.data, f0: 140000, f1: "11", f2: "1" } });
    expect(result.confirmed).toBeUndefined();
    const card = result.response.value;
    const text = card.body.map((item: { inlines: { text: string }[] }) => item.inlines[0].text).join("\n");
    expect(text).toContain("261,858.04 USD");
    expect((await invoke(card.actions[0])).confirmed).toBe(text);
    expect((await invoke(card.actions[0])).confirmed).toBeUndefined();
  } finally {
    proc.stdin.end();
    proc.kill();
  }
});
