# Pi Journey

Pi Journey turns a folder into a learning workspace. Use Pi chat for tutoring, local commands for reviewing a curriculum, and criterion-level evidence to track progress independently of the chat session.

## Install from this checkout

Pi 1.8.0 and Node 22.19.0 or newer are required. Run `npm ci` inside `pi-extension/`. From the repository root, run `pi install ./pi-extension`. Pi adds the package to your personal configuration. Launch Pi in your chosen learning folder and enter `/journey`.

During development, run `pi -e ./src/index.ts` from `pi-extension/`. To test without changing your personal Pi configuration, pass `--agent-dir <temporary-profile>` to Pi. `pi remove ./pi-extension` removes the local package registration. Your learning data stays in the journey folder.

For an example brief and a complete walkthrough, see [Synthetic project journey](examples/role-journey.md).

## Commands

| Command | Action |
| --- | --- |
| `/journey` | Start setup in a new folder, or go straight to the current lesson in an existing journey. |
| `/journey menu` | Open the command menu. |
| `/journey init --nested` | Start a distinct journey at the current child folder. |
| `/journey profile`, `gaps`, `graph`, `path`, `progress` | Read local views. Add `edit` after `profile`, `gaps`, or `graph` to review corrections. |
| `/journey next` | Show the current or first ready lesson in chat and enable tutor mode. |
| `/journey assess`, `log 45m`, `done` | Review an answer or artifact, record time, or review completion or skipping. |
| `/journey replan`, `review` | Preview a revised plan or review a request staged by tutor chat. |
| `/journey mode tutor`, `mode project`, `mode off` | Choose how Pi receives Journey guidance in this session. |
| `/journey export`, `widget`, `agents` | Regenerate reports, toggle the top-right progress bar, or explicitly create an absent `AGENTS.md`. |
| `/journey link`, `research` | Associate an existing local note or project, or check an official documentation URL. |
| `/journey doctor`, `cancel` | Inspect workspace health or cancel an in-progress Journey operation. |

Use native Pi dialogs for editing and review. The editor also displays complete previews. Close a preview to return to the surrounding menu. Changes typed into a preview are discarded. Use the explicit edit actions to propose changes.

Put a clearly named `job-description.md` or `job.txt` in the folder, alongside an optional `CV.pdf` or `resume.txt`. Run `/journey`, enter a duration such as `8 weeks` or `3 months`, then enter your study hours per week. The duration prompt lists the sources and selected Pi model. Press Enter on either prompt to use its default of six months or ten hours per week. The start date is today in your local time zone. When there is no clear job file, choose an existing source or paste a learning goal.

Journey runs the original job-preparation skill to produce `learning/obsidian.md` with the eight curriculum sections and three appendices. It validates the note, converts the published week assignments, deliverables, and checks into Journey's JSON state, then saves both and opens the first lesson. Use `/journey path` for the saved schedule and `/journey replan` to change the dates, hours, or scope afterward.

The top-right progress bar shows setup and lesson generation stages, then shows how many activities you have completed. Use `/journey widget off` to hide it for the current session.

The closest journey above Pi's working directory owns the session. Opening Pi in a folder with a saved current lesson shows it in the terminal and enables tutor mode without a model request. `/journey` and `/journey next` open the current lesson or start the first ready one. The lesson shows the outcome, teaching body, worked example, and practice checklist. A Markdown copy is available under `learning/lessons/`.

Tutor mode uses the tutor prompt from Appendix B of the saved note as system guidance, with current progress supplied by Journey. Use `/journey mode project` for ordinary coding and `/journey review` when chat stages a change. Pi may have its own update and catalog activity. Use `--offline` to suppress that startup traffic.

## Files and model visibility

`.journey/` contains the authoritative snapshot, plan versions, evidence, and local recovery material. Store it on a local filesystem with normal file locking and atomic replacement. `learning/` contains derived Markdown reports, lessons, and sanitized assessment summaries. Existing user edits and unrelated files require a reviewed replacement or another destination. Git ignore settings, original inputs, notes, and projects are under your control. Consider excluding privately owned data and original sources before publishing a workspace.

Setup sends bounded excerpts from the listed files to Pi's selected provider after you submit the duration and weekly study hours. The PDF reader supports selectable-text files up to 12 MiB and 40 pages. For scanned, encrypted, oversized, or unreadable goal files, paste an accessible extraction.

During research, Journey derives short public queries about competencies, documentation, and books. It searches Bing's RSS results and asks the curriculum model to call `journey_webfetch` in Pi. That tool reads selected public HTTPS pages through Journey's bundled MCP fetcher. It takes an empty argument object and receives the previously selected URLs and short topics internally. When a model skips the call, Journey reads the pages and supplies the excerpts directly. Appendix C cites the pages used and records access limits. Use `/journey research` to check an individual supported URL and record accessibility.

Planning, lesson generation, and assessment use Pi's selected model. Journey validates the Obsidian note and JSON responses locally and requests one repair when validation fails. Each model request gets up to ten minutes, including the repair request if needed. Pi sends the inputs scoped to that request with tools disabled for drafting. The session history records a brief status message for a draft. Provider retention and billing follow your Pi model configuration. Ordinary tutor chat uses Pi's conversation history. Switching to `off` stops new Journey prompt enrichment.

Use assessment's explicit verification option to run a command you choose and review locally. Journey records its actual exit status and bounded output. Self-report, assistant-provided solutions, assessed evidence, and completed activities are tracked independently.

## Recovery and verification

`/journey doctor` reports invalid data, unsupported schema versions, and stale Markdown views. `doctor --recover` offers a validated backup or interrupted initial draft. `doctor --discard` discards a validated, interrupted initial draft. `doctor --unlock` can release a lock after its owner is verified to have exited. Keep a copy of the workspace before manual repair or moving to a different schema version. This release creates schema 1.

Run `npm run check`, `npm test`, and `npm pack --dry-run` in `pi-extension/`. `npm run test:pi` exercises the actual Pi SDK through a synthetic provider. Package tests and examples use synthetic inputs. For a live model check, select a configured model in Pi and use a scratch folder with the example brief.
