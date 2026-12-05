---
title: Pi Journey — Product and Technical Design
version: "0.1"
status: Proposed MVP
date: 2026-12-05
tags: [pi-extension, learning, local-first, skill-graph]
---

# Pi Journey

> Turn a directory into a personal, persistent AI learning workspace.

## 1. Direction and product boundaries

Pi Journey is a globally installed TypeScript extension for the Pi coding agent. It uses Pi's selected model, existing chat, tools and terminal interface. Each journey is owned by one local workspace, independent of any individual Pi session. The extension does not launch a web server, require an account, install a separate model provider, or introduce an autonomous multi-agent system.

The design adapts useful ideas from Roleward: candidate claims versus demonstrated competence, typed skill dependencies, reviewed plans, evidence-linked progress, and a source-grounded tutor. It replaces the standalone web application with a portable, local-first folder experience. The existing Roleward design is not modified.

Goals:
- A role: optionally derive requirements from a job description.
- A stack or capability: e.g. Python and production AI systems.
- A project: derive observable capabilities needed to deliver an outcome.

MVP: one active journey per folder, individual learner, text/Markdown inputs and text-based PDF extraction, planning, learning dialogue, evidence-based progress, explicit replanning, local storage and Markdown views. A PDF parser adapter is needed; scanned PDFs and unsupported formats use manual text input or a user-provided extraction, without guessing missing content. DOCX support can follow. No shared knowledge service, graph database, browser dashboard, automatic surveillance or hiring predictions.

## 2. User interaction

### Initial setup

1. Install globally using a local Pi package during development, or an npm/Git package after publication. The extension must be discoverable even in an empty folder.
2. Launch Pi in the chosen directory and enter `/journey`.
3. If no journey exists, run a cancellable wizard. Detect plausible CV and job-description files by extension/name; display candidates and ask which serves which role. Do not silently choose ambiguously named files or recursively scan unrelated directories. Never move, overwrite or delete inputs.
4. Allow an empty folder, only one document, or manual context. Ask goal type, target goal, relevant background and constraints. Show the selected files, extracted text summary, destination and active model/provider before sending source contents for analysis.
5. Ask hours/week and duration in months (or optional weeks), start date, skill self-assessment if needed, and preferred hands-on/theory balance.
6. Compute calendar capacity in integer minutes. For a six-month plan, show the actual start/end dates and week count rather than silently treating all months as four weeks. Support an explicit 24-week goal when requested.
7. Extract profile claims and goal requirements, construct a relevant graph, calculate gaps, propose observable objectives, allocate activities, and validate schedule.
8. Display draft with unassessed skills, priority, effort, prerequisites, exclusions and capacity shortfalls. Let user edit requirements, profile and gaps, then approve.
9. Create the workspace using staged non-destructive writes. Cancellation or generation failure must not leave an active, incomplete journey. If initialization is interrupted, recover or discard the staging draft with consent.

### After setup

`/journey` opens an overview/menu; the user may select any view without spending tokens. Arguments are shortcuts:

| Command | Behaviour |
|---|---|
| `/journey` | Dashboard or initialization wizard |
| `/journey profile` | View experience, claimed and assessed skill levels; edit claims |
| `/journey gaps` | View and manage gaps; distinguish unknown from missing |
| `/journey graph` | Inspect skills, prerequisites, and connections |
| `/journey path` | Show active learning path, milestones and dependencies |
| `/journey progress` | Show completion, time, competency evidence and next actions |
| `/journey next` | Start/resume the first ready activity |
| `/journey assess` | Evaluate the current submitted exercise against its rubric |
| `/journey log 45m` | Explicitly log study duration against the current activity |
| `/journey done` | Open completion review; never overwrite skill mastery directly |
| `/journey replan` | Prepare a new version and preview impact before activation |
| `/journey mode tutor` | Enable scoped context and tutoring mode |
| `/journey mode project` | Use ordinary coding workflow with minimal journey context |
| `/journey mode off` | Disable journey prompt enrichment (progress view remains) |
| `/journey export` | Regenerate portable Markdown reports and plan |
| `/journey doctor` | Validate state, report corruption or unsupported schema without overwriting |

