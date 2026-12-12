import { randomUUID } from "node:crypto";
import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { activePlan, progress, validateAssessment } from "./domain.ts";
import { modelName, propose } from "./model.ts";
import { scopedContext } from "./pi-context.ts";
import { renderAssessment, renderLesson } from "./report.ts";
import { assessmentSchema, lessonSchema } from "./schema.ts";
import type { Activity, Attempt, Lesson, State, Verification } from "./schema.ts";
import { safeText, submissionLimit, truncateUtf8, userPath } from "./sources.ts";
import { hash, readBounded, Store } from "./store.ts";
import { confirm, need, present, presentLesson } from "./ui.ts";

const timestamp = () => new Date().toISOString();
export const currentActivity = (state: State): Activity => {
  const activity = activePlan(state).activities.find((item) => item.id === state.current);
  if (!activity) throw new Error("Start an activity with /journey next first.");
  return activity;
};

function setStatus(draft: State, activityId: string, status: State["progress"][number]["status"], quality?: string) {
  const item = { activityId, version: activePlan(draft).version, status, ...(quality ? { quality } : {}) };
  const index = draft.progress.findIndex((value) => value.activityId === activityId && value.status !== "archived");
  if (index === -1) draft.progress.push(item);
  else draft.progress[index] = item;
}

export function savedCurrentLesson(state: State): string | undefined {
  if (!state.current) return;
  const plan = activePlan(state);
  const activity = plan.activities.find((item) => item.id === state.current);
  const saved = state.lessons.find((item) => item.version === plan.version && item.activityId === state.current);
  if (activity && saved) return renderLesson(activity, saved.lesson);
}

export async function startLesson(pi: ExtensionAPI, ctx: ExtensionCommandContext, store: Store, state: State, signal: AbortSignal): Promise<State> {
  const active = activePlan(state);
  const chosen = state.current ? currentActivity(state) : progress(state).next;
  if (!chosen) throw new Error("No activity is ready. Check prerequisites and the current plan.");
  const found = state.lessons.find((item) => item.activityId === chosen.id && item.version === active.version);
  const lesson: Lesson = found?.lesson ?? await propose(pi, ctx,
    "Prepare one focused lesson for the selected activity and criteria. State what the learner will be able to do and why it matters to their goal. " +
    "Write a self-contained teaching body in explanation before assigning any practice. Use a few short paragraphs or annotated steps to explain one idea, how to apply it, and one relevant pitfall or trade-off. " +
    "Give a small worked example with a concrete result and explain how it works. Use Markdown in the teaching body and example, with fenced code where appropriate. " +
    "Then set a separate practical challenge, its expected output, and observable checks tied to the rubric. Scale the lesson to the available minutes and calibrate it to the supplied skill evidence. " +
    "Keep the worked example separate from the solution to the challenge. Never claim checks were executed.",
    { selection: scopedContext(state, chosen.id), estimatedMinutes: chosen.minutes }, lessonSchema, signal, (draft) => {
      if (!draft.explanation.trim() || draft.explanation.trim() === draft.exercise.trim() || !draft.example.trim() || !draft.checklist.length) {
        throw new Error("Provide a teaching body, a worked example, and checks for the separate exercise.");
      }
    }, state.obsidian?.tutorPrompt);
  signal.throwIfAborted();
  const updated = state.current === chosen.id && found ? state : store.commit(state.revision, "Started or resumed a lesson", (draft) => {
    draft.current = chosen.id;
    setStatus(draft, chosen.id, "in_progress");
    if (!found) draft.lessons.push({ activityId: chosen.id, version: active.version, lesson });
  });
  await presentLesson(pi, ctx, renderLesson(chosen, lesson));
  return updated;
}

export function logTime(store: Store, state: State, value: string): State {
  const match = /^(\d{1,5})m$/u.exec(value.trim());
  const amount = match ? Number(match[1]) : 0;
  if (amount < 1 || amount > 10_080) throw new Error("Use positive whole minutes, for example /journey log 45m.");
  const activity = currentActivity(state);
  return store.commit(state.revision, "Logged study time", (draft) => {
    draft.logs.push({ id: randomUUID(), activityId: activity.id, version: activePlan(state).version, minutes: amount, at: timestamp() });
  });
}

export async function reviewCompletion(ctx: ExtensionCommandContext, store: Store, state: State): Promise<State> {
  const activity = currentActivity(state);
  const option = need(await ctx.ui.select(`Review ${activity.title}`, ["Record self-reported completion", "Skip activity"]));
  const quality = option === "Skip activity" ? undefined : need(await ctx.ui.select("Evidence quality", ["Self-report", "Practiced with assistance", "Practiced independently (self-report)"]));
  await confirm(ctx, "Apply progress update?", `${activity.title} · ${option}. Assessed skill levels will be retained.`);
  return store.commit(state.revision, "Reviewed completion", (draft) => {
    setStatus(draft, activity.id, quality ? "completed" : "skipped", quality);
    draft.current = null;
  });
}

