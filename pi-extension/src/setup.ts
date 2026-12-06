import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { calendar, gaps, initialConcepts, initialState, localDate, plan, validateBaseline } from "./domain.ts";
import { modelName, propose } from "./model.ts";
import { renderBaseline, renderPath } from "./report.ts";
import { baselineSchema, curriculumSchema, initialProposalSchema } from "./schema.ts";
import type { Baseline, Curriculum, Goal, Plan, Source, State } from "./schema.ts";
import { discoverSources, importSource, safeText, sourceRequest } from "./sources.ts";
import type { ImportedSource } from "./sources.ts";
import { message } from "./store.ts";
import { Cancelled, confirm, edit, need, present, shortLabel, show } from "./ui.ts";

async function intakeGoal(ctx: ExtensionCommandContext): Promise<Goal> {
  const kind = need(await ctx.ui.select("Goal type", ["role", "capability", "project"])) as Goal["kind"];
  const background = safeText(need(await ctx.ui.editor("Learning goal, background, constraints or self-assessment (optional)", ""))).trim();
  const hours = Number(need(await ctx.ui.input("Study hours per week", "10")));
  const unit = need(await ctx.ui.select("Duration unit", ["months", "weeks"])) as Goal["unit"];
  const duration = Number(need(await ctx.ui.input(`Number of ${unit}`, unit === "months" ? "6" : "24")));
  const defaultDate = localDate();
  const start = need(await ctx.ui.editor("Study start date (YYYY-MM-DD)", defaultDate)).trim() || defaultDate;
  const preferences = safeText(need(await ctx.ui.input("Learning preferences and balance of practice/theory (optional)"))).trim();
  const title = { role: "Role preparation", capability: "Capability development", project: "Project learning" }[kind];
  const result: Goal = { kind, title, background, hours, unit, duration, start, preferences };
  calendar(result);
  return result;
}

async function pickSource(ctx: ExtensionCommandContext, root: string, kind: Source["kind"], available: string[]): Promise<ImportedSource | undefined> {
  const skip = "Continue without a source";
  const paste = "Paste relevant text";
  const choices = available.map((file, i) => `${i + 1}. ${shortLabel(file, 200)}`);
  for (;;) {
    const option = need(await ctx.ui.select(kind === "candidate" ? "Select a CV or background source" : "Select a job description or goal source", [skip, paste, ...choices]));
    if (option === skip) return;
    try {
      const source = option === paste
        ? await importSource(root, { kind, text: need(await ctx.ui.editor("Paste the relevant source text", "")) })
        : await importSource(root, { kind, path: available[choices.indexOf(option)] });
      const scope = sourceRequest(source, source.excerpt);
      const reviewed = need(await ctx.ui.editor(`Review excerpt for ${kind}. Edit or remove private details.`, scope.excerpt));
      const selected = sourceRequest(source, reviewed);
      if (!selected.excerpt.trim()) return;
      return selected;
    } catch (error) {
      if (error instanceof Cancelled) throw error;
      ctx.ui.notify(message(error), "warning");
    }
  }
}

export async function gatherSources(ctx: ExtensionCommandContext, root: string): Promise<ImportedSource[]> {
  const choices = discoverSources(root);
  const candidate = await pickSource(ctx, root, "candidate", choices);
  const goal = await pickSource(ctx, root, "goal", choices.filter((file) => file !== candidate?.record.path));
  return [candidate, goal].filter((item): item is ImportedSource => !!item);
}

export async function generateCurriculum(pi: ExtensionAPI, ctx: ExtensionCommandContext, signal: AbortSignal,
  goal: Goal, baseline: Baseline, assessed: Map<string, number>, previous?: Plan): Promise<Curriculum> {
  const capacity = calendar(goal);
  return propose(pi, ctx,
    "Draft a compact curriculum with observable objectives, practical outputs, estimated minutes and criterion-level rubrics. " +
    "Map every in-scope requirement to a matching objective or leave it for the scheduler to list as an omission. Include separate preparatory activities for hard prerequisites without evidence. " +
    "Use diagnostic activities for unknown skills and prefer resource titles without speculative URLs. Reuse existing activity IDs and their criteria when the previous plan contains equivalent work. " +
    "Use lowercase, hyphen-delimited IDs. Keep individual activities within one week. The application will schedule them.",
    { goal: { kind: goal.kind, title: goal.title, preferences: goal.preferences }, capacity: { total: capacity.capacity, weekly: capacity.weeks.map((week) => week.minutes) },
      baseline, gaps: gaps(baseline, assessed), previous: previous ? { objectives: previous.objectives, activities: previous.activities } : undefined },
    curriculumSchema, signal, (value) => { plan(goal, baseline, value, assessed); });
}

