import assert from "node:assert/strict";
import test from "node:test";
import { calendar } from "../src/domain.ts";
import { readObsidian } from "../src/obsidian.ts";
import { goal, obsidianFixture } from "./fixture.ts";

const source = "https://docs.python.org/3/tutorial/";

test("weekly allocations accept alternate units and preserve a valid split", () => {
  const note = obsidianFixture(goal.title, [600, 600, 600], 10, false, source)
    .replace("- **Theory (2h):**", "- Theory (90 minutes):")
    .replace("- **Practice (5h):**", "- **Practice (5 hours 30 min)**:")
    .replace("- **Design / applied judgment (2h):**", "- **Design / applied judgement (2 hrs):**")
    .replace("- **Review (1h):**", "* **Review (1 h):**");

  const result = readObsidian(note, goal, false);
  assert.match(result.weeks[0].text, /- \*\*Theory \(1\.5h\):\*\* Read the module documentation\./u);
  assert.match(result.weeks[0].text, /- \*\*Practice \(5\.5h\):\*\* Build the module/u);
  assert.match(result.weeks[0].text, /- \*\*Design \/ applied judgment \(2h\):\*\*/u);
  assert.ok(result.note.includes(result.weeks[0].text));
});

test("weekly allocations are corrected to the calendar budget, including a partial week", () => {
  const month = { ...goal, start: "2024-01-31", duration: 1, unit: "months" as const };
  const minutes = calendar(month).weeks.map((week) => week.minutes);
  const note = obsidianFixture(goal.title, minutes, 10, false, source)
    .replace("- **Theory (2h):**", "- **Theory:**")
    .replaceAll(/- \*\*Practice \([\d.]+h\):\*\*/gu, "- **Practice (6h):**");

  const result = readObsidian(note, month, false);
  assert.match(result.weeks[0].text, /- \*\*Theory \(2h\):\*\* Read the module documentation\./u);
  assert.match(result.weeks[0].text, /- \*\*Practice \(5h\):\*\* Build the module/u);
  const partial = result.weeks.at(-1);
  assert.equal(partial?.minutes, 85);
  const hours = [...(partial?.text ?? "").matchAll(/\(([\d.]+)h\):\*\*/gu)].map((match) => Number(match[1]));
  assert.equal(hours.length, 4);
  assert.ok(Math.abs(hours.reduce((total, value) => total + value, 0) * 60 - 85) < 0.00001);
  assert.ok(result.note.includes(partial?.text ?? "missing week"));
});

test("weekly allocation feedback identifies missing and repeated categories", () => {
  const note = obsidianFixture(goal.title, [600, 600, 600], 10, false, source)
    .replace("- **Review (1h):**", "- **Theory (1h):**");
  assert.throws(() => readObsidian(note, goal, false), /Week 1.*missing Review.*duplicate Theory/u);
});