export async function assess(pi: ExtensionAPI, ctx: ExtensionCommandContext, store: Store, state: State,
  signal: AbortSignal): Promise<State> {
  const activity = currentActivity(state);
  const kind = need(await ctx.ui.select("Submit work for assessment", ["Paste an answer", "Read a local artifact", "Inspect and verify a local artifact"]));
  let body: string;
  let artifact: Attempt["artifact"];
  let verification: Verification | undefined;
  if (kind === "Paste an answer") {
    body = need(await ctx.ui.editor("Enter the answer to assess", ""));
  } else {
    const path = userPath(need(await ctx.ui.input("Artifact path relative to the journey root")));
    const file = readBounded(store.root, path, submissionLimit);
    artifact = { path, hash: hash(file) };
    body = new TextDecoder("utf-8", { fatal: true }).decode(file);
    if (kind === "Inspect and verify a local artifact") {
      const executable = need(await ctx.ui.input("Executable for a bounded verification command")).trim();
      const raw = need(await ctx.ui.input("Arguments as a JSON string array", "[]"));
      const args: unknown = JSON.parse(raw || "[]");
      if (!executable || executable.length > 260 || !Array.isArray(args) || args.length > 25 || args.some((arg) => typeof arg !== "string" || arg.length > 260)) throw new Error("Enter an executable and up to 25 string arguments.");
      await confirm(ctx, "Run the selected verification command?", `Directory ${store.root}\nArtifact ${path}\n${executable} ${JSON.stringify(args)}\nThe executable runs with Pi's local permissions.`);
      const run = await pi.exec(executable, args, { cwd: store.root, timeout: 15_000, maxBuffer: 16_384, signal });
      const output = truncateUtf8(safeText(`${run.stdout}\n${run.stderr}`).trim(), 1500) || "No output.";
      verification = { artifact, executable, args, exitCode: run.code, output, at: timestamp() };
      if (hash(readBounded(store.root, path, submissionLimit)) !== artifact.hash) throw new Error("The verification command changed the submitted artifact. Review a fresh submission.");
    }
  }
  if (Buffer.byteLength(body) > submissionLimit) throw new Error("Limit the answer to 24,000 UTF-8 bytes.");
  const submissionHash = artifact?.hash ?? hash(body);
  const preview = safeText(body);
  const review = need(await ctx.ui.editor("Review the exact assessment excerpt. You may redact it.", preview));
  const excerpt = truncateUtf8(safeText(review), submissionLimit);
  if (!excerpt.trim()) throw new Error("The assessment excerpt is empty.");
  const assistance = need(await ctx.ui.select("How much help did you use?", ["none", "guided", "assistant-solution", "unknown"])) as Attempt["assistance"];
  const provider = modelName(ctx);
  await confirm(ctx, "Send the reviewed assessment excerpt?", `Provider/model ${provider}. ${excerpt.length} characters` +
    (verification ? " and the bounded local verification result" : "") + " will be sent with the selected rubric. Output will be reviewed before it is saved.");
  if (provider !== modelName(ctx)) throw new Error("The selected model changed. Review it before sending evidence.");
  const execution = verification ? "executed" : artifact ? "inspected" : "read";
  const assessment = await propose(pi, ctx,
    "Assess the selected activity against every rubric criterion. Give specific reasons. Do not describe execution unless a supplied verification result supports it. " +
    "Return observed levels for demonstrated objective skills only. With assistant-solution return no positive skill level. With guided or unknown help cap at 2. " +
    "Without help, levels above 2 require every rubric criterion met. Omit private identifiers and raw artifact text from feedback.",
    { activity: { title: activity.title, objectives: activity.objectives, rubric: activity.rubric }, assistance, execution, excerpt,
      verification: verification && { exitCode: verification.exitCode, output: verification.output } }, assessmentSchema, signal,
    (value) => validateAssessment(activity, value, assistance));
  const attempt: Attempt = { id: randomUUID(), activityId: activity.id, planVersion: activePlan(state).version, submissionHash,
    ...(artifact ? { artifact } : {}), ...(verification ? { verification } : {}), assistance, at: timestamp(), execution, assessment };
  await present(pi, ctx, "Draft assessment (close to review)", renderAssessment(attempt));
  const passed = assessment.outcomes.every((item) => item.met);
  const option = need(await ctx.ui.select("Review rubric outcomes", passed ? ["Accept evidence", "Accept evidence and complete activity", "Try another assessment"] : ["Accept evidence", "Try another assessment"]));
  if (option === "Try another assessment") return state;
  await confirm(ctx, "Save this attempt and evidence?", `${activity.title} · ${option} · ${assistance} assistance · ${execution}.`);
  signal.throwIfAborted();
  if (artifact && hash(readBounded(store.root, artifact.path, submissionLimit)) !== artifact.hash) throw new Error("The assessed artifact changed. Submit it again for review.");
  return store.commit(state.revision, "Accepted reviewed rubric evidence", (draft) => {
    draft.attempts.push(attempt);
    const completed = option === "Accept evidence and complete activity";
    setStatus(draft, activity.id, completed ? "completed" : "submitted", "Reviewed rubric evidence");
    if (completed) draft.current = null;
  });
}
