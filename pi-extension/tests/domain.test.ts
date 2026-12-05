import assert from "node:assert/strict";
import test from "node:test";
import { calendar, gaps, plan, progress, replan, validateBaseline } from "../src/domain.ts";
import { fixture, goal, profile, work } from "./fixture.ts";

test("calendar months use real dates and partially funded weeks", () => {
  const months = calendar({ ...goal, start: "2024-01-31", duration: 1, unit: "months" });
  assert.equal(months.end, "2024-02-29");
  assert.equal(months.weeks.at(-1)?.minutes, 85);
  assert.equal(calendar({ ...goal, duration: 24 }).weeks.length, 24);
  assert.notEqual(calendar({ ...goal, duration: 6, unit: "months" }).weeks.length, 24);
  assert.throws(() => calendar({ ...goal, start: "2025-02-29" }), /date/i);
});

test("graph validates hard prerequisites and keeps unknown and claims apart", () => {
  assert.equal(gaps(profile, [])[0]?.status, "unknown");
  assert.equal(gaps(profile, [])[0]?.claimed, 3);
  assert.throws(() => validateBaseline({
    ...profile,
    edges: [...profile.edges, { from: "api", to: "python", kind: "prerequisite", basis: "fixture" }],
  }, []), /cycle/i);
  const result = plan(goal, profile, work, []);
  assert.deepEqual(result.schedule.map((item) => item.activityId), ["exercise", "service"]);
  assert.equal(progress(fixture()).next?.id, "exercise");
});

test("over-capacity work is explained and progress does not upgrade a claim", () => {
  const result = plan({ ...goal, hours: 0.5 }, profile, work, []);
  assert.equal(result.schedule.length, 0);
  assert.ok(result.omissions.some((item) => item.subject === "service"));
  const state = fixture();
  state.progress.push({ activityId: "exercise", status: "completed", version: 1, quality: "self-reported" });
  assert.equal(progress(state).done, 1);
  assert.equal(progress(state).coverage, 0);
});

test("replan archives changed criteria while retaining evidence and history", () => {
  const state = fixture();
  state.attempts.push({ id: "accepted", activityId: "exercise", planVersion: 1, submissionHash: "a".repeat(64),
    assistance: "none", at: "2026-12-07T12:00:00Z", execution: "read", assessment: {
      outcomes: [{ criterionId: "tests", met: true, reason: "Described the representative test" }],
      observed: [{ objectiveId: "python-module", level: 3 }], feedback: "Meets the original criterion",
    } });
  assert.equal(progress(state).coverage, 1);
  const next = structuredClone(work);
  next.activities[0].rubric[0].description = "Explain failure modes independently";
  const revised = replan(state, { ...goal, hours: 5 }, profile, next);
  assert.equal(revised.plans.length, 2);
  assert.ok(revised.plans[1].activities.some((item) => item.id === "exercise-v2"));
  assert.deepEqual(revised.attempts, state.attempts);
  assert.equal(progress(revised).coverage, 0);
});
