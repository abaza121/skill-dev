import { parentPort, workerData } from "node:worker_threads";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

let task;
try {
  const installed = dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));
  task = getDocument({ data: workerData, useSystemFonts: false, stopAtErrors: true,
    standardFontDataUrl: join(installed, "standard_fonts") + "/", cMapUrl: join(installed, "cmaps") + "/", cMapPacked: true,
    useWasm: false, disableFontFace: true, useWorkerFetch: false });
  const document = await task.promise;
  if (document.numPages > 40) throw new Error("Only PDFs of up to 40 pages are supported. Paste a relevant excerpt instead.");
  const pages = [];
  let remaining = 100_000;
  for (let number = 1; number <= document.numPages && remaining > 0; number++) {
    const page = await document.getPage(number);
    const content = await page.getTextContent();
    const text = content.items.map((item) => typeof item.str === "string" ? item.str + (item.hasEOL ? "\n" : " ") : "").join("").trim();
    const excerpt = text.slice(0, remaining);
    pages.push(excerpt);
    remaining -= excerpt.length;
    page.cleanup();
  }
  parentPort.postMessage({ pages });
} catch (error) {
  const message = error?.name === "PasswordException" ? "The PDF is encrypted. Paste an accessible copy's text." :
    error?.message?.startsWith("Only PDFs") ? error.message : "The PDF could not be parsed locally. Paste its text or choose another file.";
  parentPort.postMessage({ error: message });
} finally {
  await task?.destroy().catch(() => {});
}
