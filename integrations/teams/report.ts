// Consume only the output of the trusted Rust renderer. The caller, not the
// report payload, controls publication, URLs, retention and access policy.
type Summary = { type: "RichTextBlock"; id?: string; inlines: { type: "TextRun"; text: string }[] };
export type Envelope = {
  attachment: {
    contentType: "application/vnd.microsoft.card.adaptive";
    content: { type: "AdaptiveCard"; version: "1.5"; body: (Summary | { type: "Table"; rows: object[] })[] };
  };
  files: { slot: string; filename: string; content_type: "image/png"; base64: string }[];
};

// Never fetch, accept redirects or put untrusted URLs in the original card.
// A missing slot stays a text summary. A malformed mapping fails as a whole.
export function attachImages(report: Envelope, origin: string, urls: ReadonlyMap<string, string>) {
  const host = new URL(origin);
  if (host.protocol !== "https:" || host.origin !== origin) throw new Error("Expected an approved HTTPS origin");
  const pending = new Map(urls);
  const body = report.attachment.content.body.map((item) => {
    if (item.type !== "RichTextBlock" || !item.id || !pending.has(item.id)) return item;
    const slot = item.id;
    const raw = pending.get(slot);
    if (typeof raw !== "string" || raw.length > 2048 || !raw.startsWith(`${origin}/`) ||
        /[\s\\#\p{Cc}\p{Cf}]/u.test(raw) || !report.files.some((file) => file.slot === slot)) {
      throw new Error("Invalid Teams image mapping");
    }
    const url = new URL(raw);
    if (url.origin !== origin || url.href !== raw || url.username || url.password || url.pathname === "/") {
      throw new Error("Invalid Teams image URL");
    }
    pending.delete(slot);
    return { type: "Image", size: "stretch", url: raw, altText: item.inlines[0].text };
  });
  if (pending.size) throw new Error("Unknown Teams image slot");
  const attachment = { ...report.attachment, content: { ...report.attachment.content, body } };
  if (Buffer.byteLength(JSON.stringify(attachment)) > 24 * 1024) throw new Error("Teams card too large");
  return attachment;
}
