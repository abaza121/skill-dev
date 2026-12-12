import { readdirSync } from "node:fs";
import { isIP } from "node:net";
import { basename, extname } from "node:path";
import { Worker } from "node:worker_threads";
import { hash, readBounded } from "./store.ts";
import type { Source } from "./schema.ts";

export const submissionLimit = 24_000;
const sourceLimit = 12 * 1024 * 1024;
const textLimit = 100_000;

export function safeText(value: string): string {
  return value.normalize("NFKC")
    .replace(/[\p{Cc}\p{Cf}]/gu, (symbol) => symbol === "\n" || symbol === "\t" ? symbol : " ")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/giu, "[email removed]")
    .replace(/(?<!\w)\+?\d[\d .()\-]{8,}\d(?!\w)/gu, (number) => /^\d{4}-\d{2}-\d{2}$/u.test(number) ? number : "[number removed]");
}

export function truncateUtf8(value: string, bytes: number): string {
  if (Buffer.byteLength(value) <= bytes) return value;
  let output = "";
  let size = 0;
  for (const char of value) {
    size += Buffer.byteLength(char);
    if (size > bytes) break;
    output += char;
  }
  return output;
}

export function discoverSources(root: string): string[] {
  return readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isFile() && [".txt", ".md", ".pdf"].includes(extname(entry.name).toLowerCase()))
    .map((entry) => entry.name).sort((a, b) => score(b) - score(a) || a.localeCompare(b)).slice(0, 40);
}

function score(name: string): number { return /(?:cv|resume|résumé|description|advert|vacancy|job|role)/iu.test(name) ? 1 : 0; }

export function userPath(value: string): string {
  const path = value.trim().replaceAll("\\", "/");
  if (/^(?:\.journey|\.git|\.pi)(?:\/|$)/iu.test(path)) throw new Error("Choose a learner-owned file outside private or managed metadata.");
  return path;
}

function pdfPages(data: Buffer): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./pdf-worker.mjs", import.meta.url), { workerData: Uint8Array.from(data), resourceLimits: { maxOldGenerationSizeMb: 160 } });
    const timer = setTimeout(() => {
      reject(new Error("PDF extraction exceeded 15 seconds. Paste the relevant text instead."));
      void worker.terminate();
    }, 15_000);
    worker.once("message", (result: { pages?: string[]; error?: string }) => {
      clearTimeout(timer);
      if (result.pages) resolve(result.pages);
      else reject(new Error(result.error ?? "PDF text extraction failed."));
    });
    worker.once("error", () => {
      clearTimeout(timer);
      reject(new Error("PDF text extraction failed. Paste a text extraction or use a selectable-text PDF."));
    });
    worker.once("exit", (code) => {
      clearTimeout(timer);
      if (code) reject(new Error("The PDF extraction worker stopped. Paste a text extraction instead."));
    });
  });
}

export type ImportedSource = { record: Source; excerpt: string; limited: boolean };

export async function importSource(root: string, choice: { path?: string; text?: string; kind: Source["kind"] }): Promise<ImportedSource> {
  const path = choice.path ? userPath(choice.path) : undefined;
  const bytes = path ? readBounded(root, path, sourceLimit) : Buffer.from(choice.text ?? "");
  if (bytes.length > sourceLimit) throw new Error("The source exceeds the local extraction limit.");
  const extension = path ? extname(path).toLowerCase() : ".txt";
  if (![".txt", ".md", ".pdf"].includes(extension)) throw new Error("Choose text, Markdown, or a selectable-text PDF.");
  const pages = extension === ".pdf" ? await pdfPages(bytes) : undefined;
  let pieces: string[];
  if (pages) pieces = pages.map((page, i) => `page ${i + 1}\n${safeText(page).trim()}`);
  else {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    pieces = text.split(/\r?\n/u).filter((line) => line.trim()).map((line, i) => `text excerpt ${i + 1}\n${safeText(line).trim()}`);
  }
  if (!(pages ?? pieces).some((piece) => piece.trim())) throw new Error("No selectable text was found. Paste a text extraction instead.");
  const labelled = pieces.slice(0, 240).join("\n\n");
  const excerpt = truncateUtf8(labelled, textLimit);
  const spans = [...excerpt.matchAll(/^(page \d+|text excerpt \d+)$/gmu)].map((match) => match[1]);
  const record: Source = { id: `${choice.kind}-${hash(bytes).slice(0, 12)}`, kind: choice.kind, label: path ? basename(path) : "Learner-provided text", hash: hash(bytes), reviewed: true, spans };
  if (path) record.path = path;
  return { record, excerpt, limited: pieces.length > 240 || excerpt !== labelled };
}

export function sourceRequest(document: ImportedSource, approved: string): ImportedSource {
  const excerpt = truncateUtf8(safeText(approved), 16_000);
  const retained = new Set([...excerpt.matchAll(/^(page \d+|text excerpt \d+)$/gmu)].map((match) => match[1]));
  return { ...document, excerpt, limited: document.limited || excerpt !== document.excerpt,
    record: { ...document.record, spans: document.record.spans.filter((span) => retained.has(span)) } };
}

export const officialHosts = ["docs.python.org", "www.python.org", "developer.mozilla.org", "learn.microsoft.com", "nodejs.org", "git-scm.com", "docs.pi.dev",
  "www.typescriptlang.org", "react.dev", "docs.unity.com", "docs.docker.com", "kubernetes.io", "www.postgresql.org", "docs.github.com", "docs.aws.amazon.com",
  "www.oreilly.com", "www.manning.com", "www.packtpub.com", "nostarch.com", "www.pearson.com", "www.wiley.com", "openlibrary.org"];

export function publicWebUrl(input: string): URL {
  const url = new URL(input);
  if (url.href.length > 500 || url.protocol !== "https:" || url.username || url.password || url.port || url.search || url.hash ||
    !url.hostname.includes(".") || url.hostname.endsWith(".") || isIP(url.hostname) || /\.(?:local|localhost|internal|onion|test|invalid|example|arpa)$/iu.test(url.hostname)) {
    throw new Error("Use a public HTTPS page URL without credentials or query parameters.");
  }
  return url;
}

export function publicResource(input: string): URL {
  const url = new URL(input);
  if (url.protocol !== "https:" || url.username || url.password || url.port || url.search || url.hash || !officialHosts.includes(url.hostname)) {
    throw new Error("Enter a public HTTPS documentation URL from a supported official host, without a query string or credentials.");
  }
  return url;
}
