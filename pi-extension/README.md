# Pi Journey

Pi Journey turns a folder into a learning workspace. Use Pi chat for tutoring, local commands for reviewing a curriculum, and criterion-level evidence to track progress independently of the chat session.

## Install from this checkout

Pi 1.8.0 and Node 22.19.0 or newer are required. Run `npm ci` inside `pi-extension/`. From the repository root, run `pi install ./pi-extension`. Pi adds the package to your personal configuration. Launch Pi in your chosen learning folder and enter `/journey`.

During development, run `pi -e ./src/index.ts` from `pi-extension/`. To test without changing your personal Pi configuration, pass `--agent-dir <temporary-profile>` to Pi. `pi remove ./pi-extension` removes the local package registration. Your learning data stays in the journey folder.

For an example brief and a complete walkthrough, see [Synthetic project journey](examples/role-journey.md).

## Commands

| Command | Action |
| --- | --- |
| `/journey` | Open the menu or start the cancellable setup wizard. |
| `/journey init --nested` | Start a distinct journey at the current child folder. |
| `/journey profile`, `gaps`, `graph`, `path`, `progress` | Read local views. Add `edit` after `profile`, `gaps`, or `graph` to review corrections. |
| `/journey next` | Open the current or first ready lesson and enable tutor mode. |
| `/journey assess`, `log 45m`, `done` | Review an answer or artifact, record time, or review completion or skipping. |
| `/journey replan`, `review` | Preview a revised plan or review a request staged by tutor chat. |
| `/journey mode tutor`, `mode project`, `mode off` | Choose how Pi receives Journey guidance in this session. |
| `/journey export`, `widget`, `agents` | Regenerate reports, toggle the next-action widget, or explicitly create an absent `AGENTS.md`. |
| `/journey link`, `research` | Associate an existing local note or project, or check an official documentation URL. |
| `/journey doctor`, `cancel` | Inspect workspace health or cancel an in-progress Journey operation. |

Use native Pi dialogs for editing and review. The editor also displays complete previews. Close a preview to return to the surrounding menu. Changes typed into a preview are discarded. Use the explicit edit actions to propose changes.

During setup, the study start date defaults to today in your local time zone. Edit the date if you want to start on a different day. Journey infers a short title from your optional learning brief and any reviewed goal source.

The closest journey above Pi's working directory owns the session. Start with `project` mode for ordinary coding. Tutor mode offers a small, scoped context tool and staged updates. A fresh Pi session defaults to project mode and reloads the saved progress. Tutors adapt the current objective and can offer diagnostics, hints, and rubric feedback. Open `/journey review` when chat stages a change. Startup and the local views use zero model requests. Pi may have its own update and catalog activity. Use `--offline` to suppress that startup traffic.

## Files and model visibility

`.journey/` contains the authoritative snapshot, plan versions, evidence, and local recovery material. Store it on a local filesystem with normal file locking and atomic replacement. `learning/` contains derived Markdown reports, lessons, and sanitized assessment summaries. Existing user edits and unrelated files require a reviewed replacement or another destination. Git ignore settings, original inputs, notes, and projects are under your control. Consider excluding privately owned data and original sources before publishing a workspace.

Select text, Markdown, or a selectable-text PDF locally. Review excerpts before submitting them to Pi's selected provider. The PDF reader supports files up to 12 MiB and 40 pages. For scanned, encrypted, oversized, or unreadable files, paste an accessible extraction. `research` checks an explicitly chosen URL from the supported public documentation hosts. It records accessibility. Provider-suggested resources remain unverified until checked.

Explicit planning, lesson generation, and assessment send a text prompt through Pi using your selected model. Journey validates the JSON response locally and requests one repair if the draft is invalid. Pi sends only the reviewed inputs and drafting instructions for these turns, with tools disabled for drafting. The session history records a brief status message in place of the prompt and draft. Provider retention and billing follow your Pi model configuration. Ordinary tutor chat uses Pi's conversation history. Switching to `off` stops new Journey prompt enrichment.

Use assessment's explicit verification option to run a command you choose and review locally. Journey records its actual exit status and bounded output. Self-report, assistant-provided solutions, assessed evidence, and completed activities are tracked independently.

## Recovery and verification

`/journey doctor` reports invalid data, unsupported schema versions, and stale Markdown views. `doctor --recover` offers a validated backup or interrupted initial draft. `doctor --discard` discards a validated, interrupted initial draft. `doctor --unlock` can release a lock after its owner is verified to have exited. Keep a copy of the workspace before manual repair or moving to a different schema version. This release creates schema 1.

Run `npm run check`, `npm test`, and `npm pack --dry-run` in `pi-extension/`. `npm run test:pi` exercises the actual Pi SDK through a synthetic provider. Package tests and examples use synthetic inputs. For a live model check, select a configured model in Pi and use a scratch folder with the example brief.
