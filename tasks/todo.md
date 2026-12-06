# Pi Journey implementation checklist

Use the [implementation plan](plan.md) for product decisions, host behavior, and release scope. Paths in the task entries are relative to `pi-extension/` unless written otherwise. The implementation consolidates the planned test files into `tests/domain.test.ts`, `tests/files.test.ts`, `tests/store.test.ts`, and `tests/pi.test.ts`. Run `npm run check` to typecheck, `npm test` for the full suite, and `npm run test:pi` for the focused Pi integration run. On Windows, use the `.cmd` wrapper when PowerShell script policy requires it. `pi -e ./src/index.ts` also exercises Pi's TypeScript loader.

## Execution record

The extension is implemented under `pi-extension/`. Owner-review checkpoints were waived. Learner approval continues to govern plan activation, assessment evidence, completion, and replan. Explicit proposals use a text prompt to Pi's selected model, and tutor chat uses a structured prompt section. The task entries retain the original per-feature verification checklist.

- [x] Exercise onboarding, invalid-proposal repair, lazy learning, evidence review, logging, off mode, compaction, reload, and restart through Pi 1.8.0 with a synthetic provider.
- [x] Validate calendar budgets, dependency and evidence rules, local PDF extraction, export collisions, cross-process locking, and snapshot recovery. Hold the Windows snapshot open and verify a failed replacement retains the original bytes.
- [x] Discover the Windows packed install and Ubuntu local install in empty profiles and workspaces. Verify the existing curriculum tests and example separately.
- [ ] Run the authenticated-provider sampling check for teaching and real provider serialization. The disposable Pi profiles had no authenticated model.

## Task 1 — Load the Journey command in Pi

Create a strict TypeScript Pi package with the `pi-journey` package identity and the manifest entry `./src/index.ts`. Register an inert `/journey` command, host types, package scripts, and a version-pinned local test environment.

**Acceptance criteria**

- [ ] A fresh Pi 1.8.0 process loads the entry point via `-e` or a personal local package install and exposes `/journey` when launched in another empty directory.
- [ ] Startup creates no journey data, sends no model requests, and produces no Journey status outside a journey. Package runtime imports resolve through Pi's host packages and declared dependencies.

**Verification** · `npm ci`, `npm run check`, `npm test`, `pi -e ./src/index.ts`, and `pi --agent-dir <temp-profile> install ./pi-extension` from the repository root. Use `--offline` and an isolated fixture workspace/profile for startup checks.

**Dependencies** · None

**Files likely touched** · `package.json`, `package-lock.json`, `tsconfig.json`, `src/index.ts`, `tests/package.test.ts`

**Scope** · Medium

## Task 2 — Prove scoped prompt changes on the pinned host

Build an executable Pi integration test with two synthetic extensions and a controlled model/provider. Exercise the structured prompt section, temporary tool selection, non-persistent request input, visibility, and turn settlement before building the private-data workflow.

**Acceptance criteria**

- [ ] Repeated, resumed, compacted, off-mode, and unrelated turns receive the expected single Journey section or none. Existing user instructions and another extension's policy survive. An existing exact override is detected and respected.
- [ ] Captured requests show the correct scoped tool declarations and synthetic input only for the correlated operation. Inactive operations reject direct or indirect staging calls, cancellation invalidates them, and ordinary coding tools return after settlement.
- [ ] The spike records what appears in JSONL, export, provider requests, and debug output. If the standard turn fails the private-excerpt or tool-scope checks, the spike demonstrates a bounded active-provider path before sensitive input is enabled.

**Verification** · `npm run check` and the Pi integration test in `tests/pi-host.test.ts`. Compare captured requests with and without the hook, include an explicit fake marker in source text, and inspect transcript persistence. Exercise `/reload`, `session_start` reasons, and `agent_settled` with synthetic data.

**Dependencies** · 1

**Files likely touched** · `src/pi/prompt.ts`, `src/pi/operations.ts`, `tests/pi-host.test.ts`, `tests/fixtures/pi-probe.ts`, `tests/fixtures/pi-provider.ts`

**Scope** · Medium

### Checkpoint after Tasks 1–2

