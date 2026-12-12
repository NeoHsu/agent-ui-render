// Exercise the SDK's actual input serialization and rendering. We simulate
// the surrounding Teams invoke and a trusted image origin, never a tenant.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright-core";
import { filters, forecast, trip } from "../../shared/fixtures.ts";
import { createForm, type Interaction } from "../form.ts";
import { attachImages, type Envelope } from "../report.ts";

declare global {
  interface Window {
    AdaptiveCards: typeof import("adaptivecards");
    lastAction?: Interaction["value"]["action"];
  }
}

const scope = "synthetic";
const member = { scope, actor: "test", authorized: true, privateView: true };
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || undefined });
try {
  const page = await browser.newPage({ viewport: { width: 375, height: 800 } });
  page.setDefaultTimeout(5000);
  const errors: string[] = [];
  const images = new Map<string, Buffer>();
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (route) => {
    const url = route.request().url();
    const body = images.get(url);
    if (body) return route.fulfill({ contentType: "image/png", body });
    errors.push(`Unexpected request: ${url}`);
    return route.abort();
  });
  await page.setContent("<!doctype html><main></main>");
  await page.addStyleTag({ path: require.resolve("adaptivecards/dist/adaptivecards.css") });
  await page.addScriptTag({ path: require.resolve("adaptivecards/dist/adaptivecards.js") });
  const main = page.locator("main");
  async function show(value: object) {
    await page.evaluate((payload) => {
      const sdk = window.AdaptiveCards;
      const card = new sdk.AdaptiveCard();
      window.lastAction = undefined;
      card.onExecuteAction = (a) => {
        if (!(a instanceof sdk.ExecuteAction) || !a.verb || !a.data) throw new Error("Unexpected action");
        window.lastAction = { type: a.getJsonTypeName(), verb: a.verb, data: { ...a.data } };
      };
      card.parse(payload);
      const element = card.render();
      if (!element) throw new Error("Missing rendered card");
      document.querySelector("main")?.replaceChildren(element);
    }, value);
    await page.evaluate(() => Promise.all([...document.images].map((img) => img.decode())));
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "Card overflow");
  }
  async function open(definition: object) {
    const session = await createForm(definition, { scope });
    await show(session.message.attachments[0].content);
    async function press(name: string) {
      await page.getByRole("button", { name, exact: true }).click();
      const action = await page.evaluate(() => window.lastAction);
      assert(action, `Missing SDK action for ${name}`);
      const event = { type: "invoke", name: "adaptiveCard/action", value: { trigger: "manual", action } };
      const result = session.handle(member, event);
      assert.equal(result.response.type, "application/vnd.microsoft.card.adaptive");
      assert(typeof result.response.value === "object");
      if (action.verb !== "confirm") assert.equal(result.confirmed, undefined);
      await show(result.response.value);
      return result.confirmed;
    }
    await press("填寫表單");
    return { press, close: session.close };
  }

  const growth = await open(forecast);
  await page.getByRole("spinbutton").nth(1).fill("11");
  await growth.press("試算並預覽");
  const visible = await main.locator(".ac-richTextBlock").allInnerTexts();
  assert.match(visible.join("\n"), /261,858\.04 USD/);
  assert.equal(await growth.press("確認交給 AI"), visible.join("\n"));
  growth.close();

  const travel = await open(trip);
  await page.getByRole("textbox", { name: "城市" }).fill("大阪");
  await page.getByRole("spinbutton").fill("50000");
  await page.locator('input[type="date"]').first().fill("2027-03-09");
  await page.locator('input[type="date"]').last().fill("2027-03-15");
  await page.getByRole("radio").last().check();
  await travel.press("下一頁");
  const boxes = page.getByRole("checkbox");
  await boxes.nth(0).check();
  await boxes.nth(2).check();
  await boxes.last().check();
  await travel.press("下一頁");
  await page.getByRole("textbox", { name: "其他需求" }).fill("<b>literal</b>\nNext");
  await travel.press("預覽");
  const review = await main.innerText();
  for (const text of ["大阪", "2027-03-15", "緊湊", '"美食","溫泉"', "帶小孩: 否", "安排自駕: 是", "<b>literal</b>\\nNext"]) {
    assert(review.includes(text), `Missing ${text} in ${review}`);
  }
  await travel.press("取消");
  travel.close();

  const filter = await open(filters);
  await page.getByRole("checkbox", { name: "雲端" }).check();
  await page.locator('input[type="date"]').first().fill("2026-02-01");
  await page.locator('input[type="date"]').last().fill("2026-03-01");
  await filter.press("試算並預覽");
  assert.match(await main.innerText(), /170,000 USD/);
  await filter.press("修改");
  await page.getByRole("checkbox", { name: "雲端" }).uncheck();
  await filter.press("試算並預覽");
  assert.match(await main.innerText(), /260,000 USD/);
  filter.close();

  // ASCII chart labels also run on CI machines without a CJK outline font.
  const cli = process.env.AGENT_UI_RENDER_CLI;
  assert(cli);
  const input = {
    version: 1, t: "Sales",
    d: [["s", [["month", "s"], ["amount", "n"]], [["Jan", 1], ["Feb", 2]]]],
    v: [["t", 0, 0, [1]], ["r", 0]],
  };
  const report: Envelope = JSON.parse(execFileSync(cli, ["--warnings-as-errors", "render", "teams", "-"], {
    input: JSON.stringify(input), encoding: "utf8",
  }));
  await show(report.attachment.content);
  assert.equal(await main.locator("img").count(), 0);
  assert.match(await main.innerText(), /Jan: 1/);
  const origin = "https://image.invalid";
  const file = report.files[0];
  const url = `${origin}/${file.filename}`;
  images.set(url, Buffer.from(file.base64, "base64"));
  await show(attachImages(report, origin, new Map([[file.slot, url]])).content);
  assert.equal(await main.locator("img").count(), 1);
  assert.match(await main.innerText(), /Feb/);
  assert.deepEqual(errors, []);
  console.log("Adaptive Cards SDK OK: forecast, visible review, paged inputs, cancellation, filter revision, table, local PNG only");
} finally {
  await browser.close();
}