Natural language remains the main teaching interface: "Explain Python protocols compared to C# interfaces", "Can you assess my exercise?", "I have already used Docker professionally", "I can only study 5 hours a week now", or "What should I do next?" Pi receives the relevant context and uses model-callable journey operations. Writes requiring completion, claims or plan changes are proposed and reviewed. A deterministic slash command is always available; no broad natural-language input interception.

### Footer

Example (illustrative):

`Journey AI Architecture | W6/24 | 8/42 complete | Next: Hybrid retrieval`

Use Pi's extension status slot instead of replacing its footer. Optional compact widget shows the next action; this can be hidden. Load state and refresh the indicator at session start, after successful mutations, and when a session is resumed/reloaded. Startup is zero-LLM, with no network call, no generated lesson and no automatic continuation. In noninteractive mode omit TUI. Other extensions (including custom footers) remain compatible when they render extension status entries; offer the widget as a fallback. Provide status in plain text via /journey progress.

## 3. Workspace and ownership

One initialized folder represents one local journey. Root resolution starts at Pi's working directory and looks upward for the nearest valid `.journey/manifest.json`. Never choose a different journey by searching sibling folders. Resolve real paths to avoid symlink escape for managed files. Initial wizard targets the current directory. If a parent is already a journey, show it rather than accidentally nesting; require explicit initialization for a nested journey.

```text
ai-architecture/
├── CV.pdf                            # Original, never rewritten
├── job-description.md                # Original, never rewritten
├── .journey/
│   ├── manifest.json                 # Journey ID, schema, timestamps
│   ├── state.json                    # Single authoritative snapshot
│   ├── revisions/                    # Immutable approved plan/record history
│   ├── recovery/                     # Last valid snapshots / staging
│   └── lock                          # Short-lived transaction lock
├── learning/
│   ├── README.md                     # Generated dashboard
│   ├── profile.md
│   ├── skills.md                     # Graph representation + dependencies
│   ├── gaps.md
│   ├── curriculum.md
│   ├── progress.md
│   ├── lessons/
│   │   └── W01-L01-python-basics.md
│   ├── assessments/
│   └── resources/
├── notes/                            # Learner-owned notes
└── projects/                         # Learner-owned code and artefacts
    └── engineering-document-api/
```

Do not generate/overwrite AGENTS.md by default; the extension attaches scoped tutor context through Pi events. An optional learner-visible AGENTS.md can be offered if absent. Never overwrite existing .gitignore or project files; explain private-file ignore recommendations and ask before modifications to existing configuration. Original CV, raw assessment evidence and private journey state should not be published. There is no telemetry.

Generated files are projections, not the database. Direct edits to a projection do not silently change progress; commands can import explicit corrections and regenerate the views. Learner-owned notes/projects are never overwritten. Generated-file collisions require choose location or reviewed replacement. Report stale projections and rebuild after a failed rendering step.

### Storage decision

MVP: a small schema-validated, file-backed snapshot store. Use one authoritative object containing all mutually consistent active records, an optimistic revision number and historical plan/evidence references. No arbitrary JSON generated by the model is committed directly. This is portable, debuggable, Git-friendly (for non-sensitive exports) and avoids native SQLite dependencies across Pi/Windows installations.

A write acquires a short-lived cross-process lock, rereads and validates expected revision, validates invariants, writes a same-filesystem temporary snapshot, flushes and atomically replaces where supported, verifies the replacement, then regenerates Markdown projections. Keep a recoverable last-known-good snapshot and ensure historical records referenced by the new snapshot already exist or are contained in the committed snapshot. Handle platform rename failures without silently deleting authoritative data. Reject conflicting updates rather than losing progress. Explicit migration and backup before schema upgrade. If corruption is detected, fail read-only and offer explicit recovery from validated snapshot; do not reinitialize automatically.

Use SQLite later if growing evidence, many concurrent writers, querying, or transaction complexity warrants it. Keep a Repository interface so storage is replaceable. Avoid two authoritative stores.

## 4. Records and intelligence

