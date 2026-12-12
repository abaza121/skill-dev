import { activePlan, gaps, progress, skillEvidence } from "./domain.ts";
import type { Activity, Attempt, Baseline, Lesson, Plan, State } from "./schema.ts";
import { publicWebUrl, safeText } from "./sources.ts";
import { exists, hash, message, readBounded, Store, writeAtomic } from "./store.ts";

const progressFile = ".journey/projections.json";
const fileLimit = 4 * 1024 * 1024;
const line = (input: string) => safeText(input).replace(/\s+/gu, " ").trim();
const escape = (input: string) => line(input).replace(/[\\`*_[\]<>!&|#]/gu, "\\$&");
const title = (input: string) => `# ${escape(input)}\n\n`;
const bullets = (values: string[], empty = "None.") => values.length ? values.map((value) => `- ${value}`).join("\n") : empty;

export function renderProgress(state: State): string {
  const version = activePlan(state);
  const totals = progress(state);
  const pressure = Math.max(totals.remaining - totals.remainingCapacity, 0);
  return `Plan v${version.version} · ${line(state.goal.title)}\n` +
    `Completed ${totals.done}/${totals.count} active activities (${totals.doneMinutes}/${totals.plannedMinutes} estimated minutes). Skipped ${totals.skipped}.\n` +
    `Accepted skill coverage ${totals.coverage}/${totals.target}. Unknown ${totals.unknown}. Claimed only ${totals.claimedOnly}.\n` +
    `Logged study ${totals.logged} min across plan versions. Active plan capacity ${version.capacity} min.\n` +
    `Remaining estimated effort ${totals.remaining} min. Remaining calendar capacity ${totals.remainingCapacity} min (prorated from today). ` +
    (pressure ? `Estimated shortfall ${pressure} min.\n` : "\n") +
    `Current ${state.current ?? "none"}. Next ${totals.next?.title ? line(totals.next.title) : "no ready activity"}.`;
}

export function renderPath(plan: Plan, checks: State["resources"] = []): string {
  const objectives = new Map(plan.objectives.map((item) => [item.id, item]));
  const checkedUrls = new Set(checks.filter((item) => item.accessible).map((item) => item.url));
  const calendar = plan.weeks.map((week) => {
    const entries = plan.schedule.filter((item) => item.week === week.number).map(({ activityId }) => plan.activities.find((item) => item.id === activityId)!);
    const tasks = entries.map((item) => {
      const after = item.predecessors.length ? ` · after ${item.predecessors.join(", ")}` : "";
      const targets = item.objectives.map((id) => objectives.get(id)).filter((target) => target !== undefined);
      const outcomes = targets.map((target) => `  - Outcome · ${escape(target.action)} (level ${target.depth}) · ${escape(target.criteria)}`);
      const criteria = item.rubric.map((criterion) => `  - Check · ${escape(criterion.description)}`);
      const resources = item.resources.map((resource) => {
        const url = resource.url && checkedUrls.has(resource.url) ? publicWebUrl(resource.url) : undefined;
        return url ? `  - Checked resource · ${escape(resource.title)} · <${url.href}>` :
          `  - Suggested resource · ${escape(resource.title)} (unverified)`;
      });
      return [`- ${escape(item.title)} (${item.minutes} min) → ${escape(item.output)}${after}`, ...outcomes, ...criteria, ...resources].join("\n");
    });
    return `### Week ${week.number} · ${week.start} to ${week.end} (end exclusive)\n\n${week.minutes} min available.\n\n${tasks.join("\n") || "No activities scheduled."}`;
  });
  return `Plan v${plan.version} · ${plan.start} to ${plan.end} (end exclusive) · ${plan.weeks.length} weekly buckets · ${plan.capacity} min\n\n` +
    `${calendar.join("\n\n")}\n\n## Completed work carried forward\n\n${bullets(plan.carried)}\n\n## Unscheduled work\n\n` +
    bullets(plan.omissions.map((item) => `${item.subject} · ${escape(item.reason)}`));
}

export function renderBaseline(profile: Baseline, assessed: Map<string, number>, kind: "profile" | "gaps" | "graph"): string {
  const names = new Map(profile.skills.map((item) => [item.id, escape(item.label)]));
  if (kind === "profile") return bullets(profile.skills.map((skill) => {
    const claim = profile.claims.find((item) => item.skillId === skill.id);
    return `${names.get(skill.id)} · claimed ${claim?.level ?? "unknown"} · assessed ${assessed.get(skill.id) ?? "unknown"}${claim ? ` · ${escape(claim.note)}` : ""}`;
  }), "No skills yet.");
  if (kind === "graph") return `## Skills\n\n${bullets(profile.skills.map((item) => `${names.get(item.id)} (${item.id}) · ${escape(item.definition)}`))}\n\n## Relationships\n\n` +
    bullets(profile.edges.map((item) => `${names.get(item.from)} → ${names.get(item.to)} · ${item.kind} · ${escape(item.basis)}`));
  return bullets(gaps(profile, assessed).map((item) => `${item.requirement.id} · ${escape(item.requirement.description)} · ${item.status} · target ${item.requirement.depth}, claimed ${item.claimed ?? "unknown"}, assessed ${item.observed ?? "unknown"} · importance ${item.weight}, prerequisite dependents ${item.dependents}, deficit ${item.deficit}`));
}

export function renderAssessment(attempt: Attempt): string {
  return `Activity ${attempt.activityId} in plan v${attempt.planVersion} · ${attempt.execution} · assistance ${attempt.assistance}\n\n` +
    bullets(attempt.assessment.outcomes.map((item) => `${item.criterionId} · ${item.met ? "met" : "needs work"} · ${escape(item.reason)}`)) +
    `\n\n${escape(attempt.assessment.feedback)}`;
}

export function renderLesson(activity: Activity, lesson: Lesson): string {
  return [title(activity.title).trimEnd(), `**Estimated time** · ${activity.minutes} min`,
    `## Outcome\n\n${safeText(lesson.outcome).trim()}`, `## Lesson\n\n${safeText(lesson.explanation).trim()}`,
    `## Worked example\n\n${safeText(lesson.example).trim()}`, `## Practice\n\n${safeText(lesson.exercise).trim()}`,
    `## Check your work\n\n${lesson.checklist.map((item) => `- [ ] ${escape(item)}`).join("\n")}`,
  ].join("\n\n");
}

function reports(state: State): Map<string, string> {
  const version = activePlan(state);
  const assessed = skillEvidence(state, state.baseline, version);
  const content = new Map([
    ["learning/README.md", title(state.goal.title) + (state.obsidian ? "[Obsidian note](obsidian.md) · " : "") +
      "[Curriculum](curriculum.md) · [Skills](skills.md) · [Gaps](gaps.md) · [Progress](progress.md)\n\n" + escape(renderProgress(state))],
    ["learning/profile.md", title("Learner profile") + renderBaseline(state.baseline, assessed, "profile")],
    ["learning/skills.md", title("Skill graph") + renderBaseline(state.baseline, assessed, "graph")],
    ["learning/gaps.md", title("Learning gaps") + renderBaseline(state.baseline, assessed, "gaps")],
    ["learning/curriculum.md", title("Curriculum") + renderPath(version, state.resources)],
    ["learning/progress.md", title("Progress") + renderProgress(state).split("\n").map(escape).join("\n\n")],
  ]);
  if (state.obsidian) content.set("learning/obsidian.md", state.obsidian.markdown);
  for (const item of state.lessons) {
    const activity = state.plans.find((plan) => plan.version === item.version)?.activities.find((activity) => activity.id === item.activityId);
    if (!activity) continue;
    content.set(`learning/lessons/v${item.version}-${item.activityId}.md`, renderLesson(activity, item.lesson));
  }
  for (const attempt of state.attempts) content.set(`learning/assessments/${attempt.id}.md`, title("Assessment") + renderAssessment(attempt));
  if (state.resources.length) content.set("learning/resources/README.md", title("Resource checks") + bullets(state.resources.map((item) => {
    const target = publicWebUrl(item.url);
    return `${escape(item.topic)} · ${item.accessible ? "reachable" : "could not verify"} · ${item.at.slice(0, 10)} · <${target.href}>`;
  })));
  return content;
}

type OwnedFile = { path: string; hash: string };

function readOwnership(root: string): { revision: number; files: OwnedFile[] } {
  if (!exists(root, progressFile)) return { revision: 0, files: [] };
  const value = JSON.parse(readBounded(root, progressFile, fileLimit).toString("utf8")) as { revision?: unknown; files?: unknown };
  if (!Number.isSafeInteger(value.revision) || !Array.isArray(value.files) || !value.files.every((item) => typeof item?.path === "string" && /^[a-f0-9]{64}$/u.test(item.hash))) {
    throw new Error("Projection index is unreadable. Keep a backup and export to a new directory.");
  }
  return value as { revision: number; files: OwnedFile[] };
}

export function projectReports(store: Store, destination = "learning", replacements: Map<string, string> = new Map()): { collisions: Map<string, string>; issues: string[] } {
  if (!/^(?!notes$|projects$)[a-zA-Z0-9][a-zA-Z0-9_-]{0,50}$/iu.test(destination)) throw new Error("Choose a simple report directory outside learner-owned notes and projects.");
  return store.locked(() => {
    const state = store.read();
    const ownership = readOwnership(store.root);
    const owned = new Map(ownership.files.map((item) => [item.path, item.hash]));
    const collisions = new Map<string, string>();
    const issues: string[] = [];
    for (const [original, body] of reports(state)) {
      const path = destination + original.slice("learning".length);
      const output = `${body}\n`;
      const next = hash(output);
      try {
        const previous = exists(store.root, path) ? hash(readBounded(store.root, path, fileLimit)) : null;
        if (previous !== null && (!owned.has(path) || previous !== next) && previous !== owned.get(path) && previous !== replacements.get(path)) {
          collisions.set(path, previous);
          continue;
        }
        if (previous !== next) {
          writeAtomic(store.root, path, output, previous);
        }
        owned.set(path, next);
      } catch (error) { issues.push(`${path} · ${message(error)}`); }
    }
    writeAtomic(store.root, progressFile, JSON.stringify({ revision: collisions.size || issues.length ? ownership.revision : state.revision,
      files: [...owned].map(([path, digest]) => ({ path, hash: digest })) }));
    return { collisions, issues };
  });
}

export function projectionRevision(root: string): number { return readOwnership(root).revision; }