- [ ] A clean Pi profile discovers the extension offline and in an empty folder. Host integration and the chosen prompt/proposal approach have reproducible checks.
- [ ] `npm run check` and `npm test` pass. Review any host limitation that would change the handling of private excerpts or mode behavior before enabling those paths.

## Task 3 — Open a local journey safely

Implement canonical root resolution, manifest and versioned snapshot decoding, and the first repository commit. Wire `/journey` and `/journey doctor` to a loaded fixture and a concise status view.

**Acceptance criteria**

- [ ] Empty folders have no journey files or status. A nested project resolves the correct nearest journey. Corrupt, unsupported, or escaping managed paths fail read-only and `/journey doctor` reports why.
- [ ] A valid fixture snapshot reloads in a new process. Every transaction checks expected revision inside a cross-process lock, verifies its replacement, and keeps the previous valid snapshot available upon failure.
- [ ] The status uses `setStatus`, derives from local state, and clears on absent or unreadable state. Views and status startup make zero model calls.

**Verification** · `npm run check`, `npx tsx --test tests/repository.test.ts`, and reopen a temporary fixture in Pi from its root and nested project. Exercise Windows path casing, links/junctions, and different-drive targets.

**Dependencies** · 1

**Files likely touched** · `src/index.ts`, `src/store/root.ts`, `src/store/snapshot.ts`, `src/store/repository.ts`, `tests/repository.test.ts`

**Scope** · Medium

## Task 4 — Diagnose and recover interrupted writes

Add read-only diagnostics for transaction artifacts, safe lock ownership checks, and explicit recovery of validated backups or interrupted initialization. Define the migration entry point and backup behavior for supported schema versions.

**Acceptance criteria**

- [ ] Two Pi processes cannot overwrite each other's changes. A stale expected revision or a live lock produces a recoverable conflict and leaves the active revision intact.
- [ ] Faults at temp write, flush, replacement, verification, and projection boundaries leave a valid old or new snapshot or a diagnosed read-only recovery state. Windows rename failures preserve the authoritative file.
- [ ] `doctor` does not mutate by default. Recovery, discarded staging, and any supported schema migration require explicit approval, validate identity and schema, and preserve a verified backup. Unknown schemas remain readable as diagnostics only.

**Verification** · `npm run check`, `npx tsx --test tests/recovery.test.ts`, two-process contention, child process termination during a fixture commit, and a Windows locked-file test.

**Dependencies** · 3

**Files likely touched** · `src/store/repository.ts`, `src/store/recovery.ts`, `src/pi/doctor.ts`, `tests/recovery.test.ts`

**Scope** · Medium

### Checkpoint after Tasks 3–4

- [ ] A nested fixture and a fresh session show the same revision. Corruption, conflict, and interrupted write scenarios pass without silent resets.
- [ ] `npm run check` and `npm test` pass.

## Task 5 — Collect a journey brief from an empty folder

Wire `/journey` to the cancellable native Pi wizard. Collect goal type and description, background, constraints, optional self-assessment, hours/week, duration and start date, and the preferred balance of practice and theory. Show the target path and selected model/provider.

**Acceptance criteria**

- [ ] Role, capability/stack, and project briefs work with zero documents. Invalid dates or capacity inputs produce actionable field errors.
- [ ] Cancelling any wizard step makes zero model calls and creates no Journey files. An existing parent opens its menu. Only `init --nested` can target a new child journey.
- [ ] Without interactive UI, the command returns useful status/help without opening dialogs, committing state, or starting a model call.

**Verification** · `npm run check`, `npx tsx --test tests/wizard.test.ts`, and run the wizard manually in an empty directory, a nested directory, and a noninteractive Pi launch.

**Dependencies** · 3

**Files likely touched** · `src/index.ts`, `src/pi/wizard.ts`, `src/application/setup.ts`, `tests/wizard.test.ts`

**Scope** · Medium

## Task 6 — Review selected documents before analysis

Add local candidate discovery and bounded extraction for `.txt`, `.md`, and `.pdf`. Select a maintained Node-compatible PDF parser behind the importer contract. Use the current skill's extractor behavior as a fixture reference.

**Acceptance criteria**