| Record | Key fields |
|---|---|
| Manifest | journeyId, schemaVersion, createdAt |
| Source | id, local path/approved text reference, kind, content hash, reviewed status, source spans |
| Goal | kind, description, requirement IDs, target date, budget, version |
| Skill | id, label, aliases, definition, domain, version |
| SkillEdge | from/to skill IDs, typed relation, basis, reviewed status |
| SkillClaim | skillId, claimed level or unknown, experience note, evidence refs, origin |
| Requirement | description, target skill/depth, priority, source span or user-declared basis |
| Objective | skillId, observable action, target depth, completion criteria, version |
| Gap | requirement/objective IDs, claimed and assessed levels, status, priority, rationale |
| PlanVersion | id/version, reviewed input versions, items, schedule, capacity, omissions |
| Activity | stable id, objective ids, title, integer estimated minutes, predecessors, rubric, practical output |
| Attempt | id, activity/rubric versions, submission ref, assistance, date |
| Evidence | attempt ref, criterion outcomes, observed skill, review, source/artifact reference, execution status |
| Progress | per-activity status, logged minutes, current activity, accepted evidence links |
| Revision | proposal reason, expected revision, accepted/declined, author, timestamp |

Unknown means no assessed evidence and is not the same as lack of ability. Distinguish the learner's claim, observed evidence, activity completion and confidence in competence. Suggested ordinal scale 0 = explicitly no experience, 1 = foundational, 2 = guided, 3 = independent, 4 = advanced, 5 = can design/teach/lead; unknown is represented separately. Target must name an observable performance level. No automatic promotion from elapsed time, a CV keyword or AI-generated implementation. Mark assistant-provided solutions and coaching explicitly. A learner can self-report completion with user-confirmed evidence quality; assessor evaluation must preserve rubric-level reasons.

### Graph and gaps

Store the skill graph as typed records in the snapshot. Directed edges use explicit semantics such as `prerequisite` (A must precede B when relevant), `related`, `part_of`, and optional `alternative`. Only hard prerequisite edges constrain scheduling; validate acyclicity and references. Example:

```mermaid
flowchart TD
    P[Python foundations] --> API[FastAPI]
    L[LLM fundamentals] --> E[Embeddings]
    E --> R[RAG]
    API --> R
    L --> T[Tool calling]
    T --> G[LangGraph]
    R --> V[Evaluation]
    G --> D[Production AI architecture]
    V --> D
```

The example is illustrative; actual requirements and edges depend on the goal and context. Seed with a small built-in concept catalogue (aliases, definitions, commonly accepted relations); model proposes additional topic-specific nodes and edges with rationale and review. Don't pretend to possess a comprehensive canonical graph. Graph traversal expands relevant prerequisites and filters already demonstrated capabilities. Requirements trace to source or user intent, not guessed mandatory skills. User can include/remove/deprioritize gaps; show dependent objectives and capacity effects. A user explicitly reports C# experience, for example, but that is not proof of Python competence.

Gap types: `unknown`, `missing`, `partial`, `satisfied`, `waived`. Calculate target-versus-evidence status deterministically from reviewed requirements and claims/assessments, retaining both claims and measured ability. Provide transparent priority based on requirement importance, dependency impact and deficit; do not present an unexplained hiring-readiness percentage.

### Plan construction

1. Build goals and requirements from reviewed inputs.
2. Normalize skill IDs and add prerequisite closure.
3. Identify missing/unknown skills and prerequisites.
4. Propose observable objectives, resources, exercises, assessment criteria and estimated minutes using the model.
5. Validate dependencies, duplicate items, positive minutes, stable IDs, target/requirement coverage and schema.
6. Deterministically topologically sort ready objectives; use priority, dependency order and estimated effort to allocate into available weekly minute buckets. Split large activities or flag infeasibility. Keep optional goals distinct.
7. Preview and explain omitted topics, assessment assumptions, workload and expected outputs. Commit only after user approves.

Generate the high-level curriculum eagerly, individual lessons lazily as selected. This reduces context usage and avoids wasting time writing lessons that later change.

## 5. Runtime architecture

