import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { projectReports, projectionRevision } from "../src/report.ts";
import { discoverSources, importSource, publicResource, sourceRequest, truncateUtf8 } from "../src/sources.ts";
import { Store } from "../src/store.ts";
import { fixture } from "./fixture.ts";

function temporary(t: { after: (fn: () => void) => void }): string {
  const root = mkdtempSync(join(tmpdir(), "pi-journey-files-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function pdf(text: string): string {
  const stream = text ? `BT /F1 12 Tf 40 50 Td (${text}) Tj ET` : "";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let document = "%PDF-1.4\n";
  const rows = ["0000000000 65535 f \n"];
  for (const [i, object] of objects.entries()) {
    rows.push(`${String(document.length).padStart(10, "0")} 00000 n \n`);
    document += `${i + 1} 0 obj\n${object}\nendobj\n`;
  }
  return `${document}xref\n0 ${rows.length}\n${rows.join("")}trailer\n<< /Size ${rows.length} /Root 1 0 R >>\nstartxref\n${document.length}\n%%EOF\n`;
}

test("PDF worker extracts selectable text, supports fallback, and preserves source bytes", async (t) => {
  const root = temporary(t);
  const original = pdf("A synthetic curriculum source");
  writeFileSync(join(root, "CV.pdf"), original);
  writeFileSync(join(root, "job.md"), "Deploy an API\nlearner@example.net");
  mkdirSync(join(root, "nested"));
  writeFileSync(join(root, "nested", "private.md"), "Unselected");
  assert.deepEqual(discoverSources(root), ["CV.pdf", "job.md"]);
  const source = await importSource(root, { kind: "candidate", path: "CV.pdf" });
  assert.match(source.excerpt, /A synthetic curriculum source/);
  assert.deepEqual(source.record.spans, ["page 1"]);
  assert.equal(readFileSync(join(root, "CV.pdf"), "utf8"), original);
  const advert = await importSource(root, { kind: "goal", path: "job.md" });
  assert.doesNotMatch(advert.excerpt, /learner@example.net/);
  assert.deepEqual(sourceRequest(advert, "text excerpt 1\nDeploy an API").record.spans, ["text excerpt 1"]);
  writeFileSync(join(root, "empty.pdf"), pdf(""));
  await assert.rejects(importSource(root, { kind: "candidate", path: "empty.pdf" }), /selectable text/);
  assert.throws(() => publicResource("https://localhost/"), /public HTTPS/);
  assert.equal(truncateUtf8("abc😀", 6), "abc");
});

test("reports preserve edited output and allow explicit replacements only", (t) => {
  const root = temporary(t);
  const store = new Store(root);
  store.initialize(fixture());
  const output = join(root, "learning", "curriculum.md");
  assert.equal(projectReports(store).collisions.size, 0);
  writeFileSync(output, "User-edited file");
  store.commit(1, "Test a new revision", (state) => { state.goal.preferences = "Practice"; });
  const result = projectReports(store);
  assert.deepEqual([...result.collisions.keys()], ["learning/curriculum.md"]);
  assert.equal(readFileSync(output, "utf8"), "User-edited file");
  assert.equal(projectionRevision(root), 1);
  assert.equal(projectReports(store, "learning", result.collisions).collisions.size, 0);
  assert.match(readFileSync(output, "utf8"), /Week 1/);
  assert.equal(projectionRevision(root), 2);
});
