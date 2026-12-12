// Optional real desktop test. No installed profile, auth provider, workspace,
// cloud model, or hand-built substitute for VS Code's MCP Apps bridge.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { type Browser, chromium, type Page } from "playwright-core";
import { details, forecast, ranking, trend } from "../../shared/fixtures.ts";

const executable = process.env.VSCODE_BIN || "/Applications/Visual Studio Code.app/Contents/MacOS/Code";
assert(isAbsolute(executable) && existsSync(executable), "Set VSCODE_BIN to the desktop executable, not the code CLI.");
const home = await mkdtemp(join(tmpdir(), "auir-workbench-"));
const profile = join(home, "profile");
const extension = join(home, "fixture");
const received = join(extension, "received");
let port: string | undefined;
const proxy = "http://127.0.0.1:1";

async function launch() {
  await mkdir(join(profile, "User"), { recursive: true });
  await writeFile(join(profile, "User/settings.json"), JSON.stringify({
    "workbench.startupEditor": "none", "window.restoreWindows": "none",
    "update.mode": "none", "telemetry.telemetryLevel": "off", "extensions.autoUpdate": false,
    "extensions.autoCheckUpdates": false, "chat.mcp.discovery.enabled": {}, "chat.mcp.apps.enabled": true,
    "chat.mcp.autostart": "newAndOutdated", "workbench.secondarySideBar.defaultVisibility": "visible",
  }));
  await cp(join(import.meta.dirname, "vscode"), extension, { recursive: true });
  const config = execFileSync("bun", [join(import.meta.dirname, "../config.ts"), "vscode"], { encoding: "utf8" });
  await writeFile(join(extension, "fixtures.json"), JSON.stringify({
    launch: JSON.parse(config).servers["agent-ui-render"],
    inputs: { trend: { report: trend }, ranking: { report: ranking }, details: { report: details }, forecast: { form: forecast } },
  }));
  const instance = spawn(executable, [
    "--new-window", `--user-data-dir=${profile}`, `--extensions-dir=${join(home, "extensions")}`,
    `--extensionDevelopmentPath=${extension}`, "--disable-telemetry", "--disable-updates", "--skip-welcome",
    "--skip-release-notes", "--skip-add-to-recently-opened", "--disable-extension", "vscode.github-authentication",
    "--disable-extension", "vscode.microsoft-authentication", "--remote-debugging-address=127.0.0.1",
    "--remote-debugging-port=0", `--proxy-server=${proxy}`, "--locale=en",
  ], {
    cwd: home, stdio: ["ignore", "ignore", "pipe"],
    env: {
      HOME: home, TMPDIR: home, PATH: process.env.PATH, LANG: "en_US.UTF-8", USER: "fixture",
      VSCODE_APPDATA: join(home, "appdata"), VSCODE_CLI_DATA_DIR: join(home, "cli"), COPILOT_HOME: join(home, ".copilot"),
      HTTP_PROXY: proxy, HTTPS_PROXY: proxy, NO_PROXY: "localhost,127.0.0.1",
    },
  });
  await once(instance, "spawn");
  let stderr = "";
  instance.stderr.on("data", (chunk) => {
    stderr = `${stderr}${chunk}`.slice(-4096);
    port ??= /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//.exec(stderr)?.[1];
  });
  return instance;
}

async function waitFor<T>(description: string, probe: () => Promise<T | undefined>): Promise<T> {
  const until = Date.now() + 20000;
  while (Date.now() < until) {
    const result = await probe();
    if (result !== undefined) return result;
    await delay(150);
  }
  throw new Error(`VS Code did not expose ${description}. Check the installed desktop version and MCP Apps policy.`);
}

async function screenshot(page: Page, name: string) {
  const dir = process.env.VSCODE_SCREENSHOTS;
  if (!dir) return;
  await mkdir(dir, { recursive: true });
  await page.screenshot({ path: join(dir, `${name}.png`) });
}

