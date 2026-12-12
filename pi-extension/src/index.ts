import { lstatSync } from "node:fs";
import type { ExtensionAPI, ExtensionCommandContext, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { activePlan, calendar, progress, replan, skillEvidence, validateBaseline } from "./domain.ts";
import { modelName, protectProposalCache, registerDraftWebFetch } from "./model.ts";
import { JourneyContext } from "./pi-context.ts";
import type { ChatProposal, Mode } from "./pi-context.ts";
import { projectReports, projectionRevision, renderBaseline, renderPath, renderProgress } from "./report.ts";
import { baselineSchema, curriculumSchema, goalSchema } from "./schema.ts";
import type { Baseline, Goal, Plan, State } from "./schema.ts";
import { buildInitial, generateCurriculum } from "./setup.ts";
import { officialHosts, publicResource, userPath } from "./sources.ts";
import { assess, logTime, reviewCompletion, savedCurrentLesson, startLesson } from "./study.ts";
import { findWorkspace, managedPath, message, Store, writeAtomic } from "./store.ts";
import type { Workspace } from "./store.ts";
import { Cancelled, confirm, edit, interactive, need, present, presentLesson, registerLessonRenderer, shortLabel, show, showProgress } from "./ui.ts";
import type { SetupStage } from "./ui.ts";

const commands = ["profile", "gaps", "graph", "path", "progress", "next", "assess", "log", "done", "replan", "mode", "export", "doctor", "review", "link", "research", "widget", "cancel"];
const help = `Journey commands · menu, ${commands.join(", ")}\nUse /journey init --nested to initialize a child workspace.`;

export default function journey(pi: ExtensionAPI): void {
  const context = new JourneyContext();
  let active: AbortController | undefined;
  let widget = true;
  let shuttingDown = false;
  registerLessonRenderer(pi);
  registerDraftWebFetch(pi);
  protectProposalCache(pi);
  context.attach(pi);

  const abort = () => { active?.abort(new Cancelled()); context.clear(); };
  pi.on("session_shutdown", (_event, ctx) => { shuttingDown = true; abort(); showProgress(ctx); });
  pi.on("model_select", abort);
  pi.on("session_start", async (event, ctx) => {
    shuttingDown = false;
    context.reset();
    const workspace = findWorkspace(ctx.cwd);
    status(ctx, workspace);
    if (ctx.mode === "tui" && ctx.hasUI && workspace.status === "ready") {
      const lesson = savedCurrentLesson(workspace.state);
      if (lesson) {
        context.setMode(workspace.state.id, "tutor");
        if (event.reason !== "reload") await presentLesson(pi, ctx, lesson);
      }
    }
  });

  function status(ctx: ExtensionContext, workspace: Workspace) {
    showProgress(ctx, widget && ctx.mode === "tui" && ctx.hasUI && workspace.status === "ready" ? progress(workspace.state) : undefined);
  }

  async function run<T>(work: (signal: AbortSignal) => Promise<T>): Promise<T> {
    if (active) throw new Error("A Journey operation is already open. Finish it or use /journey cancel.");
    active = new AbortController();
    try { return await work(active.signal); } finally { active = undefined; }
  }

  function refresh(ctx: ExtensionContext, store: Store, updated: State) {
    try {
      const { collisions, issues } = projectReports(store);
      if (collisions.size || issues.length) ctx.ui.notify("Journey saved. Some reports need attention through /journey export.", "warning");
    } catch { ctx.ui.notify("Journey saved. Use /journey export to rebuild the Markdown views.", "warning"); }
    status(ctx, { status: "ready", root: store.root, state: updated });
  }

  async function openLesson(ctx: ExtensionCommandContext, store: Store, current: State, signal: AbortSignal) {
    const updated = await startLesson(pi, ctx, store, current, signal);
    context.setMode(updated.id, "tutor");
    if (updated !== current) refresh(ctx, store, updated);
    else status(ctx, { status: "ready", root: store.root, state: updated });
  }

  async function doctor(ctx: ExtensionCommandContext, workspace: Workspace, args: string) {
    const store = new Store(workspace.root);
    const recovery = () => { try { return store.recoveryOptions(); } catch { return []; } };
    if (args === "--migrate") throw new Error("This build supports schema 1. There are no source schemas with a supported migration.");
    if (args === "--unlock") {
      if (!interactive(ctx)) throw new Error("Lock recovery requires Pi's interactive command UI.");
      const dead = store.deadLock();
      if (!dead) throw new Error("There is no lock with a verified exited owner.");
      await confirm(ctx, "Release the interrupted Journey lock?", "The verified lock owner has exited.");
      store.releaseDeadLock(dead);
      show(pi, ctx, "Interrupted lock released. Run /journey doctor for current state.");
      return;
    }
    if (args === "--recover" || args === "--discard") {
      if (!interactive(ctx)) throw new Error("Recovery requires Pi's interactive command UI.");
      const candidate = recovery().find((item) => args === "--recover" || item.kind === "initial");
      if (!candidate) throw new Error("No validated recovery candidate is available.");
      await confirm(ctx, args === "--recover" ? "Recover the validated Journey snapshot?" : "Discard interrupted initialization?", `${candidate.kind} · revision ${candidate.revision}`);
      if (args === "--discard") store.discardInitial(candidate);
      else refresh(ctx, store, store.recover(candidate));
      return;
    }
    const detail = workspace.status === "ready" ? `Journey valid · schema ${workspace.state.schema} · revision ${workspace.state.revision}.` :
      workspace.status === "none" ? "No journey found." : workspace.error;
    let projection = "";
    if (workspace.status === "ready") {
      try { if (projectionRevision(store.root) !== workspace.state.revision) projection = "\nReports may be stale. Use /journey export."; }
      catch (error) { projection = `\nReports · ${message(error)}`; }
    }
    const options = recovery().map((item) => `\nValidated ${item.kind} revision ${item.revision}. Use /journey doctor --recover${item.kind === "initial" ? " or --discard" : ""}.`).join("");
    const override = context.exactOverride ? "\nAnother Pi extension supplies an exact prompt override. Journey automatic prompt enrichment is inactive." : "";
    const dead = store.deadLock() ? "\nA stale lock can be released using /journey doctor --unlock." : "";
    await present(pi, ctx, "Journey doctor", `${detail}${projection}${options}${override}${dead}`);
  }

  async function reviewReplan(ctx: ExtensionCommandContext, store: Store, state: State, signal: AbortSignal, suggested?: Goal, adjusted?: Baseline) {
    const current = activePlan(state);
    let goal = suggested ?? state.goal;
    let baseline = adjusted ?? state.baseline;
    if (!suggested && !adjusted) {
      goal = await edit(ctx, "Review goal, capacity and preferences", state.goal, goalSchema);
      calendar(goal);
    }
    let curriculum = { objectives: current.objectives, activities: current.activities };
    const proposed = need(await ctx.ui.select("Replan strategy", ["Reschedule existing activities locally", "Edit objectives and activities", "Generate a new proposal with Pi"]));
    if (proposed === "Generate a new proposal with Pi") {
      const provider = modelName(ctx);
      await confirm(ctx, "Send the reviewed scope for replanning?", `Provider/model ${provider}. Sends the reviewed goal, curriculum, baseline, and evidence levels.`);
      if (provider !== modelName(ctx)) throw new Error("The selected model changed. Review it before replanning.");
      curriculum = await generateCurriculum(pi, ctx, signal, goal, baseline, skillEvidence(state, baseline, current), current);
    } else if (proposed === "Edit objectives and activities") {
      baseline = validateBaseline(await edit(ctx, "Review the skill graph and gap adjustments", baseline, baselineSchema), state.sources);
      curriculum = await edit(ctx, "Adjust objectives and activities", curriculum, curriculumSchema);
    }
    const next = replan(state, goal, baseline, curriculum);
    const version = activePlan(next);
    await present(pi, ctx, "Versioned replan preview", describeDiff(current, version) + "\n\n" + renderPath(version, state.resources));
    await confirm(ctx, `Activate plan v${version.version}?`, `${version.capacity} min capacity · ${version.schedule.length} scheduled · ${version.carried.length} carried forward · ${version.omissions.length} omissions. Prior attempts and plans will remain available locally.`);
    signal.throwIfAborted();
    refresh(ctx, store, store.commit(state.revision, "Approved revised curriculum", (draft) => Object.assign(draft, next)));
  }

  async function reviewChat(ctx: ExtensionCommandContext, store: Store, state: State, staged: ChatProposal, signal: AbortSignal) {
    context.discard();
    if (staged.root !== store.root || staged.journeyId !== state.id || staged.revision !== state.revision || staged.model !== modelName(ctx)) throw new Error("The staged request is stale. Ask again against the current Journey.");
    const request = staged.request;
    if (request.action === "claim") {
      const claim = request.claim;
      await confirm(ctx, "Record this user-reported skill claim?", `${claim.skillId} · ${claim.level ?? "unknown"}\n${claim.note}`);
      refresh(ctx, store, store.commit(state.revision, "Reviewed learner claim", (draft) => {
        draft.baseline.claims = [...draft.baseline.claims.filter((item) => item.skillId !== claim.skillId), claim];
      }));
    } else if (request.action === "replan") {
      await confirm(ctx, "Review the proposed schedule change?", request.reason);
      await reviewReplan(ctx, store, state, signal, { ...state.goal, hours: request.hours ?? state.goal.hours });
    } else {
      refresh(ctx, store, await assess(pi, ctx, store, state, signal));
    }
  }

  async function exportReports(ctx: ExtensionCommandContext, store: Store) {
    let output = projectReports(store);
    if (output.collisions.size) {
      const paths = [...output.collisions.keys()].join("\n");
      const option = need(await ctx.ui.select("Some report destinations contain learner-owned changes", ["Choose a new report directory", "Review replacement of these files", "Keep existing files"]));
      if (option === "Choose a new report directory") {
        const directory = need(await ctx.ui.input("New report directory name"));
        output = projectReports(store, directory || "learning-export");
      } else if (option === "Review replacement of these files") {
        await confirm(ctx, "Replace these reviewed report destinations?", paths);
        output = projectReports(store, "learning", output.collisions);
      }
    }
    const failed = [...output.collisions.keys(), ...output.issues];
    if (failed.length) await present(pi, ctx, "Export results", `Report export left these paths unchanged or stale.\n${failed.join("\n")}`);
    else show(pi, ctx, "Journey reports are up to date at the selected destination.");
  }

  async function research(ctx: ExtensionCommandContext, store: Store, state: State, signal: AbortSignal) {
    const topic = need(await ctx.ui.input("Public topic label (stored locally)"));
    if (!topic.trim() || topic.length > 200) throw new Error("Use a topic between 1 and 200 characters.");
    const url = publicResource(need(await ctx.ui.input(`Official HTTPS documentation URL (${officialHosts.join(", ")})`)));
    await confirm(ctx, "Check this public resource?", `The request will contact ${url.href}. Your topic and Journey data stay local.`);
    const bounded = AbortSignal.any([signal, AbortSignal.timeout(8000)]);
    let accessible = false;
    try { accessible = (await fetch(url, { method: "HEAD", redirect: "manual", signal: bounded })).ok; }
    catch { signal.throwIfAborted(); }
    const updated = store.commit(state.revision, "Recorded explicit public resource check", (draft) => {
      draft.resources.push({ url: url.href, topic, accessible, at: new Date().toISOString() });
    });
    refresh(ctx, store, updated);
    show(pi, ctx, accessible ? "Resource reachable. The check records accessibility." : "Resource could not be verified. The access limitation was recorded.");
  }

  async function handle(raw: string, ctx: ExtensionCommandContext) {
    const [sub = "", ...rest] = raw.trim().split(/\s+/u);
    const args = rest.join(" ");
    const workspace = findWorkspace(ctx.cwd);
    if (sub === "cancel") { abort(); return; }
    if (sub === "doctor") { await doctor(ctx, workspace, args); return; }
    if (sub === "help") { show(pi, ctx, help); return; }
    const nested = sub === "init" && args === "--nested";
    if ((workspace.status === "none" && (!sub || sub === "init")) || nested) {
      if (!interactive(ctx)) { show(pi, ctx, "Open Pi interactively and run /journey to initialize the workspace."); return; }
      if (workspace.status === "blocked" || (nested && workspace.status === "ready" && workspace.root === new Store(ctx.cwd).root)) throw new Error("Choose an unused folder, or run /journey doctor here.");
      const store = new Store(ctx.cwd);
      await ctx.waitForIdle();
      await run(async (signal) => {
        const phase = (stage: SetupStage) => {
          if (ctx.mode === "tui" && widget) showProgress(ctx, stage);
          else show(pi, ctx, `${stage}…`);
        };
        try {
          const draft = await buildInitial(pi, ctx, store.root, signal, phase);
          signal.throwIfAborted();
          phase("Saving journey");
          const saved = store.initialize(draft);
          refresh(ctx, store, saved);
          show(pi, ctx, `${saved.goal.title} · Curriculum saved. Open /journey path to see the schedule.`);
          phase("Starting lesson");
          try { await openLesson(ctx, store, saved, signal); }
          catch (error) {
            if (signal.aborted || error instanceof Cancelled) throw error;
            throw new Error(`Journey is saved. Use /journey next to retry the first lesson. ${message(error)}`);
          }
        } catch (error) {
          if (!shuttingDown) status(ctx, findWorkspace(ctx.cwd));
          throw error;
        }
      });
      return;
    }
    if (workspace.status !== "ready") throw new Error(workspace.status === "blocked" ? workspace.error : "No journey found. Open /journey to begin.");
    const store = new Store(workspace.root);
    const current = workspace.state;
    if (!sub || sub === "menu") {
      if (!interactive(ctx)) { show(pi, ctx, renderProgress(current)); return; }
      if (!sub && (current.current || progress(current).next)) {
        await ctx.waitForIdle();
        await run((signal) => openLesson(ctx, store, current, signal));
        return;
      }
      const option = await ctx.ui.select(shortLabel(current.goal.title), [...commands.filter((word) => !["cancel", "log", "mode"].includes(word)), "mode tutor", "mode project", "mode off", "help"]);
      if (option) await handle(option, ctx);
      return;
    }
    if (sub === "path" || sub === "progress") {
      await present(pi, ctx, `Journey ${sub}`, sub === "path" ? renderPath(activePlan(current), current.resources) : renderProgress(current));
      return;
    }
    if (sub === "profile" || sub === "gaps" || sub === "graph") {
      if (args !== "edit") {
        await present(pi, ctx, `Journey ${sub}`, renderBaseline(current.baseline, skillEvidence(current, current.baseline, activePlan(current)), sub));
        return;
      }
    }
    if (!interactive(ctx)) { show(pi, ctx, "This Journey command requires Pi's interactive UI. Local views and doctor are available without a model."); return; }
    if (sub === "mode") {
      if (!["tutor", "project", "off"].includes(args)) { show(pi, ctx, `Journey mode ${context.activeMode}. Choose tutor, project or off.`); return; }
      context.setMode(current.id, args as Mode);
      show(pi, ctx, `Journey mode ${args}.`);
      return;
    }
    if (sub === "widget") { widget = args === "on" || (!args && !widget); status(ctx, workspace); return; }
    await ctx.waitForIdle();
    await run(async (signal) => {
      switch (sub) {
        case "next": await openLesson(ctx, store, current, signal); break;
        case "log": refresh(ctx, store, logTime(store, current, args)); show(pi, ctx, `Logged ${args}.`); break;
        case "done": refresh(ctx, store, await reviewCompletion(ctx, store, current)); break;
        case "assess": { const updated = await assess(pi, ctx, store, current, signal); if (updated !== current) refresh(ctx, store, updated); break; }
        case "replan": await reviewReplan(ctx, store, current, signal); break;
        case "export": await exportReports(ctx, store); break;
        case "review": {
          const draft = context.candidate;
          if (!draft) { show(pi, ctx, "There is no staged Journey request."); break; }
          await reviewChat(ctx, store, current, draft, signal);
          break;
        }
        case "profile": case "gaps": case "graph": {
          const proposed = validateBaseline(await edit(ctx, "Review all baseline changes. Gap actions: include, waive, deprioritize", current.baseline, baselineSchema), current.sources);
          const claimsOnly = JSON.stringify({ ...proposed, claims: [] }) === JSON.stringify({ ...current.baseline, claims: [] });
          if (claimsOnly) {
            await confirm(ctx, "Apply the reviewed skill claims?", "These updates are learner reports. Assessment records are retained.");
            refresh(ctx, store, store.commit(current.revision, "Reviewed profile corrections", (draft) => { draft.baseline = proposed; }));
          } else await reviewReplan(ctx, store, current, signal, undefined, proposed);
          break;
        }
        case "link": {
          const kind = need(await ctx.ui.select("Associate a learner-owned item", ["note", "project"])) as "note" | "project";
          const path = userPath(need(await ctx.ui.input("Path relative to the journey root")));
          const info = lstatSync(managedPath(store.root, path));
          if (kind === "note" ? !info.isFile() : !info.isDirectory()) throw new Error("Choose a file for a note or a directory for a project.");
          const label = shortLabel(need(await ctx.ui.input("Name shown locally")), 100);
          if (!label) throw new Error("A name is required.");
          await confirm(ctx, "Associate this local item?", `${label} · ${path}`);
          refresh(ctx, store, store.commit(current.revision, "Associated learner-owned item", (draft) => {
            draft.links = [...draft.links.filter((item) => item.path !== path), { kind, path, label }];
          }));
          break;
        }
        case "research": await research(ctx, store, current, signal); break;
        case "agents":
          await confirm(ctx, "Write a learner-visible AGENTS.md if absent?", "Adds a brief pointer to the /journey command.");
          writeAtomic(store.root, "AGENTS.md", "# Learning workspace\n\nUse /journey for the local learning plan, tutoring and evidence review.\n", null);
          break;
        default: show(pi, ctx, help);
      }
    });
  }

  pi.registerCommand("journey", {
    description: "Open the local Journey learning workspace",
    getArgumentCompletions: (prefix) => [...commands, "menu", "init --nested", "agents", "help"].filter((value) => value.startsWith(prefix)).map((value) => ({ value, label: value })),
    handler: async (args, ctx) => {
      try { await handle(args, ctx); }
      catch (error) {
        if (error instanceof Cancelled) return;
        if (interactive(ctx)) ctx.ui.notify(shortLabel(message(error), 700), "warning");
        else show(pi, ctx, message(error));
      }
    },
  });
}

function describeDiff(previous: Plan, next: Plan): string {
  const before = new Map(previous.schedule.map((item) => [item.activityId, item.week]));
  const after = new Map(next.schedule.map((item) => [item.activityId, item.week]));
  const previouslyOmitted = new Set(previous.omissions.map((item) => item.subject));
  const included = new Set([...after.keys(), ...next.carried]);
  const kept = [...next.carried, ...[...after].filter(([id, week]) => before.get(id) === week).map(([id]) => id)];
  const moved = [...after].filter(([id, week]) => before.has(id) && before.get(id) !== week).map(([id]) => id);
  const added = [...after.keys()].filter((id) => !before.has(id));
  const removed = [...new Set([...before.keys(), ...previous.carried])].filter((id) => !included.has(id));
  const replaced = added.filter((id) => removed.some((old) => id.startsWith(`${old.slice(0, 56)}-v${next.version}`)));
  return `Plan v${previous.version} → v${next.version}\nKept ${kept.join(", ") || "none"}\nMoved ${moved.join(", ") || "none"}\n` +
    `Added ${added.filter((id) => !replaced.includes(id)).join(", ") || "none"}\nReplaced ${replaced.join(", ") || "none"}\n` +
    `Removed or deferred ${removed.join(", ") || "none"}\nStill blocked ${next.omissions.filter((item) => previouslyOmitted.has(item.subject)).map((item) => item.subject).join(", ") || "none"}`;
}
