// One local process per card. This pipe is a trusted Bot interface, not a
// Discord webhook. Never echo requests, draft contents, or validator errors.
import { createForm } from "./form.ts";

const limit = 96 * 1024;
async function* lines() {
  let pending = Buffer.alloc(0);
  for await (const chunk of process.stdin) {
    let start = 0;
    for (;;) {
      const newline = chunk.indexOf(10, start);
      const end = newline === -1 ? chunk.length : newline;
      if (pending.length + end - start > limit) throw new Error("Frame too large");
      pending = Buffer.concat([pending, chunk.subarray(start, end)]);
      if (newline === -1) break;
      yield pending.toString("utf8");
      pending = Buffer.alloc(0);
      start = newline + 1;
    }
  }
  if (pending.length) throw new Error("Truncated frame");
}

let session: Awaited<ReturnType<typeof createForm>> | undefined;
try {
  for await (const line of lines()) {
    try {
      const request = JSON.parse(line);
      if (!session && request.op === "open") {
        session = await createForm(request.form, request.policy);
        console.log(JSON.stringify({ message: session.message }));
      } else if (session && request.op === "interaction") {
        console.log(JSON.stringify(session.handle(request.context, request.event)));
      } else {
        console.log('{"error":"Unexpected operation"}');
      }
    } catch {
      console.log('{"error":"Rejected request"}');
    }
  }
} catch {
  console.log('{"error":"Invalid frame"}');
  process.exitCode = 1;
} finally {
  session?.close();
}
