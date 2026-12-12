import { lookup } from "node:dns";
import { BlockList } from "node:net";
import { isJsonRpcNotification, isJsonRpcRequest, LATEST_PROTOCOL_VERSION, McpClient, StreamableHttpTransport } from "@earendil-works/pi-mcp";
import undici, { type Response as UndiciResponse } from "undici";
import { publicWebUrl, safeText, truncateUtf8 } from "./sources.ts";

const restricted = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3],
] as const) restricted.addSubnet(address, prefix);
for (const [address, prefix] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) {
  restricted.addSubnet(address, prefix, "ipv6");
}
const globalIPv6 = new BlockList();
globalIPv6.addSubnet("2000::", 3, "ipv6");

function publicAddress(address: string, family: number): boolean {
  if (family === 4) return !restricted.check(address);
  return family === 6 && globalIPv6.check(address, "ipv6") && !restricted.check(address, "ipv6");
}

export async function readWebPage(response: Response | UndiciResponse): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  let text = "";
  let remaining = 512_000;
  const decoder = new TextDecoder();
  try {
    while (remaining > 0) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value.subarray(0, remaining), { stream: true });
      remaining -= value.length;
    }
    return text + decoder.decode();
  } finally { await reader.cancel().catch(() => {}); }
}

function relevantExcerpt(html: string, focus: string): string | undefined {
  const main = /<(main|article)\b[^>]*>([\s\S]*?)(?:<\/\1>|$)/iu.exec(html)?.[2] ?? html;
  const blocks = main.replace(/<(script|style|header|nav|footer|aside|svg)\b[^>]*>[\s\S]*?<\/\1>/giu, " ")
    .replace(/<\/(?:h[1-6]|p|li|div|pre|tr|section)>/giu, "\n").replace(/<[^>]*>/gu, " ")
    .replace(/&(?:nbsp|#160);/giu, " ").replace(/&amp;/giu, "&").split(/\r?\n/u)
    .map((line) => safeText(line).replace(/\s+/gu, " ").trim()).filter(Boolean);
  if (blocks.join(" ").length < 80) return;
  const terms = [...new Set(focus.toLowerCase().match(/[\p{L}\p{N}+#.-]{3,}/gu) ?? [])];
  const useful = blocks.slice(1).filter((line) => line.length >= 48)
    .map((line, index) => ({ line, index, score: terms.filter((term) => line.toLowerCase().includes(term)).length }))
    .sort((a, b) => b.score - a.score || a.index - b.index).slice(0, 6).sort((a, b) => a.index - b.index);
  return truncateUtf8([blocks[0], ...(useful.length ? useful.map(({ line }) => truncateUtf8(line, 700)) : blocks.slice(1))].join("\n\n"), 4_000);
}

const webfetch = {
  name: "webfetch",
  description: "Read a public HTTPS page and extract text relevant to a public research topic.",
  inputSchema: { type: "object", properties: { url: { type: "string", maxLength: 500 }, focus: { type: "string", maxLength: 200 } },
    required: ["url", "focus"], additionalProperties: false },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
};

export async function fetchWebEvidence(pages: { url: string; focus: string }[], signal: AbortSignal): Promise<(string | undefined)[]> {
  if (!pages.length) return [];
  signal.throwIfAborted();
  const dispatcher = new undici.Agent({ connect: { lookup(hostname, options, callback) {
    // Filter the very addresses handed to the socket, so it cannot do a second unchecked lookup.
    lookup(hostname, { all: true, family: options.family }, (error, addresses) => {
      if (error || !addresses.length || addresses.some(({ address, family }) => !publicAddress(address, family))) {
        callback(error ?? new Error("The host does not resolve exclusively to public addresses."), "", 0);
      } else if (options.all) callback(null, addresses);
      else callback(null, addresses[0].address, addresses[0].family);
    });
  } } });
  // Use MCP's Streamable HTTP framing in process. This research tool does not need a listening port.
  const transport = new StreamableHttpTransport({ url: "https://journey-webfetch.invalid/mcp", openGetStream: false, fetch: async (input, init) => {
    const request = new Request(input, init);
    if (request.method !== "POST") return new Response(null, { status: 405 });
    const message: unknown = await request.json();
    if (isJsonRpcNotification(message)) return new Response(null, { status: 202 });
    if (!isJsonRpcRequest(message)) return new Response(null, { status: 400 });
    const result = (output: unknown) => Response.json({ jsonrpc: "2.0", id: message.id, result: output });
    if (message.method === "initialize") {
      return result({ protocolVersion: LATEST_PROTOCOL_VERSION, capabilities: { tools: {} }, serverInfo: { name: "journey-webfetch", version: "1.0.0" } });
    }
    if (message.method === "tools/list") return result({ tools: [webfetch] });
    if (message.method !== "tools/call") {
      return Response.json({ jsonrpc: "2.0", id: message.id, error: { code: -32601, message: "Unknown method" } });
    }

    const params = message.params as { name?: unknown; arguments?: { url?: unknown; focus?: unknown } } | undefined;
    const { url, focus } = params?.arguments ?? {};
    try {
      if (params?.name !== webfetch.name || typeof url !== "string" || typeof focus !== "string" || focus.length > 200 ||
        Object.keys(params.arguments ?? {}).length !== 2) throw new Error("Invalid fetch arguments");
      const options = { dispatcher, redirect: "error" as const, signal: AbortSignal.any([signal, request.signal]),
        headers: { Accept: "text/html, text/plain, text/markdown" } };
      const response = await undici.fetch(publicWebUrl(url), options);
      if (!response.ok || !/^text\/(?:html|plain|markdown)\b/iu.test(response.headers.get("content-type") ?? "")) {
        await response.body?.cancel();
        throw new Error("Page unavailable");
      }
      const excerpt = relevantExcerpt(await readWebPage(response), focus);
      if (excerpt) return result({ content: [{ type: "text", text: excerpt }] });
    } catch { /* A failed page is recorded as unverified. */ }
    return result({ isError: true, content: [{ type: "text", text: "No readable public page was returned." }] });
  } });
  const client = new McpClient({ name: "pi-journey", version: "0.1.0", requestTimeoutMs: 8_000 });
  try {
    await client.connect(transport);
    return await Promise.all(pages.map(async ({ url, focus }) => {
      try {
        const result = await client.callTool(webfetch.name, { url, focus }, { signal });
        const content = result.content?.find((item) => item.type === "text");
        return result.isError || content?.type !== "text" ? undefined : content.text;
      } catch {
        signal.throwIfAborted();
        return undefined;
      }
    }));
  } finally {
    try { await client.close(); }
    finally { await dispatcher.destroy(); }
  }
}