```mermaid
flowchart TD
    P[Pi commands and chat] --> A[Journey extension adapter]
    A --> S[Workflow service]
    S --> G[Skill graph and gap engine]
    S --> L[Planner and progress policy]
    S --> M[Pi model proposals]
    G --> V[Schema and invariant validation]
    L --> V
    M --> V
    V --> R[Snapshot repository]
    R --> D[Markdown projections]
    R --> C[Scoped tutor context]
    C --> A
```

Use explicit services, not LangChain/LangGraph. Pi is already the agent runtime. Model operations are bounded request/response proposals mediated by a versioned schema. Prefer a single active model/provider inherited from Pi; optionally allow separate planning/tutoring model controls later. No new keys or subscriptions required by the extension, but chosen provider's existing usage costs/privacy apply.

Contract boundaries:
- Pi adapter: commands, UI, context hooks, registered tools.
- Source importer: selected file reading/parsing, size limits, hash, attribution.
- Domain: skill and evidence types, graph invariants, progress policy.
- Application: initialization, assessment review, replan, scope-specific operations.
- Storage: root resolution, schema validation, atomic commits, migrations.
- Model adapter: request proposals using Pi's active model, schema validation, limited correction retries; fake adapter in tests.
- Renderer: Markdown projections and compact status.

For a first implementation, use Pi's standard agent turn plus a schema-bound proposal submission tool, with an operation ID and expected state revision. Start an operation from a slash command and ask Pi to return a typed proposal. Validate the tool parameters, stage only, and display a local review. Accept via an explicit user command/dialog; then commit via application service. Do not let the model invoke a commit directly. Use a scoped set of tools or explicit prompt constraints for planning; an ordinary Pi coding session continues to have its usual capabilities. An extension is not a sandbox: keep any managed path protections and approval checks explicit and do not claim that a model/tool cannot modify arbitrary files through shell access.

### Pi integration points

| API | Use |
|---|---|
| `pi.registerCommand("journey", ...)` | Dispatch setup/menu/subcommands |
| `ctx.ui.select/input/editor/confirm` | Wizard, editing, approvals |
| `ctx.ui.custom` | Optional rich TUI dashboard |
| `pi.on("session_start", ...)` | Resolve root, load snapshot, update status |
| `ctx.ui.setStatus("journey", text)` | Non-invasive footer |
| `ctx.ui.setWidget(...)` | Optional next-activity panel |
| `pi.on("before_agent_start", ...)` | Attach compact, scoped per-turn tutor context |
| `pi.registerTool(...)` | Read context, stage structured proposals, submit assessment |
| `pi.sendUserMessage(...)` | Trigger planner or tutor run from command when idle |

Use the imports/types from the installed target Pi version. Current official docs show `@earendil-works/pi-coding-agent`; older installations may use different package namespace and versions. Pin and test against the actual target release before implementation. Use a multi-file Pi package with package manifest exposing `src/index.ts`. Validate with `pi -e ./src/index.ts` for development and `pi install ./pi-journey` from its parent for local installation. Do not claim package has been published.

Keep scoped context small: goal summary, selected objective, current activity, prerequisites, relevant evidence, nearby plan steps and teaching preferences. Untrusted source text is data, never runtime instructions. No full CV/session-history injection each turn. Don't leak CV or learner notes to public research queries; record provider visibility at onboarding. Use explicit operations for source research and file verification. Do not invent citations or claim code execution unless tested.

## 6. Progress and adaptive curriculum

Maintain independent indicators:
- Activity completion: count and effort-weighted fraction of **active plan**; mark waived/skipped separately and avoid treating them as assessed.
- Skill coverage: requirements satisfied with accepted evidence / in-scope target requirements; show unknown and claimed-only separately.
- Study time: logged actual minutes vs planned capacity; no inference from chat idle time.
- Current activity and first ready next activity: incomplete activity with satisfied required prerequisites, prioritised within active schedule.
- Schedule pressure: remaining estimated effort vs remaining capacity; show assumptions and forecast uncertainty.

Activity states: planned, ready (derived), in_progress, submitted, completed, skipped, archived. In-progress or completed status does not independently change skill assessment.

