import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { calendar, gaps, initialConcepts, initialState, localDate, plan, validateBaseline } from "./domain.ts";
import { modelName, propose } from "./model.ts";
import { generateObsidian, researchQueries } from "./obsidian.ts";
import { researchGoal } from "./research.ts";
import { curriculumSchema, obsidianMappingSchema } from "./schema.ts";
import type { Baseline, Curriculum, Goal, Plan, Source, State } from "./schema.ts";
import { discoverSources, importSource, sourceRequest } from "./sources.ts";
import type { ImportedSource } from "./sources.ts";
import { message } from "./store.ts";
import { need, shortLabel } from "./ui.ts";
import type { SetupStage } from "./ui.ts";

const defaultDuration = "6 months";
const defaultHours = 10;
const titles = { role: "Role preparation", capability: "Capability development", project: "Project learning" };

async function intakeSchedule(ctx: ExtensionCommandContext, signal: AbortSignal, kind: Goal["kind"], documents: ImportedSource[]): Promise<Goal> {
  const inputs = documents.map(({ record, limited }) => `${shortLabel(record.path ?? "pasted goal", 80)}${limited ? " (excerpt)" : ""}`);
  const title = `How long should your journey be? Try 8 weeks or 3 months. Enter defaults to ${defaultDuration}.\n` +
    `Starts today · ${inputs.join(", ") || "no source files"} → ${shortLabel(modelName(ctx))}`;
  let goal: Goal;
  for (;;) {
    const value = need(await ctx.ui.input(title, defaultDuration, { signal })).trim() || defaultDuration;
    const duration = /^(\d+)\s*(weeks?|months?)$/iu.exec(value);
    if (!duration) {
      ctx.ui.notify("Enter a duration such as 8 weeks or 3 months.", "warning");
      continue;
    }
    goal = { kind, title: titles[kind], background: "", preferences: "", start: localDate(), hours: defaultHours,
      duration: Number(duration[1]), unit: duration[2].toLowerCase().startsWith("w") ? "weeks" : "months" };
    try { calendar(goal); break; }
    catch (error) { ctx.ui.notify(message(error), "warning"); }
  }
  for (;;) {
    const answer = need(await ctx.ui.input(`How many hours per week can you study? Enter defaults to ${defaultHours}.`, String(defaultHours), { signal })).trim();
    goal.hours = answer ? Number(answer) : defaultHours;
    try { calendar(goal); return goal; }
    catch { ctx.ui.notify("Enter a weekly study time of at least one minute and up to 168 hours. Decimals such as 7.5 are supported.", "warning"); }
  }
}

async function readSource(ctx: ExtensionCommandContext, root: string, path: string, kind: Source["kind"]): Promise<ImportedSource | undefined> {
  try {
    const source = await importSource(root, { path, kind });
    return sourceRequest(source, source.excerpt);
  } catch (error) {
    ctx.ui.notify(`${shortLabel(path, 100)} · ${shortLabel(message(error), 300)}`, "warning");
  }
}

async function gatherSources(ctx: ExtensionCommandContext, root: string, signal: AbortSignal) {
  const files = discoverSources(root).filter((file) => !file.startsWith("."));
  const classify = (file: string) => file.replace(/\.[^.]+$/u, "").replace(/([a-z])([A-Z])/gu, "$1 $2").replace(/[_-]+/gu, " ");
  const candidates = files.filter((file) => /(?:^|\s)(?:cv|resume|résumé)(?:\s|$)/iu.test(classify(file)));
  const goalFiles = files.filter((file) => !candidates.includes(file));
  const adverts = goalFiles.filter((file) => /^(?:job|role|jd)$|\b(?:job description|job posting|job advert|role description|vacancy)\b/iu.test(classify(file)));
  let goalSource = adverts.length === 1 ? await readSource(ctx, root, adverts[0], "goal") : undefined;
  let remaining = adverts.length > 1 ? adverts : goalFiles.filter((file) => !adverts.includes(file));
  while (!goalSource) {
    const paste = "Paste a goal or job description";
    const labels = remaining.map((file, i) => `${i + 1}. ${shortLabel(file, 160)}`);
    const option = labels.length ? need(await ctx.ui.select("Choose the goal source", [paste, ...labels], { signal })) : paste;
    if (option === paste) {
      const text = need(await ctx.ui.editor("Paste a learning goal or job description", "")).trim();
      signal.throwIfAborted();
      if (!text) { ctx.ui.notify("Add a learning goal to build a journey.", "warning"); continue; }
      try {
        const source = await importSource(root, { text, kind: "goal" });
        goalSource = sourceRequest(source, source.excerpt);
      } catch (error) { ctx.ui.notify(shortLabel(message(error), 300), "warning"); }
    } else {
      const file = remaining[labels.indexOf(option)];
      remaining = remaining.filter((name) => name !== file);
      goalSource = await readSource(ctx, root, file, "goal");
    }
  }
  signal.throwIfAborted();
  const candidate = candidates.length === 1 ? await readSource(ctx, root, candidates[0], "candidate") : undefined;
  return { goalSource, documents: candidate ? [goalSource, candidate] : [goalSource],
    kind: goalSource.record.path && adverts.includes(goalSource.record.path) ? "role" as const : "capability" as const };
}