- [ ] Discovery inspects only the selected directory. Ambiguous files require explicit role selection, single-source and manual input work, and sources remain byte-identical. Store provenance, content hashes, and page/line spans where available.
- [ ] A selectable PDF works locally on Windows and Linux. Empty/scanned, encrypted, malformed, unsupported, and oversized inputs show specific limitations and support pasted text or a user-supplied extraction. Extraction has byte/page/time limits.
- [ ] Before analysis, preview exact source roles, extracted scope and truncation, workspace destination, selected model/provider, and what will be shared. Decline or model change invalidates that consent. Unselected sources never enter the request.

**Verification** · `npm run check`, `npx tsx --test tests/import.test.ts`, sample PDF/text runs against local-only fixtures, source hash comparisons, and a fake provider request capture.

**Dependencies** · 2, 5

**Files likely touched** · `src/pi/wizard.ts`, `src/sources/import.ts`, `src/sources/pdf.ts`, `package.json`, `tests/import.test.ts` plus the regenerated lockfile in the parser dependency change

**Scope** · Medium, with lockfile generated alongside the dependency declaration

## Task 7 — Review profile, requirements, and gaps

Stage a versioned proposal for claims, requirements, skills, and edges. Seed a small concept catalogue. Show source traceability and expose editable local `profile`, `gaps`, and `graph` views with the same validation for wizard corrections and later proposals.

**Acceptance criteria**

- [ ] Parse separate evidence and goal records, retain explicit source or learner basis, normalise aliases and IDs, and reject malformed proposals, invalid references, duplicate IDs and hard-prerequisite cycles. Keep rationale/review state for model-proposed edges.
- [ ] Deterministic gap statuses preserve unknown, claims and demonstrated skill. Approved decisions to include, waive or deprioritise gaps show affected requirements, dependent objectives, and the capacity impact known at that stage.
- [ ] Users can review and correct claims and requirements locally. A staged proposal binds to one operation and revision and supports one limited repair attempt. Declined, cancelled, or stale proposals leave the workspace unchanged.

**Verification** · `npm run check`, `npx tsx --test tests/profile.test.ts`, seeded role and project fixtures, and review a synthetic CV that describes C# experience without Python evidence.

**Dependencies** · 2, 6

**Files likely touched** · `src/application/profile.ts`, `src/domain/skills.ts`, `src/domain/concepts.ts`, `src/pi/profile.ts`, `tests/profile.test.ts`

**Scope** · Medium

### Checkpoint after Tasks 5–7

- [ ] Empty-folder and reviewed CV/job-description wizards reach an editable baseline. Cancel, failed extraction, and invalid proposals leave inputs and active workspace state unchanged.
- [ ] `npm run check` and `npm test` pass.

## Task 8 — Preview a feasible calendar plan

Use the reviewed requirements, graph, profile and preferences to propose observable objectives, activities, resource pointers and rubric criteria. Convert them into a deterministic schedule with explicit coverage and omissions.

**Acceptance criteria**

- [ ] Explicit weeks and calendar months produce distinct schedules with visible dates, bucket capacities and partial weeks. Outputs use integer minutes and handle month ends, leap years, fractional input hours, and very small budgets.
- [ ] Relevant hard prerequisites constrain scheduling. Scheduling is reproducible, rejects bad IDs or cycles, and shows required-vs-optional coverage, omitted work, unassessed skills, and any task too large for a week. Splits have an explicit reviewed proposal.
- [ ] Draft preview shows milestones, expected outputs, rubric criteria, priority, prerequisites, and total effort. Editing a reviewed gap or requirement refreshes or invalidates the preview before it can be approved.

**Verification** · `npm run check`, `npx tsx --test tests/planner.test.ts`, golden schedule fixtures for six months and 24 weeks, and a fake model proposal with under-capacity, infeasible, and over-budget variants.

**Dependencies** · 7

**Files likely touched** · `src/domain/calendar.ts`, `src/domain/planner.ts`, `src/application/planning.ts`, `src/pi/review.ts`, `tests/planner.test.ts`

**Scope** · Medium

## Task 9 — Activate the approved first plan

Connect the staging and approval flow to durable initialization. Activate the first snapshot only after review. Allow explicit recovery of interrupted drafts and show the new local menu, path and status.

**Acceptance criteria**

