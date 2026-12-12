import { build } from "bun";
import assert from "node:assert/strict";
import { getToolUiResourceUri, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/app-bridge";
import { chromium, type Page } from "playwright-core";
import type { FrameOptions } from "./bridge.ts";
import { connect, details, filters, forecast, ranking, trend, trip } from "./fixture.ts";

// A local host for the standard MCP Apps postMessage handshake. Keep each
// answer in a separate opaque-origin iframe, just like separate chat turns.
async function mount(
  page: Page,
  html: string,
  result: FrameOptions["result"],
  id: string,
  delivery?: FrameOptions["delivery"],
) {
  await page.evaluate((options) => window.mountApp(options), { html, result, id, delivery });
  const frame = page.frameLocator(`#${id}`);
  await frame.locator("main").waitFor();
  return frame;
}

const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || undefined });
const host = await connect();
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 1100 }, reducedMotion: "reduce" });
  page.setDefaultTimeout(5000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text().slice(0, 400));
  });
  // Give the host a site before adding opaque srcdoc frames. Chrome can
  // crash in SiteInstanceImpl when the parent remains on about:blank.
  // Only this initial document is fulfilled; never contact a real origin.
  const origin = "https://host.invalid/";
  await page.route("**/*", (route) => route.abort());
  await page.route(origin, (route) => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><link rel="icon" href="data:,"><style>body{margin:0}</style><body></body>',
  }), { times: 1 });
  await page.goto(origin);
  page.on("request", (request) => errors.push(`Unexpected network request: ${request.url()}`));
  const bridge = await build({
    entrypoints: [`${import.meta.dir}/bridge.ts`],
    target: "browser",
    format: "iife",
  });
  assert(bridge.success && bridge.outputs.length === 1, "Expected one browser host bundle");
  await page.addScriptTag({ content: await bridge.outputs[0].text() });
  const [tool] = (await host.client.listTools()).tools;
  const uri = getToolUiResourceUri(tool);
  assert(uri, "No UI resource on the tool");
  const [widget] = (await host.client.readResource({ uri })).contents;
  assert.equal(widget.mimeType, RESOURCE_MIME_TYPE);
  assert("text" in widget);
  try {
    const line = await mount(page, widget.text, await host.call(trend), "trend");
    await line.locator("polyline").waitFor();
    assert.equal(await line.locator("table").count(), 0);
    assert.equal(await line.locator(".dot").count(), 3);
    assert.match(await line.locator("output").innerText(), /140,000/);
    await line.getByRole("slider").hover({ position: { x: 3, y: 30 } });
    assert.match(await line.locator("output").innerText(), /100,000/);
    await line.getByRole("slider").press("ArrowRight");
    assert.match(await line.locator("output").innerText(), /120,000/);
    const bars = await mount(page, widget.text, await host.call(ranking), "ranking");
    await bars.locator("li").first().waitFor();
    assert.equal(await bars.locator("table").count(), 0);
    assert.equal(await bars.locator("li").count(), 4);
    assert.match(await bars.locator("li").first().innerText(), /雲端[\s\S]*\+35,000/);
    const [first, last] = await bars
      .locator(".bar")
      .evaluateAll((nodes) =>
        [nodes[0], nodes[nodes.length - 1]].map((n) => n.getBoundingClientRect().toJSON()),
      );
    assert(Math.abs(first.left - last.right) < 1 && Math.abs(first.width / last.width - 7) < 0.05);
    const table = await mount(page, widget.text, await host.call(details), "details");
    await table.locator("table").waitFor();
    assert.equal(await table.locator("tbody tr").count(), 3);
    assert.match(await table.locator("tbody").innerText(), /95,000/);
    for (const width of [375, 640]) {
      await page.setViewportSize({ width, height: 1100 });
      for (const frame of [line, bars, table]) {
        const root = frame.locator("main");
        assert(!(await root.innerText()).includes("UNVALIDATED"));
        assert(await root.evaluate((node) => node.scrollWidth <= node.clientWidth));
      }
    }
    assert.match(await line.locator("output").innerText(), /120,000/);
    await line.getByRole("slider").press("End");
    await line.getByRole("slider").blur();
    if (process.env.CHATGPT_SCREENSHOT)
      await page.screenshot({ path: process.env.CHATGPT_SCREENSHOT, fullPage: true });
    const metric = await mount(
      page,
      widget.text,
      await host.call({ version: 1, m: [["Revenue", 140000, "cur", "USD"]] }),
      "metric",
    );
    await metric.getByText("140,000 USD").waitFor();
    await page.evaluate(() => window.bridges.get("metric")?.setHostContext({ theme: "dark" }));
    await metric.locator('html[style*="dark"]').waitFor();
    const fallback = await mount(
      page,
      widget.text,
      { content: [{ type: "text", text: "Summary only" }] },
      "plain",
    );
    await fallback.getByText("Summary only").waitFor();
    const { structuredContent } = await host.form(forecast);
    const questions = await mount(page, widget.text, { content: [], structuredContent }, "questions", "accept");
    await questions.getByText(/每月成長率/).waitFor();
    assert.match(await questions.locator("main").innerText(), /Awaiting user input/);
    assert.equal(await questions.locator("button,input,textarea").count(), 0);
    assert.equal(await page.locator("#questions").getAttribute("data-sent"), null);
    const bad = await mount(page, widget.text, await host.call({ version: 1, v: [["r", 99]] }), "error");
    await bad.getByText(/missing dataset/).waitFor();
    assert.equal(await bad.locator("table,svg").count(), 0);
    const growth = await mount(page, widget.text, await host.form(forecast), "growth", "accept");
    const card = page.locator("#growth");
    await growth.getByText(/期間累計 1,188,203.94 USD/).waitFor();
    assert.match(await growth.locator("output").innerText(), /248,018.54 USD/);
    await growth.getByRole("slider", { name: /每月成長率/ }).press("ArrowRight");
    assert.match(await growth.locator("output").innerText(), /261,858.04/);
    await growth.getByRole("combobox").selectOption("3");
    assert.equal(await growth.locator(".dot").count(), 4);
    await growth.getByRole("spinbutton").fill("0");
    assert.match(await growth.locator(".preview h2").innerText(), /期間累計 0 USD/);
    await growth.getByRole("spinbutton").fill("-100");
    await growth.getByText("預覽送出內容").click();
    await growth.getByRole("alert").waitFor();
    assert.equal(await growth.locator(".preview svg").count(), 0);
    await growth.getByText("重設").click();
    await growth.getByText(/期間累計 1,188,203.94 USD/).waitFor();
    await growth.getByRole("spinbutton").blur();
    assert.equal(await card.getAttribute("data-sent"), null);
    if (process.env.CHATGPT_FORM_SCREENSHOT)
      await card.screenshot({ path: process.env.CHATGPT_FORM_SCREENSHOT });

    const filter = await mount(page, widget.text, await host.form(filters), "filter");
    await filter.getByText(/期間合計 360,000/).waitFor();
    await filter.getByRole("checkbox", { name: "雲端" }).check();
    await filter.getByText(/期間合計 230,000/).waitFor();
    await filter.getByLabel("期間 開始").fill("2026-02-01");
    await filter.getByLabel("期間 結束").fill("2026-03-01");
    await filter.getByText(/期間合計 170,000/).waitFor();
    await filter.getByRole("checkbox", { name: "雲端" }).uncheck();
    await filter.getByText(/期間合計 260,000/).waitFor();
    await filter.getByLabel("期間 開始").fill("2026-02-02");
    await filter.getByText(/期間合計 140,000/).waitFor();
    await filter.getByLabel("期間 結束").fill("2026-02-28");
    await filter.getByText("沒有符合條件的資料").waitFor();
    await filter.getByText("預覽送出內容").click();
    await filter.getByText(/此介面不支援直接傳送/).waitFor();
    assert.equal(await filter.getByText("送到對話").count(), 0);
    assert(!(await filter.locator("textarea").inputValue()).includes("60000"));
    await filter.getByText("選取全文").click();
    assert.equal(await page.locator("#filter").getAttribute("data-sent"), null);

    const travel = await mount(page, widget.text, await host.form(trip), "trip", "accept");
    const tripFrame = page.locator("#trip");
    await travel.getByText("預覽送出內容").click();
    await travel.getByRole("alert").waitFor();
    await travel.getByLabel("城市").fill("東京");
    await travel.getByLabel("預算 (TWD)").fill("50000");
    await travel.getByLabel("旅行日期 開始").fill("2027-03-10");
    await travel.getByLabel("旅行日期 結束").fill("2027-03-02");
    await travel.getByRole("radio", { name: "緊湊" }).check();
    await travel.getByRole("checkbox", { name: "溫泉" }).check();
    await travel.getByRole("checkbox", { name: "自然" }).check();
    await travel.getByRole("switch").check();
    await travel.getByLabel("最晚訂票日").fill("2027-02-01");
    await travel.getByText("預覽送出內容").click();
    await travel.getByText(/結束日不能早於開始日/).waitFor();
    await travel.getByLabel("旅行日期 結束").fill("2027-03-15");
    for (const width of [320, 375, 640]) {
      await page.setViewportSize({ width, height: 1100 });
      for (const frame of [travel, growth, filter]) {
        assert(await frame.locator("main").evaluate((node) => node.scrollWidth <= node.clientWidth));
      }
    }
    await travel.getByLabel("其他需求").fill("希望住近車站");
    await travel.getByLabel("其他需求").blur();
    if (process.env.CHATGPT_TRIP_SCREENSHOT)
      await tripFrame.screenshot({ path: process.env.CHATGPT_TRIP_SCREENSHOT });
    await travel.getByLabel("其他需求").fill("希望住近車站 <img src=x>");
    await travel.getByText("預覽送出內容").click();
    await travel.getByText("返回修改").click();
    assert.equal(await travel.getByLabel("城市").inputValue(), "東京");
    await travel.getByLabel("城市").fill("大阪");
    await travel.getByText("預覽送出內容").click();
    const reviewed = await travel.locator("textarea[readonly]").inputValue();
    assert.match(
      reviewed,
      /大阪[\s\S]*50000[\s\S]*緊湊[\s\S]*自然[\s\S]*溫泉[\s\S]*安排自駕: 是[\s\S]*<img src=x>/,
    );
    assert.equal(await travel.locator("img").count(), 0);
    assert.equal(await tripFrame.getAttribute("data-sent"), null);
    await travel.getByText("送到對話").dblclick();
    await travel.getByText(/已交給聊天介面.*輸入框.*確認送出/).waitFor();
    assert.equal(await tripFrame.getAttribute("data-sent"), "1");
    assert.deepEqual(JSON.parse((await tripFrame.getAttribute("data-payload")) ?? "null"), {
      role: "user",
      content: [{ type: "text", text: reviewed }],
    });
    await growth.getByText("預覽送出內容").click();
    assert.match(
      await growth.locator("textarea[readonly]").inputValue(),
      /第 6 個月 · 248,018.54 USD · 期間累計 1,188,203.94 USD/,
    );
    for (const mode of ["reject", "error"] as const) {
      const other = await mount(page, widget.text, await host.form(forecast), `form-${mode}`, mode);
      await other.getByText("預覽送出內容").click();
      await other.getByText("送到對話").click();
      await other.getByText(mode === "reject" ? /未接受.*草稿.*請複製上方內容/ : /無法確認.*輸入框.*請複製上方內容/).waitFor();
      assert(await other.getByText("送到對話").isDisabled());
      assert(await other.getByText("返回修改").isEnabled());
    }
    assert.equal(await card.getAttribute("data-sent"), null);
    const english = await mount(
      page,
      widget.text,
      await host.form({
        title: "Preferences",
        fields: [
          { type: "checkbox", label: "Include breakfast", required: true },
          { type: "text", label: "Destination", initial: "Kyoto" },
        ],
      }),
      "english",
      "accept",
    );
    await english.getByText("Review answers").click();
    await english.getByText("Complete this field.").waitFor();
    await english.getByRole("checkbox").check();
    await english.getByText("Review answers").click();
    assert.match(
      await english.locator("textarea[readonly]").inputValue(),
      /Include breakfast: Yes[\s\S]*Kyoto/,
    );
    await page.evaluate(() => window.bridges.get("english")?.sendToolCancelled({}));
    await english.getByText(/cancelled/).waitFor();
    assert.equal(await english.locator("button").count(), 0);
    // A host can teardown while a user is reviewing. Drop the draft, acknowledge
    // shutdown and ignore any tool result already in flight before unmounting.
    await page.evaluate(async (lateResult) => {
      const bridge = window.bridges.get("growth");
      if (!bridge) throw new Error("Missing growth host");
      await bridge.teardownResource({}, { timeout: 2500 });
      await bridge.sendToolResult(lateResult);
      // Wait for an ordered round trip so the assertion cannot race postMessage.
      await bridge.request({ method: "ping" }, { timeout: 2500 });
    }, await host.form(forecast));
    assert.equal(await growth.locator("main").innerText(), "");
    assert.equal(await growth.locator("button,input,textarea").count(), 0);
    assert.equal(await card.getAttribute("data-sent"), null);
    await page.evaluate(() => Promise.all([...window.bridges.values()].map((bridge) => bridge.close())));
    assert.deepEqual(errors, []);
    console.log(
      "MCP Apps SDK bridge: reports, forms, growth, filters, review, send, fallback, cancellation, teardown, 320–640px, dark theme and no external requests passed.",
    );
  } finally {
    if (errors.length) console.error(errors);
  }
} finally {
  await browser.close();
  await host.close();
}