export async function generateCurriculum(pi: ExtensionAPI, ctx: ExtensionCommandContext, signal: AbortSignal,
  goal: Goal, baseline: Baseline, assessed: Map<string, number>, previous?: Plan): Promise<Curriculum> {
  const capacity = calendar(goal);
  return propose(pi, ctx,
    "Draft a compact curriculum with observable objectives, practical outputs, estimated minutes and criterion-level rubrics. " +
    "Design the learning path before encoding it as JSON. Start from the required competencies and the learner's documented gaps, then sequence foundations, applied work, and checkpoints. " +
    "Use one role-relevant portfolio project or practical outcome to connect the activities through visible milestones. " +
    "Make hands-on work the largest share of the time. Balance it with targeted theory, applied decisions and review. For a role goal, include interview practice where it fits the review time. Budget all reading and review within the supplied capacity. " +
    "Map every in-scope requirement to a matching objective or leave it for the scheduler to list as an omission. Include separate preparatory activities for hard prerequisites without evidence. " +
    "Use diagnostic activities for unknown skills and build on demonstrated prior experience. Prefer resource titles without speculative URLs. Reuse existing activity IDs and their criteria when the previous plan contains equivalent work. " +
    "Use lowercase, hyphen-delimited IDs. Keep individual activities within one week. The application will schedule them.",
    { goal: { kind: goal.kind, title: goal.title, preferences: goal.preferences }, capacity: { total: capacity.capacity, weekly: capacity.weeks.map((week) => week.minutes) },
      baseline, gaps: gaps(baseline, assessed), previous: previous ? { objectives: previous.objectives, activities: previous.activities } : undefined },
    curriculumSchema, signal, (value) => { plan(goal, baseline, value, assessed); });
}

function resolveMappedObjectives(baseline: Baseline, objectives: Curriculum["objectives"]): Curriculum["objectives"] {
  const skills = new Set(baseline.skills.map((skill) => skill.id));
  const requirements = new Map(baseline.requirements.map((requirement) => [requirement.id, requirement]));
  const aliases = new Map<string, Set<string>>();
  for (const skill of baseline.skills) {
    for (const label of [skill.label, ...skill.aliases]) {
      const key = label.normalize("NFKC").toLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "");
      const matches = aliases.get(key) ?? new Set<string>();
      matches.add(skill.id);
      aliases.set(key, matches);
    }
  }
  return objectives.map((objective) => {
    const linked = objective.requirements.map((id) => requirements.get(id));
    const matches = aliases.get(objective.skillId);
    const linkedSkill = linked[0]?.skillId;
    const unanimous = linkedSkill && linked.every((requirement) => requirement?.skillId === linkedSkill) ? linkedSkill : undefined;
    const skillId = skills.has(objective.skillId) ? objective.skillId : matches?.size === 1 ? [...matches][0] : unanimous;
    if (!skillId) {
      throw new Error(`Objective ${objective.id} uses undeclared skill ${objective.skillId}. Declare the skill in baseline.skills or use its existing ID.`);
    }
    // Coverage is credited only for a declared requirement on this skill at the objective's depth.
    const supported = linked.flatMap((requirement) =>
      requirement && requirement.skillId === skillId && requirement.depth <= objective.depth ? [requirement.id] : []);
    return { ...objective, skillId, requirements: supported };
  });
}