- [ ] Only local confirmation can activate the reviewed plan. Rejection, failed validation, missing approval, and concurrent initializers leave no incomplete active journey. The manifest is published after the validated snapshot.
- [ ] The new workspace reopens from an independent Pi session with the same active schedule and current progress. A staging failure can be diagnosed and explicitly resumed or discarded.
- [ ] `/journey path` displays the persisted schedule, dependencies, milestones and exclusions without a model call. Optional `AGENTS.md` creation is absent-only and explicit.

**Verification** · `npm run check`, `npx tsx --test tests/initialization.test.ts`, and run empty-folder initialization, rejection, and restart with fake proposals. Interrupt before and immediately after manifest publication.

**Dependencies** · 4, 8

**Files likely touched** · `src/application/setup.ts`, `src/store/repository.ts`, `src/pi/review.ts`, `src/pi/path.ts`, `tests/initialization.test.ts`

**Scope** · Medium

## Task 10 — Render the local dashboard and portable reports

Generate Markdown views for the dashboard, profile, skills, gaps, curriculum, and progress. Add `/journey export`, status refresh after mutations and session starts, and the optional next-action widget.

**Acceptance criteria**

- [ ] `/journey` and the view shortcuts work locally, with status in Pi's built-in slot and a hideable fallback widget. Resume/reload refreshes state, and headless modes suppress TUI output and work through plain-text status where supported.
- [ ] UTF-8 Markdown exports are reproducible for one revision, report staleness after failed rendering, and recover on retry. Existing or edited files require a chosen destination or explicit reviewed replacement. Corrections enter through commands rather than direct projection edits.
- [ ] Originals, notes, projects and configuration survive export and regeneration; outputs use portable links and omit raw sources, raw assessment evidence, and private metadata by default.

**Verification** · `npm run check`, `npx tsx --test tests/projections.test.ts`, golden Markdown snapshots, injected render failure and collision fixtures, and Pi smoke with default/custom footer and without UI.

**Dependencies** · 9

**Files likely touched** · `src/markdown/render.ts`, `src/markdown/publish.ts`, `src/pi/views.ts`, `src/pi/status.ts`, `tests/projections.test.ts`

**Scope** · Medium

### Checkpoint after Tasks 8–10

- [ ] A reviewed role or project plan activates and survives closing Pi. All inspect/edit entry points use the persisted plan and the export repairs stale projections without changing the state revision.
- [ ] `npm run check` and `npm test` pass. Inspect the first curriculum and confirm the deadline, capacity, and exclusions match the brief.

## Task 11 — Teach the selected activity in Pi chat

Derive ready activities and implement `/journey next` with lazy lesson generation, start/resume, and the three prompt modes. Adapt the existing coaching loop to the selected objective and bounded Journey context.

**Acceptance criteria**

- [ ] `next` selects the first ready activity or resumes the current one. Failed generation is retryable without duplicate lesson IDs, lost progress, or abandoned active lessons. Lesson outputs are collision-safe and versioned by activity/objective.
- [ ] The three modes produce the expected context and tool behavior. An ordinary turn gets no raw CV or full curriculum. Restart, compaction, and `/reload` preserve active learning state and repeated turns stay within the routine context budget.
- [ ] On the same synthetic prompts, compare the baseline and tutor policies for scope, teaching quality, diagnostic choices, hints before solutions, and evidence honesty. Record results and tighten the policy if it misses the criteria.

**Verification** · `npm run check`, `npx tsx --test tests/tutor.test.ts`, capture provider requests for all modes, and run an actual Pi session from first lesson through close/reopen. Include a lesson for a non-coding role or project deliverable.

**Dependencies** · 2, 10

**Files likely touched** · `src/pi/prompt.ts`, `src/pi/tutor.ts`, `src/application/lessons.ts`, `src/domain/readiness.ts`, `tests/tutor.test.ts`

**Scope** · Medium

## Task 12 — Record time and reviewed completion

Implement `/journey log`, `/journey done`, local progress metrics, and notes/project associations. Store progress operations with revision checks and update Markdown and status from the committed snapshot.

**Acceptance criteria**