async function exercise(page: Page) {
  page.setDefaultTimeout(8000);
  const editor = page.locator(".monaco-editor .view-lines:visible").last();
  const draft = async () => (await editor.innerText()).replaceAll("\u00a0", " ").trim();
  async function localTurn(text: string, prefixOnly = false) {
    if (prefixOnly) {
      // ui/message focused the composer. Route the reviewed text to the local
      // participant without retyping it or invoking the default Copilot agent.
      await page.keyboard.press(process.platform === "darwin" ? "Meta+ArrowUp" : "Control+Home");
    } else {
      await editor.click();
      assert.equal(await draft(), "");
    }
    await page.keyboard.insertText(prefixOnly ? "@auir " : `@auir ${text}`);
    await page.keyboard.press("Escape");
    await waitFor("the local participant prefix", async () => await draft() === `@auir ${text}` ? true : undefined);
    await page.keyboard.press("Enter");
  }
  async function card(title: string) {
    return waitFor(`the inline card ${title}`, async () => {
      for (const frame of page.frames()) {
        if (frame === page.mainFrame() || frame.isDetached()) continue;
        if (await frame.getByRole("heading", { name: title, exact: true }).isVisible()) return frame;
      }
    });
  }
  await card(trend.t);
  await page.getByRole("button", { name: "Maximize Secondary Side Bar" }).click();
  const line = await card(trend.t);
  await line.locator("polyline").waitFor();
  assert.equal(await line.locator("table").count(), 0);
  assert.match(await line.locator("output").innerText(), /140,000/);
  await line.getByRole("slider").press("ArrowLeft");
  assert.match(await line.locator("output").innerText(), /120,000/);
  await screenshot(page, "trend");
  await localTurn("ranking");
  const bars = await card(ranking.t);
  assert.equal(await bars.locator(".bar").count(), 4);
  assert.equal(await bars.locator(".negative").count(), 1);
  assert.match(await bars.locator("li").first().innerText(), /雲端[\s\S]*\+35,000/);
  await screenshot(page, "ranking");
  await localTurn("details");
  const table = await card(details.t);
  assert.equal(await table.locator("tbody tr").count(), 3);
  assert.match(await table.locator("tbody").innerText(), /95,000/);
  await screenshot(page, "details");
  await localTurn("forecast");
  const form = await card(forecast.title);
  assert.match(await form.locator("output").innerText(), /248,018.54 USD/);
  await form.getByRole("slider", { name: /每月成長率/ }).press("ArrowRight");
  assert.match(await form.locator("output").innerText(), /261,858.04 USD/);
  if (process.env.VSCODE_SCREENSHOTS) {
    // Show the assumptions as well as the graph in the real chat viewport.
    const footer = page.getByText("Local fixture: forecast.", { exact: true }).first();
    await footer.hover();
    for (const amount of [-150, -100]) {
      await page.mouse.wheel(0, amount);
      await delay(300);
    }
    await screenshot(page, "forecast");
    await footer.scrollIntoViewIfNeeded();
  }
  const review = form.getByText("預覽送出內容");
  const send = form.getByText("送到對話", { exact: true });
  await review.click();
  const text = await form.locator("textarea[readonly]").inputValue();
  assert.match(text, /每月成長率 \(%\): 11[\s\S]*261,858.04 USD/);
  assert.equal(await draft(), "");
  await editor.click();
  await page.keyboard.insertText("Existing draft");
  await send.click();
  await form.getByText(/未接受.*請複製/).waitFor();
  assert.equal(await draft(), "Existing draft");
  await screenshot(page, "declined");
  await editor.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Backspace");
  await form.getByText("返回修改").click();
  await review.click();
  await send.click();
  await form.getByText(/已交給聊天介面.*確認送出/).waitFor();
  assert(await send.isDisabled());
  await waitFor("the exact reviewed draft", async () => await draft() === text ? true : undefined);
  assert.equal(existsSync(received), false);
  await screenshot(page, "draft");
  await localTurn(text, true);
  await page.getByText("Forecast received by the local fixture.", { exact: true }).first().waitFor();
  assert.equal(await readFile(received, "utf8"), `${createHash("sha256").update(text).digest("hex")}\n`);
  await screenshot(page, "response");
}

let child: Awaited<ReturnType<typeof launch>> | undefined;
let browser: Browser | undefined;
try {
  child = await launch();
  await waitFor("its own debug port", async () => {
    if (child?.exitCode != null) throw new Error("Isolated VS Code exited early");
    return port;
  });
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 8000 });
  const page = await waitFor("the workbench", async () =>
    browser?.contexts().flatMap((ctx) => ctx.pages()).find((p) => p.url().includes("workbench.html")),
  );
  await exercise(page);
  process.stdout.write("VS Code Chat: line, bars, records, live form, draft protection and one reviewed local turn passed. No cloud model.\n");
} finally {
  await browser?.close().catch(() => {});
  if (child && child.exitCode === null && child.signalCode === null) {
    const exited = once(child, "exit");
    child.kill();
    const timer = setTimeout(() => child?.kill("SIGKILL"), 3000);
    await exited;
    clearTimeout(timer);
  }
  await rm(home, { recursive: true, force: true, maxRetries: 3 });
}