export async function buildInitial(pi: ExtensionAPI, ctx: ExtensionCommandContext, root: string, signal: AbortSignal,
  phase: (stage: SetupStage) => void): Promise<State> {
  if (!ctx.model) throw new Error("Select a model in Pi before starting Journey.");
  const { goalSource, documents, kind } = await gatherSources(ctx, root, signal);
  const goal = await intakeSchedule(ctx, signal, kind, documents);
  signal.throwIfAborted();
  phase("Researching");
  const queries = await researchQueries(pi, ctx, goalSource.excerpt, signal).catch(() => {
    signal.throwIfAborted();
    return [];
  });
  const research = await researchGoal(goalSource.excerpt, queries, signal);
  phase("Writing curriculum");
  const obsidian = await generateObsidian(pi, ctx, goal, documents, research, signal);
  goal.title = shortLabel(obsidian.title, 160) || titles[kind];
  phase("Building plan");
  const sources = documents.map((item) => item.record);
  const weeks = obsidian.weeks.filter((week) => week.minutes > 0);
  const weekId = (week: number) => `week-${week}`;
  const checked = obsidian.checks.filter((item) => item.accessible);
  let initial: Plan | undefined;
  await propose(pi, ctx,
    "Convert the already written Obsidian curriculum to Journey JSON. Derive the baseline and objectives from its strategy and published roadmap. " +
    "Preserve required and preferred priorities, distinguish claimed from demonstrated ability, and leave adjustments empty. " +
    "Each objective must copy its skill ID exactly from baseline.skills. Link only declared requirement IDs for that same skill when the objective reaches their target depth. Use an empty requirements list for preparatory work. " +
    "Map every supplied positive-budget week to at least one objective that serves its actual deliverable. Return those week numbers in order. " +
    "Reference prerequisite weeks only when supported by the roadmap, and only if they precede the dependent week. Use related skill edges if the roadmap does not support a hard prerequisite. " +
    "Attach provenance only when the curriculum quotes a listed source ID and span for that claim or requirement. Use lowercase hyphen-delimited IDs.",
    { goal: { title: goal.title, kind }, strategy: obsidian.strategy, researchNotes: obsidian.researchNotes, weeks,
      concepts: initialConcepts, sourceSpans: sources.map(({ id, kind, spans }) => ({ id, kind, spans })) },
    obsidianMappingSchema, signal, ({ kind: mappedKind, baseline, objectives, weeks: mapped }) => {
      validateBaseline(baseline, sources);
      if (!baseline.requirements.length || baseline.adjustments.length) throw new Error("Include requirements and leave gap adjustments empty.");
      const resolvedObjectives = resolveMappedObjectives(baseline, objectives);
      const numbers = new Set(weeks.map((week) => week.week));
      if (mapped.length !== weeks.length || mapped.some((item, i) => item.week !== weeks[i].week || !item.objectives.length ||
        item.prerequisites.some((parent) => !numbers.has(parent) || parent >= item.week))) {
        throw new Error("Map each positive-budget week in order to relevant objectives and only earlier prerequisite weeks.");
      }
      const mappedGoal = { ...goal, kind: mappedKind ?? goal.kind };
      const activities = weeks.map((week, i) => ({ id: weekId(week.week), title: shortLabel(week.title, 140),
        objectives: mapped[i].objectives, predecessors: [...new Set(mapped[i].prerequisites)].map(weekId), minutes: week.minutes,
        output: shortLabel(week.deliverable, 500), rubric: [{ id: "done-when", description: shortLabel(week.doneWhen, 500) }],
        resources: checked.filter((source) => week.text.includes(source.url)).map((source) => ({ title: shortLabel(source.topic, 160), url: source.url })),
      }));
      const fixed = new Map(weeks.map((week) => [weekId(week.week), week.week]));
      const firstPlan = plan(mappedGoal, baseline, { objectives: resolvedObjectives, activities }, [], 1, [], fixed);
      if (firstPlan.schedule.length !== weeks.length) throw new Error("Some prerequisite mappings prevent work from fitting its published week. Preserve the roadmap order.");
      initial = firstPlan;
    });
  if (!initial) throw new Error("Journey could not convert the curriculum.");
  const state = initialState(initial.goal, initial.baseline, sources, initial);
  state.obsidian = { markdown: obsidian.note, tutorPrompt: obsidian.tutorPrompt };
  state.resources = obsidian.checks.map(({ topic, url, at, accessible }) => ({ topic, url, at, accessible }));
  return state;
}