export async function reviewInitial(pi: ExtensionAPI, ctx: ExtensionCommandContext, root: string, signal: AbortSignal): Promise<State> {
  const goal = await intakeGoal(ctx);
  const documents = await gatherSources(ctx, root);
  const provider = modelName(ctx);
  const boundary = calendar(goal);
  await confirm(ctx, "Send reviewed inputs for planning?", `Destination ${root}\nProvider/model ${provider}\n` +
    `${boundary.start} to ${boundary.end} (end exclusive). ${boundary.weeks.length} weekly buckets, ${boundary.capacity} min total.\n` +
    (documents.map((item) => `${item.record.kind} · ${item.record.label} · ${item.excerpt.length} characters${item.limited ? " (reviewed excerpt)" : ""}`).join("\n") || "Manual brief only.") +
    "\nYour entered brief and reviewed excerpts will be sent to the selected provider. No files are created until you approve the plan.");
  if (provider !== modelName(ctx)) throw new Error("The selected model changed. Review provider access again.");
  show(pi, ctx, "Reviewing requirements and background…");
  const sources = documents.map((item) => item.record);
  const { title: defaultTitle, ...brief } = goal;
  const proposal = await propose(pi, ctx,
    "Draft requirements, claims, and the relevant skill graph under baseline. Use the learning brief and reviewed goal excerpt to infer the requirements and a short display title. " +
    "If there is no specific learning intent, omit the title and draft introductory diagnostic requirements for the selected goal type. Claims come from user-reported background or candidate excerpts. " +
    "A claim never establishes independent proficiency. Use null for unknown. Populate origin only from an exact source ID and labelled span. " +
    "Use reviewed goal text or learner intent as the basis of each requirement. Use distinct lowercase hyphen-delimited IDs and define directional hard prerequisites. Include the relevant catalogue entries only. " +
    "Omit names, contact details, private paths and any unsupported claims. Return an empty adjustments list for the learner.",
    { goal: brief, concepts: initialConcepts, documents: documents.map((item) => ({ id: item.record.id, kind: item.record.kind, excerpt: item.excerpt })) },
    initialProposalSchema, signal, ({ baseline }) => {
      validateBaseline(baseline, sources);
      if (!baseline.requirements.length || baseline.adjustments.length) throw new Error("Include requirements and leave gap adjustments for the learner.");
    });
  goal.title = proposal.title ? shortLabel(proposal.title, 160) || defaultTitle : defaultTitle;
  let baseline = proposal.baseline;
  for (;;) {
    const option = need(await ctx.ui.select("Review requirements, profile and gaps", ["Continue to schedule", "Inspect profile and gaps", "Edit profile, requirements and gap adjustments"]));
    if (option === "Continue to schedule") break;
    if (option === "Inspect profile and gaps") {
      await present(pi, ctx, "Profile and gaps", renderBaseline(baseline, new Map(), "profile") + "\n\n" + renderBaseline(baseline, new Map(), "gaps"));
    } else {
      try { baseline = validateBaseline(await edit(ctx, "Edit baseline. Gap actions: include, deprioritize, waive", baseline, baselineSchema), sources); }
      catch (error) { if (error instanceof Cancelled) throw error; ctx.ui.notify(message(error), "warning"); }
    }
  }
  let curriculum = await generateCurriculum(pi, ctx, signal, goal, baseline, new Map());
  for (;;) {
    const draft = plan(goal, baseline, curriculum, []);
    await present(pi, ctx, "Draft curriculum (close to review)", renderPath(draft) + "\n\n## Gaps\n\n" + renderBaseline(baseline, new Map(), "gaps"));
    const option = need(await ctx.ui.select(`Review plan · ${draft.schedule.length} scheduled · ${draft.omissions.length} omissions`,
      ["Approve plan", "Edit activities and rubrics", "Adjust profile or gaps and regenerate"]));
    if (option === "Approve plan") {
      await confirm(ctx, "Create Journey workspace?", `${goal.title}\nActivate the reviewed plan at ${root}. ${draft.weeks.length} weeks, ${draft.capacity} min, ${draft.omissions.length} omissions.`);
      signal.throwIfAborted();
      return initialState(goal, baseline, sources, draft);
    }
    try {
      if (option === "Edit activities and rubrics") {
        const edited = await edit(ctx, "Edit activities and rubrics", curriculum, curriculumSchema);
        plan(goal, baseline, edited, []);
        curriculum = edited;
      } else {
        const edited = validateBaseline(await edit(ctx, "Adjust baseline and gaps", baseline, baselineSchema), sources);
        curriculum = await generateCurriculum(pi, ctx, signal, goal, edited, new Map());
        baseline = edited;
      }
    } catch (error) { if (error instanceof Cancelled) throw error; ctx.ui.notify(shortLabel(message(error), 600), "warning"); }
  }
}

