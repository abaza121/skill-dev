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

export function obsidianFixture(title: string, minutes: number[], hours: number, candidate: boolean, resource: string): string {
  const hourValue = (value: number) => Number((value / 60).toFixed(8));
  const source = candidate ? "resume_pdf" : "none";
  const weeks = minutes.map((budget, index) => {
    const theory = Math.floor(budget * 0.2);
    const design = Math.floor(budget * 0.2);
    const review = Math.floor(budget * 0.1);
    const practice = budget - theory - design - review;
    const phase = index % 4 === 0 ? `### ${minutes.length === 24 ? "Month" : "Phase"} ${Math.floor(index / 4) + 1} — Build\n\n` : "";
    return phase + `#### Week ${index + 1} — Build module ${index + 1}\n\n` +
      `- **Objectives:** Demonstrate module ${index + 1} with a representative boundary case.\n` +
      `- **Theory (${hourValue(theory)}h):** Read the module documentation.\n` +
      `- **Practice (${hourValue(practice)}h):** Build the module and record the cases.\n` +
      `- **Design / applied judgment (${hourValue(design)}h):** Compare input handling options.\n` +
      `- **Review (${hourValue(review)}h):** Explain the observed behavior.\n` +
      `- **Deliverable:** Module ${index + 1} and representative test results.\n` +
      `- **Done when:** The module passes its happy path and boundary cases.\n` +
      `- **Resources:** [Python tutorial](${resource}).\n` +
      `- [ ] Save the result.\n`;
  });
  const prompt = ["MY BACKGROUND AND EVIDENCE", "Prior experience is self-reported. Assess mastery through submitted exercises.",
    `Study for ${minutes.length} weeks at ${hours} hours per week. Start Week 1, Lesson 1 now.`, "SYNTHETIC-APPENDIX-B-TUTOR",
    ...minutes.map((_, i) => `Week ${i + 1}. Explain the module boundary and why the shape of data matters. Work through a concrete input example before giving the learner an exercise. Ask the learner to demonstrate both routine and edge cases and preserve the accepted evidence.`),
    ...Array.from({ length: 6 }, () => "Teach a single idea at a time and show how it advances the measureable goal. Explain the relevant trade-offs and wait for evidence from the learner before scoring proficiency against the stated criteria.")].join("\n");
  const frontmatter = ["---", `target_role: ${JSON.stringify(title)}`, `duration_weeks: ${minutes.length}`, `hours_per_week: ${hours}`,
    `total_hours: ${hourValue(minutes.reduce((sum, value) => sum + value, 0))}`, `candidate_sources: ${source}`, "status: planned",
    "aliases:\n  - Job Preparation Curriculum", "tags:\n  - career-preparation", "---"].join("\n");
  return [frontmatter, `# ${title} — ${minutes.length}-Week Job Preparation Curriculum\n`,
    "## 1. Your preparation strategy\n\nPrioritize observable evidence.",
    candidate ? "### Candidate baseline and transferability\n\nThe learner reports experience with typed interfaces.\n\n### Evidence-based gap analysis\n\nConfirm the new module boundary with representative cases." : "",
    `\`\`\`mermaid\npie showData\n    "Practice" : ${hours * 0.5}\n    "Other" : ${hours * 0.5}\n\`\`\``,
    `## 2. ${minutes.length}-week learning roadmap\n\n\`\`\`mermaid\nflowchart LR\n    basics --> exercise\n\`\`\`\n`, weeks.join("\n"),
    "## 3. Main portfolio project: Learning API\n\n```mermaid\nflowchart TD\n    input --> validated\n    validated --> output\n```",
    "## 4. Certification strategy\n\nPrioritise reproducible work samples.", "## 5. Essential learning resources\n\nRead official documentation during theory.",
    `## 6. Prepare for the ${title} interview\n\nExplain your choices and trade-offs.`,
    "## 7. Track your progress\n\nRecord accepted evidence and open questions.",
    "## 8. Where I would focus your effort\n\nCandidate-specific priority is validating inputs.",
    "## Appendix A — Books and reading companion\n\n### My top 3 books\n\nUse the reading plan and free sources. List verification limitations.",
    `## Appendix B — Copy-ready AI tutor master prompt\n\n\`\`\`\`text\n${prompt}\n\`\`\`\``,
    "## Appendix C — Research notes, sources and assumptions\n\nRecord local sources and any inaccessible references.",
    candidate ? "### Candidate source ledger\n\nApplicant evidence is self-reported." : "",
  ].filter(Boolean).join("\n\n");
}
