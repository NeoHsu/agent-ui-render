import { execFile } from "node:child_process";
import { isAbsolute } from "node:path";
import type { ValidatedForm } from "./form.ts";
import { plain, snapshot, type Plan, type Snapshot } from "./snapshot.ts";

// Host-side limits for a conversational answer, independent of the CLI's own
// validation limits. No payload-controlled executable, flags, file or shell.
export async function planReport(report: Record<string, unknown>, signal?: AbortSignal): Promise<Snapshot> {
  signal?.throwIfAborted();
  if (
    typeof report.version !== "number" ||
    ![1, 2, 3].includes(report.version) ||
    Object.hasOwn(report, "schema")
  ) {
    throw new Error("show_report accepts compact v1/v2/v3 only, not normalized reports or UI specs.");
  }
  const input = JSON.stringify(report);
  if (Buffer.byteLength(input) > 256 * 1024)
    throw new Error("Inline report exceeds 256 KiB. Select a smaller set of facts.");
  const plan = await runPlanner("plan", input, signal);
  return snapshot(plan as Plan);
}

export async function planForm(form: unknown, signal?: AbortSignal): Promise<ValidatedForm> {
  signal?.throwIfAborted();
  const input = JSON.stringify(form);
  if (!input || Buffer.byteLength(input) > 64 * 1024)
    throw new Error("Form exceeds 64 KiB or is missing. Reduce choices or source rows.");
  // Only use the value returned by the matching Rust validator. No raw tool
  // input, local defaults or user edits bypass that definition boundary.
  return (await runPlanner("validate-chat-form", input, signal)) as ValidatedForm;
}

async function runPlanner(
  command: "plan" | "validate-chat-form",
  input: string,
  signal?: AbortSignal,
): Promise<unknown> {
  signal?.throwIfAborted();
  const report = command === "plan";
  // Only the trusted launcher can pin the binary. A bad pin must not fall back
  // to a different version on the host's PATH.
  const cli = process.env.AGENT_UI_RENDER_CLI;
  if (cli !== undefined && !isAbsolute(cli)) throw new Error("AGENT_UI_RENDER_CLI must be an absolute path.");
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = execFile(
      cli ?? "agent-ui-render",
      report ? ["--warnings-as-errors", "plan", "-"] : ["validate-chat-form"],
      {
        signal,
        timeout: 10000,
        killSignal: "SIGKILL",
        maxBuffer: 4 * 1024 * 1024,
        encoding: "utf8",
        windowsHide: true,
      },
      (error, out, err) => {
        if (!error) return resolve(out);
        if (signal?.aborted)
          return reject(new Error(report ? "Report planning cancelled." : "Form cancelled."));
        if (cli && error.code === "ENOENT")
          return reject(new Error("Pinned CLI missing. Rebuild the checkout and regenerate the client config."));
        if (error.code === "ENOENT" || (!report && err.includes("unrecognized subcommand")))
          return reject(
            new Error(
              report
                ? "Install agent-ui-render 0.6.2 or later and put it on PATH."
                : "Build this checkout's CLI and launch the host with target/debug first on PATH.",
            ),
          );
        const reason = plain(err.trim() || error.message, 900);
        reject(new Error(`${report ? "Report planning" : "Form validation"} failed: ${reason}`));
      },
    );
    // A cancelled or failed planner can close the pipe before the write ends.
    child.stdin?.on("error", (error: NodeJS.ErrnoException) => {
      if (error.code !== "EPIPE") reject(error);
    });
    child.stdin?.end(input);
  });
  try {
    return JSON.parse(stdout);
  } catch {
    throw new Error("Planner returned invalid JSON.");
  }
}