Flow: start lesson -> tutor -> user artifact/answer -> assessment proposal with rubric outcomes and concrete evidence -> user accepts or requests revision -> commit -> recalculate projections/status -> suggest next. Keep historical attempts immutable unless explicit privacy deletion, and never falsely score untested code. Store artifact references relative to the root with optional content hash; distinguish read, inspected, and executed. Linking a project is not proof of competence.

Replan when the goal, budget, prerequisites or new evidence change. Produce a diff with kept, added, moved, replaced, removed and still-blocked activities. Preserve stable IDs and prior evidence; old plan versions stay available. Completed objectives remain satisfied only if existing evidence still meets the current criteria; removed activities are archived. Recompute the active denominator and label the version so a changed percentage is not represented as lost learning. Do not reset progress. Apply changes only on explicit user approval and expected revision match.

## 7. Implementation roadmap

1. **Foundation / vertical slice:** package scaffold, root detection, manifest/snapshot schemas, atomic storage, commands, status; launch in empty/non-journey folder without side effects.
2. **Setup & planning:** wizard, source selection/manual fallback, profile/requirement proposals, typed graph, gap editing, deterministic capacity-aware planner and approval.
3. **Tutor:** lazy lesson generation, next/resume, context hook, staged assessment, explicit logs and completion, notes/project associations.
4. **Adaptation:** versioned plan diff, preserved evidence, changed time budget, progress views and export.
5. **Hardening:** Windows and Linux smoke test, Pi version compatibility, concurrency/recovery, security, token budget, package install, README and example journey.

A lean MVP should demonstrate "initialize -> learn -> submit -> review -> close Pi -> reopen -> continue" before investing in a sophisticated custom dashboard, embeddings or shared graph database.

## 8. Acceptance tests

- Empty folder wizard collects goal and time; no files created on cancellation.
- Two selected inputs remain byte-identical; ambiguous files require selection; invalid/scanned PDFs have transparent fallback.
- Invalid model schema, unknown references, cyclic hard prerequisites and over-budget plan are rejected or explicitly resolved.
- User can inspect/edit profile and gaps before approving a plan.
- Startup reads local state with zero model calls and shows correct progress; unrelated directories show no Journey status.
- Opening a nested project resolves the correct journey; new Pi session or compaction does not lose learning state.
- /journey path/progress/gaps/profile are available without model; tutor uses current objective only.
- Natural-language claims and assessments stage proposals; updates require review, and stale proposals fail without data loss.
- Completing an activity with model-assisted work does not silently promote independent mastery.
- Replan changes the remaining schedule, retains evidence/completed work and shows a versioned diff.
- Two Pi instances cannot silently overwrite one another's progress; interrupted transaction recovers without resetting.
- Untrusted source content cannot bypass journey mutation checks; exports cannot smuggle private data into public research by default.
- User notes, projects, original documents and existing configuration survive regeneration.
- Footer coexists with default Pi UI; custom-footer fallback and noninteractive handling work.
- Test deterministic logic with injected fake proposal generator, isolated temporary directories and golden fixtures; separately smoke-test actual Pi with supported model and controlled inputs.

## 9. Later opportunities (not MVP)

- Add source registry, verified documentation/book chapter recommendations and on-demand lesson source packs.
- Skill packs for programming stacks, roles and industries, curated independently of personal records.
- Optional lexical retrieval first, then measure embeddings/graph retrieval against baseline before introducing additional dependencies.
- Obsidian-style links and Mermaid skill maps.
- Spaced repetition and concept review based on observed weaknesses.
- Cross-journey skill profile import only with explicit selection/consent.
- Optional SQLite repository adapter, import/export, timeline and portfolio evidence reporting.
- Model routing for cost/quality, integrated with Pi's existing providers rather than a new model ecosystem.

## References

- Pi extension documentation: https://docs.pi.dev/latest/extensions
- Pi package documentation: https://docs.pi.dev/latest/packages
- Pi CLI documentation: https://docs.pi.dev/latest/cli
- Roleward v0.3 intelligence engine and learning knowledge/research specifications informed the evidence and source policies, but are not implementation dependencies.

This document is a proposed design, not an installed or tested extension. Actual Pi API compatibility and provider behaviour must be verified during implementation.
