import { initialState, plan } from "../src/domain.ts";
import type { Baseline, Curriculum, Goal } from "../src/schema.ts";

export const goal: Goal = { kind: "project", title: "Build a small learning API", background: "", preferences: "", start: "2026-12-07", hours: 10, duration: 3, unit: "weeks" };
export const profile: Baseline = {
  skills: [
    { id: "python", label: "Python", aliases: [], definition: "Implement and test Python programs", domain: "Programming" },
    { id: "api", label: "HTTP API", aliases: [], definition: "Maintain an HTTP interface", domain: "Engineering" },
  ],
  edges: [{ from: "python", to: "api", kind: "prerequisite", basis: "The API exercise is implemented in Python." }],
  claims: [{ skillId: "python", level: 3, note: "Learner report" }],
  requirements: [{ id: "req", skillId: "python", description: "Implement a small module", depth: 3, priority: "required", basis: "Project goal" }],
  adjustments: [],
};
export const work: Curriculum = {
  objectives: [
    { id: "python-module", skillId: "python", requirements: ["req"], action: "Implement a small module", depth: 3, criteria: "Pass the example cases" },
    { id: "http-service", skillId: "api", requirements: [], action: "Implement an HTTP endpoint", depth: 3, criteria: "Respond to valid inputs" },
  ],
  activities: [
    { id: "exercise", title: "Build the module", objectives: ["python-module"], predecessors: [], minutes: 50, output: "Module and tests", rubric: [{ id: "tests", description: "Pass representative tests" }], resources: [] },
    { id: "service", title: "Build the API", objectives: ["http-service"], predecessors: [], minutes: 70, output: "Working endpoint", rubric: [{ id: "response", description: "Return the expected response" }], resources: [] },
  ],
};
export const fixture = () => initialState(goal, profile, [], plan(goal, profile, work, []));
