import { expect, test } from "bun:test";
import { execFileSync, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { details, forecast, ranking, trend } from "../../shared/fixtures.ts";

function render(input: object, ...args: string[]) {
  return execFileSync(
    process.env.AGENT_UI_RENDER_CLI ?? "agent-ui-render",
    ["--warnings-as-errors", "render", ...args],
    {
      input: JSON.stringify(input),
      maxBuffer: 4 * 1024 * 1024,
      timeout: 10000,
    },
  );
}

test("multipart mapping: byte-identical chart, theme and dimensions; no mention parsing", () => {
  const source = {
    version: 1,
    t: "Sales",
    d: [
      [
        "sales",
        [
          ["month", "s"],
          ["sales", "cur", "USD"],
        ],
        [
          ["Jan", 100000],
          ["Feb", 120000],
          ["Mar", 140000],
        ],
      ],
    ],
    v: [
      ["t", 0, 0, [1]],
      ["b", 0, 0, [1]],
    ],
  };
  const args = ["--theme", "dark", "--width", "375"];
  const { payload_json: message, files } = JSON.parse(render(source, "discord", "-", ...args).toString());
  expect(message.allowed_mentions.parse).toEqual([]);
  expect(message.flags).toBeUndefined();
  expect(files.length).toBe(2);
  for (const [i, file] of files.entries()) {
    const bytes = Buffer.from(file.base64, "base64");
    expect(bytes.equals(render(source, "png", "-", "-", "--view", String(i + 1), ...args))).toBeTrue();
    expect(bytes.readUInt32BE(16)).toBe(375);
    expect(file.id).toBe(i);
    expect(file.filename).toBe(message.attachments[i].filename);
    expect(message.attachments[i].description).toContain("140,000");
    expect(JSON.stringify(message.embeds)).toContain(`attachment://${file.filename}`);
  }
}, 20000);

test("three CSV projections and a metric: Chinese PNG or explicit missing-font fallback, no table images", () => {
  for (const [report, value] of [
    [trend, "140,000"],
    [ranking, "-5,000"],
    [details, "95,000"],
  ] as const) {
    const { payload_json: message, files } = JSON.parse(render(report, "discord", "-").toString());
    const text = JSON.stringify(message);
    expect(text).toContain(value);
    if (report === details) {
      expect(files).toHaveLength(0);
      expect(text).not.toContain("桌面");
    } else if (files.length) {
      expect(files).toHaveLength(1);
      expect(Buffer.from(files[0].base64, "base64").readUInt32BE(16)).toBe(912);
      if (report === ranking) expect(text).toContain("+35,000");
    } else expect(text).toContain("No supported system font");
  }
  const metric = JSON.parse(
    render({ version: 1, t: "Quarter", m: [["Sales", 360000, "cur", "USD"]] }, "discord", "-").toString(),
  );
  expect(metric.files).toHaveLength(0);
  expect(JSON.stringify(metric.payload_json)).toContain("360,000 USD");
}, 20000);

test("local JSONL Bot drives actual pipe, receives only the reviewed message once", async () => {
  const proc = spawn(process.execPath, ["integrations/discord/stdio.ts"], {
    stdio: ["pipe", "pipe", "pipe"],
  });
  const input = createInterface({ input: proc.stdout })[Symbol.asyncIterator]();
  const scope = "synthetic";
  const context = { scope, actor: "Neo", authorized: true, ephemeral: true };
  async function send(request: object) {
    proc.stdin.write(`${JSON.stringify(request)}\n`);
    const line = await input.next();
    if (line.done) throw new Error("Unexpected end of Bot pipe");
    return JSON.parse(line.value);
  }
  const press = (custom_id: string) =>
    send({ op: "interaction", context, event: { type: 3, data: { component_type: 2, custom_id } } });
  try {
    const { message } = await send({ op: "open", policy: { scope }, form: forecast });
    const { response } = await press(message.components[0].components[0].custom_id);
    expect(response.type).toBe(9);
    const data = {
      custom_id: response.data.custom_id,
      components: [
        { type: 18, component: { type: 4, custom_id: "f0", value: "140000" } },
        { type: 18, component: { type: 4, custom_id: "f1", value: "11" } },
        { type: 18, component: { type: 3, custom_id: "f2", values: ["1"] } },
      ],
    };
    const event = { type: 5, data };
    const denied = await send({ op: "interaction", context: { ...context, ephemeral: false }, event });
    expect(denied).toEqual({ error: "Rejected request" });
    const draft = await send({ op: "interaction", context, event });
    expect(draft.confirmed).toBeUndefined();
    const preview = await press(draft.response.data.components[0].components[0].custom_id);
    expect(preview.confirmed).toBeUndefined();
    expect(preview.response.data.flags).toBe(64);
    const confirm = preview.response.data.components[0].components[0].custom_id;
    const { confirmed } = await press(confirm);
    expect(confirmed).toContain("261,858.04 USD");
    expect(confirmed).toEqual(preview.response.data.embeds[0].description.slice(4, -4));
    expect((await press(confirm)).confirmed).toBeUndefined();
  } finally {
    proc.stdin.end();
    proc.kill();
  }
});