- [ ] `log 45m` updates explicit study time for the selected activity exactly once per accepted command. Invalid durations, missing activities, and retry conflicts leave totals intact. Elapsed chat time has no effect.
- [ ] `done` shows a review and records completion/skips and any user-confirmed quality for self-reported work. The learner can associate notes/projects by validated root-relative reference without modifying those files. Completion does not raise an assessed skill level.
- [ ] Local status and progress show count and effort-weighted completion of the active plan, accepted skill coverage, unknown and claimed-only skills, actual vs planned minutes, next eligible work, and schedule pressure with version and assumptions.

**Verification** · `npm run check`, `npx tsx --test tests/progress.test.ts`, and manually log, decline completion, accept self-report, and reopen with the same totals. Compare active-plan metrics for zero, skipped, and completed activities.

**Dependencies** · 11

**Files likely touched** · `src/pi/views.ts`, `src/application/progress.ts`, `src/domain/progress.ts`, `src/markdown/render.ts`, `tests/progress.test.ts`

**Scope** · Medium

## Task 13 — Assess a submitted exercise against its rubric

Implement `/journey assess` and scoped natural-language proposals for assessments and profile claims. Allow the learner to select an answer or artifact, review criterion-level outcomes, and accept or request revisions.

**Acceptance criteria**

- [ ] Attempts and evidence bind to the reviewed activity, rubric and artifact version, retain reasons and assistance, and distinguish read, inspected, and executed. A stale or changed submission requires re-review before approval.
- [ ] Invalid, stale or cancelled proposals cannot add evidence or alter progress. Accepted evidence updates skills only when the criteria support the proposed depth and independence. Self-report and assistant-authored work stay labelled.
- [ ] Scoped natural-language claims and assessment requests stage through the same reviewable path. Immutable attempts remain available after close/reopen, and sanitized assessment Markdown renders from accepted records.

**Verification** · `npm run check`, `npx tsx --test tests/assessment.test.ts`, a fake-provider rubric proposal, and a manual Pi flow using a synthetic learner answer, an unexecuted code artifact and an assistant-assisted attempt.

**Dependencies** · 7, 11, 12

**Files likely touched** · `src/pi/assessment.ts`, `src/application/assessment.ts`, `src/domain/evidence.ts`, `src/markdown/render.ts`, `tests/assessment.test.ts`

**Scope** · Medium

### Checkpoint after Tasks 11–13

- [ ] Run the full initialize → learn → submit → review → reopen → continue flow with a synthetic role and a small project. Progress and teaching context are correct after reopening and compaction.
- [ ] `npm run check` and `npm test` pass. Review the rubric, privacy behavior, and tutor comparison before release hardening.

## Task 14 — Replan without losing evidence

Handle goal, availability, prerequisite, and evidence changes through `/journey replan` and natural-language staging. Preserve prior plans, attempts, and evidence, then recalculate the active schedule and progress.

**Acceptance criteria**

- [ ] Preview reports kept, added, moved, replaced, removed, and still-blocked work with scope and capacity impact. Reject or stale revision leaves the current plan intact.
- [ ] Accepted revision retains stable IDs for unchanged work, archives removals and preserves past schedules/evidence. New or altered criteria only keep prior satisfaction where linked evidence still qualifies.
- [ ] Active indicators use the new plan version and denominator. Logs and accepted evidence remain visible, while newly blocked and ready activities are recalculated.

**Verification** · `npm run check`, `npx tsx --test tests/replan.test.ts`, run a 10h→5h fixture with an old rubric and prior evidence, and simulate a concurrent edit between diff preview and approval.

**Dependencies** · 8, 12, 13

**Files likely touched** · `src/application/replan.ts`, `src/domain/plan-diff.ts`, `src/pi/review.ts`, `src/markdown/render.ts`, `tests/replan.test.ts`

**Scope** · Medium

## Task 15 — Verify learning sources and submitted work on request

Connect opt-in learning resource checks and evidence verification to the learner's selected tools. Use a source ledger for support and limitations, and require the reviewed artifact or research scope for each operation.

**Acceptance criteria**

