import { randomUUID } from "node:crypto";
import { baselineSchema, curriculumSchema, decode, goalSchema, stateSchema } from "./schema.ts";
import type { Activity, Assessment, Attempt, Baseline, Curriculum, Goal, Plan, Source, State } from "./schema.ts";

const day = 86_400_000;
const importance = { required: 3, preferred: 2, optional: 1 };

export const initialConcepts = [
  { id: "python", label: "Python", aliases: ["Python 3"], definition: "Implement and test Python programs.", domain: "Programming" },
  { id: "version-control", label: "Version control", aliases: ["Git"], definition: "Record and review source changes.", domain: "Engineering" },
  { id: "testing", label: "Testing", aliases: ["Automated testing"], definition: "Check expected behavior against repeatable criteria.", domain: "Engineering" },
];

const dateString = (value: number) => new Date(value).toISOString().slice(0, 10);

export function localDate(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const dayOfMonth = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${dayOfMonth}`;
}

export function calendar(input: Goal): Pick<Plan, "start" | "end" | "weeks" | "capacity"> {
  const goal = decode(goalSchema, input, "Goal");
  const start = Date.parse(`${goal.start}T00:00:00Z`);
  if (!Number.isFinite(start) || dateString(start) !== goal.start || !/^[1-9]/.test(goal.start)) {
    throw new Error("Use a valid date in YYYY-MM-DD format.");
  }
  if (goal.unit === "months" && goal.duration > 36) throw new Error("Choose up to 36 calendar months.");
  let end = start + goal.duration * 7 * day;
  if (goal.unit === "months") {
    const base = new Date(start);
    const month = base.getUTCMonth() + goal.duration;
    const lastDay = new Date(Date.UTC(base.getUTCFullYear(), month + 1, 0)).getUTCDate();
    end = Date.UTC(base.getUTCFullYear(), month, Math.min(base.getUTCDate(), lastDay));
  }
  if (new Date(end).getUTCFullYear() > 9999) throw new Error("The end date exceeds year 9999.");
  const weekly = Math.floor(goal.hours * 60);
  const weeks: Plan["weeks"] = [];
  for (let from = start; from < end; from += 7 * day) {
    const until = Math.min(end, from + 7 * day);
    weeks.push({ number: weeks.length + 1, start: dateString(from), end: dateString(until), minutes: Math.floor(weekly * (until - from) / (7 * day)) });
  }
  return { start: goal.start, end: dateString(end), weeks, capacity: weeks.reduce((total, week) => total + week.minutes, 0) };
}

function index<T>(items: T[], key: (item: T) => string, label: string): Map<string, T> {
  const result = new Map(items.map((item) => [key(item), item]));
  if (result.size !== items.length) throw new Error(`Duplicate ${label}.`);
  return result;
}

function verifyDag(nodes: string[], predecessors: (id: string) => string[], label: string): void {
  const visited = new Set<string>();
  const visiting = new Set<string>();
  function visit(id: string) {
    if (visiting.has(id)) throw new Error(`${label} cycle at ${id}.`);
    if (visited.has(id)) return;
    visiting.add(id);
    for (const parent of predecessors(id)) visit(parent);
    visiting.delete(id);
    visited.add(id);
  }
  for (const id of nodes) visit(id);
}

export function validateBaseline(input: Baseline, sources: Source[]): Baseline {
  const profile = decode(baselineSchema, input, "Profile");
  const skills = index(profile.skills, (skill) => skill.id, "skill ID");
  const requirements = index(profile.requirements, (requirement) => requirement.id, "requirement ID");
  const sourceIndex = index(sources, (source) => source.id, "source ID");
  for (const item of [...profile.requirements, ...profile.claims]) {
    if (!skills.has(item.skillId)) throw new Error(`Unknown skill ${item.skillId}.`);
    if (item.origin) {
      const source = sourceIndex.get(item.origin.sourceId);
      const kind = "priority" in item ? "goal" : "candidate";
      if (!source?.reviewed || source.kind !== kind || !source.spans.includes(item.origin.span)) {
        throw new Error(`Invalid ${kind} source span for ${item.skillId}.`);
      }
    }
  }
  index(profile.claims, (claim) => claim.skillId, "skill claim");
  index(profile.adjustments, (item) => item.requirementId, "gap adjustment");
  for (const item of profile.adjustments) if (!requirements.has(item.requirementId)) throw new Error("Unknown requirement in gap adjustment.");
  const aliases = new Map<string, string>();
  for (const skill of profile.skills) {
    for (const name of [skill.id, skill.label, ...skill.aliases]) {
      const normalized = name.normalize("NFKC").trim().toLowerCase();
      if (!normalized || (aliases.has(normalized) && aliases.get(normalized) !== skill.id)) throw new Error(`Ambiguous skill name ${name}.`);
      aliases.set(normalized, skill.id);
    }
  }
  index(profile.edges, (edge) => `${edge.from}/${edge.to}/${edge.kind}`, "skill edge");
  for (const edge of profile.edges) {
    if (edge.from === edge.to || !skills.has(edge.from) || !skills.has(edge.to)) throw new Error("Invalid skill edge.");
  }
  verifyDag([...skills.keys()], (key) => hardParents(profile, key), "Hard prerequisite");
  return profile;
}

function hardParents(profile: Baseline, child: string): string[] {
  return profile.edges.filter((edge) => edge.kind === "prerequisite" && edge.to === child).map((edge) => edge.from);
}

export function skillEvidence(state: State, profile = state.baseline, curriculum?: Curriculum): Map<string, number> {
  const values = new Map<string, number>();
  for (const attempt of state.attempts) {
    const previous = state.plans.find((item) => item.version === attempt.planVersion);
    if (attempt.assistance === "assistant-solution" || !previous) continue;
    for (const observation of attempt.assessment.observed) {
      const old = previous.objectives.find((item) => item.id === observation.objectiveId);
      const skill = profile.skills.find((item) => item.id === old?.skillId);
      if (!old || !skill || previous.baseline.skills.find((item) => item.id === skill.id)?.definition !== skill.definition) continue;
      if (curriculum) {
        const targets = curriculum.objectives.filter((item) => item.skillId === skill.id);
        const oldRubric = previous.activities.find((item) => item.id === attempt.activityId)?.rubric ?? [];
        const stillSupported = targets.some((item) => item.action === old.action && item.criteria === old.criteria &&
          curriculum.activities.filter((activity) => activity.objectives.includes(item.id)).every((activity) =>
            activity.rubric.every((criterion) => oldRubric.some((previousCriterion) =>
              previousCriterion.id === criterion.id && previousCriterion.description === criterion.description))));
        if (targets.length && !stillSupported) continue;
      }
      values.set(skill.id, Math.max(values.get(skill.id) ?? 0, observation.level));
    }
  }
  return values;
}

export function gaps(profile: Baseline, assessed: Iterable<[string, number]>) {
  const evidence = new Map(assessed);
  return profile.requirements.map((requirement) => {
    const adjustment = profile.adjustments.find((item) => item.requirementId === requirement.id);
    const claimed = profile.claims.find((item) => item.skillId === requirement.skillId)?.level ?? null;
    const observed = evidence.get(requirement.skillId) ?? null;
    const status = adjustment?.action === "waive" ? "waived" : observed === null ? claimed === 0 ? "missing" : "unknown"
      : observed >= requirement.depth ? "satisfied" : observed === 0 ? "missing" : "partial";
    const dependents = new Set<string>();
    const expand = (skill: string) => {
      for (const edge of profile.edges) if (edge.kind === "prerequisite" && edge.from === skill && !dependents.has(edge.to)) {
        dependents.add(edge.to);
        expand(edge.to);
      }
    };
    expand(requirement.skillId);
    const deficit = Math.max(0, requirement.depth - (observed ?? 0));
    const weight = adjustment?.action === "deprioritize" ? 1 : importance[requirement.priority];
    return { requirement, claimed, observed, status, weight, dependents: dependents.size, deficit };
  });
}

function validateCurriculum(profile: Baseline, input: Curriculum) {
  const work = decode(curriculumSchema, input, "Curriculum");
  const skills = new Set(profile.skills.map((skill) => skill.id));
  const requirements = index(profile.requirements, (item) => item.id, "requirement ID");
  const objectives = index(work.objectives, (item) => item.id, "objective ID");
  const activities = index(work.activities, (item) => item.id, "activity ID");
  for (const objective of work.objectives) {
    if (!skills.has(objective.skillId)) throw new Error(`Objective ${objective.id} uses undeclared skill ${objective.skillId}.`);
    for (const id of objective.requirements) {
      const requirement = requirements.get(id);
      if (!requirement) throw new Error(`Objective ${objective.id} links to undeclared requirement ${id}.`);
      if (requirement.skillId !== objective.skillId) {
        throw new Error(`Objective ${objective.id} uses skill ${objective.skillId}, but requirement ${id} targets ${requirement.skillId}.`);
      }
      if (objective.depth < requirement.depth) {
        throw new Error(`Objective ${objective.id} has depth ${objective.depth}, but requirement ${id} needs ${requirement.depth}.`);
      }
    }
  }
  for (const activity of work.activities) {
    if (!activity.objectives.length || activity.objectives.some((id) => !objectives.has(id)) || activity.predecessors.some((id) => !activities.has(id))) {
      throw new Error(`Invalid activity references for ${activity.id}.`);
    }
    index(activity.rubric, (item) => item.id, "rubric criterion");
  }
  verifyDag([...activities.keys()], (id) => activities.get(id)?.predecessors ?? [], "Activity prerequisite");
  return { work, objectives, activities };
}

export function plan(goal: Goal, profile: Baseline, input: Curriculum, assessed: Iterable<[string, number]>, version = 1, carried: string[] = [],
  fixedWeeks?: ReadonlyMap<string, number>): Plan {
  const capacity = calendar(goal);
  const { work, objectives, activities } = validateCurriculum(profile, input);
  const evidence = new Map(assessed);
  const gapList = gaps(profile, evidence);
  const open = gapList.filter((item) => item.status !== "waived" && item.status !== "satisfied");
  const skillOf = (activity: Activity) => activity.objectives.map((id) => objectives.get(id)!.skillId);
  const bySkill = new Map<string, string[]>();
  for (const activity of activities.values()) for (const skill of new Set(skillOf(activity))) {
    const matches = bySkill.get(skill) ?? [];
    bySkill.set(skill, [...matches, activity.id]);
  }
  const dependencies = new Map<string, string[]>();
  const missing = new Map<string, string>();
  for (const activity of work.activities) {
    const parents = new Set(activity.predecessors);
    for (const skill of skillOf(activity)) for (const prerequisite of hardParents(profile, skill)) {
      const depth = Math.max(1, ...profile.requirements.filter((item) => item.skillId === prerequisite).map((item) => item.depth));
      if ((evidence.get(prerequisite) ?? 0) >= depth) continue;
      const matches = (bySkill.get(prerequisite) ?? []).filter((id) => id !== activity.id);
      if (!matches.length) missing.set(activity.id, `Prerequisite ${prerequisite} needs evidence or a separate activity.`);
      for (const parent of matches) parents.add(parent);
    }
    dependencies.set(activity.id, [...parents]);
  }
  verifyDag([...activities.keys()], (key) => dependencies.get(key) ?? [], "Combined prerequisite");
  const rank = (activity: Activity) => open.filter((gap) => skillOf(activity).includes(gap.requirement.skillId));
  const weights = new Map(work.activities.map((item) => [item.id, rank(item).reduce((maximum, gap) => Math.max(maximum, gap.weight * 10_000 + gap.dependents * 10 + gap.deficit), 0)]));
  const pending = work.activities.filter((item) => !carried.includes(item.id));
  const scheduled = new Map(carried.map((id) => [id, 0]));
  const remaining = capacity.weeks.map((week) => week.minutes);
  const omissions: Plan["omissions"] = [];
  const schedule: Plan["schedule"] = [];
  while (pending.length) {
    const ready = pending.filter((item) => !missing.has(item.id) && dependencies.get(item.id)!.every((parent) => scheduled.has(parent)));
    ready.sort((a, b) => weights.get(b.id)! - weights.get(a.id)! || a.minutes - b.minutes || a.id.localeCompare(b.id, "en"));
    if (!ready.length) {
      for (const item of pending) omissions.push({ subject: item.id, reason: missing.get(item.id) ?? "A prerequisite could not be scheduled." });
      break;
    }
    const item = ready[0];
    pending.splice(pending.indexOf(item), 1);
    const earliest = Math.max(1, ...dependencies.get(item.id)!.map((parent) => scheduled.get(parent)!));
    const fixed = fixedWeeks?.get(item.id);
    const slot = remaining.findIndex((minutes, index) => index + 1 >= earliest && minutes >= item.minutes && (fixed === undefined || fixed === index + 1));
    if (slot < 0) {
      omissions.push({ subject: item.id, reason: "The activity does not fit an available week. Split it or adjust scope/capacity." });
      continue;
    }
    remaining[slot] -= item.minutes;
    scheduled.set(item.id, slot + 1);
    schedule.push({ activityId: item.id, week: slot + 1 });
  }
  for (const gap of open) {
    const covered = work.activities.some((item) => scheduled.has(item.id) && item.objectives.some((id) => objectives.get(id)!.requirements.includes(gap.requirement.id)));
    if (!covered) omissions.push({ subject: gap.requirement.id, reason: `${gap.requirement.priority} requirement has no scheduled activity at the target depth.` });
  }
  return { version, goal, baseline: profile, ...capacity, carried, ...work, activities: work.activities.map((item) => ({ ...item, predecessors: dependencies.get(item.id)! })),
    schedule: schedule.sort((a, b) => a.week - b.week), omissions };
}

export const activePlan = (state: State): Plan => state.plans.at(-1)!;

export function progress(state: State, today = localDate()) {
  const active = activePlan(state);
  const status = new Map(state.progress.filter((item) => item.status !== "archived").map((item) => [item.activityId, item.status]));
  const scheduled = [...active.carried, ...active.schedule.map((item) => item.activityId)].map((id) => active.activities.find((item) => item.id === id)!);
  const done = scheduled.filter((item) => status.get(item.id) === "completed");
  const skipped = scheduled.filter((item) => status.get(item.id) === "skipped");
  const next = scheduled.find((item) => !done.includes(item) && !skipped.includes(item) && item.predecessors.every((parent) => status.get(parent) === "completed"));
  const sum = (items: Activity[]) => items.reduce((total, item) => total + item.minutes, 0);
  const gapList = gaps(state.baseline, skillEvidence(state, state.baseline, active));
  return { done: done.length, count: scheduled.length, doneMinutes: sum(done), plannedMinutes: sum(scheduled), skipped: skipped.length,
    logged: state.logs.reduce((total, log) => total + log.minutes, 0), next, remaining: sum(scheduled.filter((item) => !done.includes(item) && !skipped.includes(item))),
    remainingCapacity: active.weeks.reduce((total, week) => total + Math.floor(week.minutes * Math.max(0, Date.parse(week.end) - Math.max(Date.parse(week.start), Date.parse(today))) / (Date.parse(week.end) - Date.parse(week.start))), 0),
    coverage: gapList.filter((item) => item.status === "satisfied").length, target: gapList.filter((item) => item.status !== "waived").length,
    unknown: gapList.filter((item) => item.status === "unknown").length, claimedOnly: gapList.filter((item) => item.observed === null && (item.claimed ?? 0) > 0).length };
}

export function validateAssessment(activity: Activity, result: Assessment, assistance: Attempt["assistance"]): void {
  const outcome = index(result.outcomes, (item) => item.criterionId, "criterion outcome");
  if (outcome.size !== activity.rubric.length || activity.rubric.some((item) => !outcome.has(item.id))) throw new Error("Every rubric criterion needs exactly one outcome.");
  index(result.observed, (item) => item.objectiveId, "assessment objective");
  const ceiling = assistance === "none" ? 5 : assistance === "assistant-solution" ? 0 : 2;
  for (const item of result.observed) {
    if (!activity.objectives.includes(item.objectiveId) || item.level > ceiling || (item.level > 2 && result.outcomes.some((criterion) => !criterion.met))) {
      throw new Error("Observed level or objective is unsupported by the rubric and assistance.");
    }
  }
}

export function initialState(goal: Goal, baseline: Baseline, sources: Source[], firstPlan: Plan): State {
  const now = new Date().toISOString();
  return { schema: 1, id: randomUUID(), revision: 1, createdAt: now, updatedAt: now, sources, goal, baseline, plans: [firstPlan],
    current: null, progress: [], attempts: [], logs: [], lessons: [], links: [], resources: [], history: [{ revision: 1, reason: "Created initial plan", at: now }] };
}

export function validateState(data: unknown): State {
  const state = decode(stateSchema, data, "Journey snapshot");
  if (!state.plans.length || state.history.at(-1)?.revision !== state.revision) throw new Error("Missing active plan or revision history.");
  validateBaseline(state.baseline, state.sources);
  calendar(state.goal);
  const plans = index(state.plans, (item) => String(item.version), "plan version");
  for (const [i, version] of state.plans.entries()) {
    if (version.version !== i + 1) throw new Error("Plan versions are out of order.");
    validateBaseline(version.baseline, state.sources);
    const { activities } = validateCurriculum(version.baseline, { objectives: version.objectives, activities: version.activities });
    const { weeks, capacity, start, end } = calendar(version.goal);
    if (JSON.stringify(weeks) !== JSON.stringify(version.weeks) || capacity !== version.capacity || start !== version.start || end !== version.end) throw new Error("Invalid plan capacity.");
    const slots = new Map(version.carried.map((id) => [id, 0]));
    if (slots.size !== version.carried.length || version.carried.some((id) => !activities.has(id))) throw new Error("Invalid carried activities.");
    const spent = new Map<number, number>();
    for (const { activityId, week } of version.schedule) {
      const activity = activities.get(activityId);
      if (!activity || slots.has(activityId) || !weeks[week - 1] || activity.predecessors.some((parent) => !slots.has(parent) || slots.get(parent)! > week)) throw new Error("Invalid scheduled activity order or reference.");
      slots.set(activityId, week);
      spent.set(week, (spent.get(week) ?? 0) + activity.minutes);
      if (spent.get(week)! > weeks[week - 1].minutes) throw new Error("A scheduled week exceeds capacity.");
    }
  }
  for (const record of [...state.progress, ...state.logs, ...state.lessons]) {
    if (!plans.get(String(record.version))?.activities.some((item) => item.id === record.activityId)) throw new Error("Unknown activity version in progress.");
  }
  if (state.current && (!activePlan(state).activities.some((item) => item.id === state.current) || !state.progress.some((item) => item.activityId === state.current && ["in_progress", "submitted"].includes(item.status)))) {
    throw new Error("Invalid current activity.");
  }
  index(state.attempts, (item) => item.id, "attempt ID");
  index(state.logs, (item) => item.id, "log ID");
  for (const attempt of state.attempts) {
    const activity = plans.get(String(attempt.planVersion))?.activities.find((item) => item.id === attempt.activityId);
    if (!activity) throw new Error("Unknown activity version in assessment.");
    validateAssessment(activity, attempt.assessment, attempt.assistance);
    if (attempt.execution === "executed" && (!attempt.verification || attempt.artifact?.hash !== attempt.verification.artifact.hash)) throw new Error("Missing executed evidence.");
  }
  return state;
}

export function replan(state: State, goal: Goal, baseline: Baseline, curriculum: Curriculum): State {
  validateBaseline(baseline, state.sources);
  validateCurriculum(baseline, curriculum);
  const previous = activePlan(state);
  const version = previous.version + 1;
  const oldById = new Map(previous.activities.map((item) => [item.id, item]));
  const currentIds = new Set(curriculum.activities.map((item) => item.id));
  const historicalIds = new Set(state.plans.flatMap((item) => item.activities.map((activity) => activity.id)));
  const remapped = new Map<string, string>();
  for (const item of curriculum.activities) {
    const old = oldById.get(item.id);
    const changed = old && (old.output !== item.output || JSON.stringify(old.rubric) !== JSON.stringify(item.rubric) || item.objectives.some((id) => {
      const before = previous.objectives.find((objective) => objective.id === id);
      const after = curriculum.objectives.find((objective) => objective.id === id);
      return !before || !after || before.criteria !== after.criteria || before.action !== after.action || before.depth !== after.depth || before.skillId !== after.skillId;
    }) || old.objectives.length !== item.objectives.length);
    if (!changed && (old || !historicalIds.has(item.id))) continue;
    const base = `${item.id.slice(0, 56)}-v${version}`;
    let candidate = base;
    for (let suffix = 2; currentIds.has(candidate) || historicalIds.has(candidate); suffix++) candidate = `${base}-${suffix}`;
    currentIds.add(candidate);
    remapped.set(item.id, candidate);
  }
  const rewritten = { objectives: curriculum.objectives, activities: curriculum.activities.map((item) => ({ ...item, id: remapped.get(item.id) ?? item.id,
    predecessors: item.predecessors.map((id) => remapped.get(id) ?? id) })) };
  const completed = new Set(state.progress.filter((item) => item.status === "completed").map((item) => item.activityId));
  const carried = rewritten.activities.filter((item) => completed.has(item.id)).map((item) => item.id);
  const scheduled = plan(goal, baseline, rewritten, skillEvidence(state, baseline, rewritten), version, carried);
  const available = new Set([...carried, ...scheduled.schedule.map((item) => item.activityId)]);
  return { ...state, goal, baseline, plans: [...state.plans, scheduled], current: state.current && available.has(state.current) ? state.current : null,
    progress: state.progress.map((item) => available.has(item.activityId) || item.status === "archived" ? item : { ...item, status: "archived" }) };
}