- [ ] Explicit resource lookup uses safe topic-only queries, prefers official sources, and records URLs and accessibility where checked. If no research tool is available, resources are marked unverified. CV text, notes, and private summaries never enter public queries.
- [ ] Controlled artifact verification records scope, observed output, and execution status from actual checks. Untrusted files and submissions cannot expand tool scope or commit state through Journey operations.
- [ ] Synthetic source and submission markers confirm private data handling across prompts, tool calls, sessions, public research, Markdown exports, and unrelated folders. Logs and diagnostics are metadata-only by default.

**Verification** · `npm run check`, `npx tsx --test tests/verification.test.ts`, run controlled local assessment commands in an isolated fixture, and capture fake endpoint queries and Pi requests with explicit leak-marker assertions.

**Dependencies** · 6, 13

**Files likely touched** · `src/application/verification.ts`, `src/pi/verification.ts`, `src/sources/research.ts`, `src/application/assessment.ts`, `tests/verification.test.ts`

**Scope** · Medium

## Task 16 — Verify and document the installable MVP

Exercise the package as a learner sees it on Windows and Linux. Document supported host versions, installation/removal, command behavior, privacy, workspace ownership, recovery, and a synthetic example journey.

**Acceptance criteria**

- [ ] Clean-profile local and packed package installs expose `/journey` in an empty directory. Restart, offline startup, noninteractive launch, compact/resume/reload, and default/custom footer scenarios are verified against the pinned host. Run a controlled real-provider smoke separately.
- [ ] Complete a realistic CV/job journey and a manual goal. Verify text-based PDF and fallback, source byte identity, approved initialization, lazy lesson, review, evidence, restart, replan, and recovery. Confirm unrelated work continues through normal Pi entry points.
- [ ] README commands and paths match the package, the shipped example contains synthetic data, and test/package outputs exclude private workspace artifacts. Existing curriculum validator tests and example validation still pass.

**Verification** · `npm ci`, `npm run check`, `npm test`, `npm pack --dry-run`, isolated manual Pi smoke, and `python -m unittest discover -s job-preparation-curriculum/scripts -p 'test_*.py'` plus `python job-preparation-curriculum/scripts/validate_curriculum.py job-preparation-curriculum/assets/obsidian-example.md` from the repository root. If the Windows sandbox repeats the Python temporary-directory issue, run the regression suite with writable test fixtures and record the environment used.

**Dependencies** · 14, 15

**Files likely touched** · `README.md`, `examples/role-journey.md`, `package.json`, `tests/release-smoke.test.ts`

**Scope** · Medium

### Checkpoint after Tasks 14–16

- [ ] The complete MVP works on the documented host versions. The release matrix covers the design's acceptance tests and Windows/Linux storage recovery.
- [ ] The package typechecks and all automated tests pass. A reviewer can run the documented example and reproduce the install and recovery checks before any publication.

## Setup and selected-model follow-up

### Task 17 — Run drafts as Pi prompts

- [x] Planning, lesson generation, assessment, and model-assisted replanning accept locally validated JSON from the selected Pi model without declaring a proposal tool.
- [x] Reviewed text and drafts stay out of stored chat history. Invalid output gets one repair, and workspace updates still require learner review.

Verify with `npm run test:pi`. Depends on the existing proposal flow. Expected scope is `src/model.ts`, its extension wiring, and `tests/pi.test.ts`.

### Task 18 — Infer the Journey display title

- [x] Setup has no target-outcome prompt. The baseline draft supplies a short title from the reviewed brief and source material, with a generic title when they are sparse.
- [x] The saved goal remains readable using the existing snapshot schema, and the inferred title appears in local views.

Verify with `npm run test:pi`. Depends on Task 17. Expected scope is `src/setup.ts`, `src/schema.ts`, and `tests/pi.test.ts`.

### Task 19 — Default the date to today

- [x] Setup prepopulates today's local date, and either accepting it or changing it produces the chosen calendar start.

Verify with `npm run test:pi`. Builds on the revised setup in Task 18. Expected scope is `src/setup.ts`, the shared calendar logic, and `tests/pi.test.ts`.

### Follow-up checkpoint

- [x] `npm run check`, `npm test`, and `npm pack --dry-run` pass. The README describes the setup and model behavior. The Windows sandbox skipped the existing cross-process lock test. The Pi integration test used a synthetic provider and a selected virtual model.
