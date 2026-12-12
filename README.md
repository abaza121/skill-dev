# Job Preparation Curriculum — AI-assisted study plans that work in any chat

**Prepare for a real job with a personal, time-budgeted curriculum — and an AI tutor that already knows your plan.**

Give ChatGPT, Gemini or any other coding/chat agent a job advert (plus, optionally, your résumé and LinkedIn profile) and a weekly time budget. Following the skill in this repository, the agent researches the role and produces **one portable `obsidian.md` file** containing:

- an **eight-section preparation curriculum** (strategy, week-by-week roadmap, capstone portfolio project, certifications, resources, interview prep, progress tracker, priorities);
- **three Mermaid diagrams**, callouts and checkboxes that render natively in Obsidian;
- **Appendix A** — a verified book and reading companion mapped to specific weeks;
- **Appendix B** — a **copy-ready AI tutor master prompt** that embeds your entire syllabus, so a *fresh* chat can teach you week by week, review your work and run mock interviews;
- **Appendix C** — research sources, assumptions and what was actually verified.

The result is a two-loop workflow: **Loop 1** creates the plan, **Loop 2** uses the plan. Nothing needs to be installed for the chat-only path.

```mermaid
flowchart LR
    A[Job advert + résumé + time budget] --> B[Loop 1: agent + this skill]
    B --> C[obsidian.md curriculum]
    C --> D[Loop 2: paste Appendix B into a new chat]
    D --> E[AI tutor teaches, reviews, interviews]
    E --> F[Capstone project + interview readiness]
    C --> G[Obsidian: track progress]
```

---

## Who this is for

- **Job seekers** preparing for a specific advert or interview with limited hours per week.
- **Career changers** who need a plan that credits existing experience instead of restarting from zero.
- **Students and self-learners** who want a structured path with a portfolio project at the end.
- **Anyone using only ChatGPT or Gemini** — no local tooling required.

The curriculum works for engineering and non-engineering roles alike. For technical targets the capstone is an application or prototype; for other roles it is a case study, campaign, workflow, policy analysis or comparable artefact.

---

## Repository layout

| Path | Purpose |
| --- | --- |
| [`job-preparation-curriculum/SKILL.md`](job-preparation-curriculum/SKILL.md) | **The skill.** Inputs, time-budget rules, workflow, output contract and non-negotiable checks. |
| [`job-preparation-curriculum/references/`](job-preparation-curriculum/references/) | Contracts the skill links to: curriculum sections, master prompt, books, research protocol, candidate profile, coaching mode, Obsidian output. |
| [`job-preparation-curriculum/agents/openai.yaml`](job-preparation-curriculum/agents/openai.yaml) | Display name and default prompt for ChatGPT-style skill interfaces. |
| [`job-preparation-curriculum/assets/obsidian-example.md`](job-preparation-curriculum/assets/obsidian-example.md) | Illustrative output (synthetic content, format only). |
| [`job-preparation-curriculum/scripts/validate_curriculum.py`](job-preparation-curriculum/scripts/validate_curriculum.py) | Optional structural and time-arithmetic validator (Python standard library only). |
| [`pi-extension/`](pi-extension/README.md) | Optional **Pi Journey** extension for Pi users: tutoring, local state and evidence tracking. |

The whole skill is the `job-preparation-curriculum/` folder. Copy it, attach it, or point an agent at it — nothing else is required.

---

## Quick start: ChatGPT or Gemini only (no install)

### Step 1 — Get the skill files into the chat

Chat models cannot read your computer, so the skill must be **attached** or **fetched**. Choose one:

1. **Attach the folder (recommended).** Download this repository (**Code → Download ZIP**) and attach `SKILL.md` together with every file in `references/` to the chat (as a folder where the interface supports it, otherwise as individual files). Both ChatGPT and Gemini accept file attachments.
2. **Point a browsing agent at the repository.** Tell the agent to read `job-preparation-curriculum/SKILL.md` and every reference it links to from `github.com/abaza121/skill-dev` (works when the agent can browse and the repository is reachable).
3. **Custom GPT or Gemini Gem.** Put the contents of `SKILL.md` in the instructions, add the `references/*.md` files as knowledge or attached files where the interface supports it, then start every conversation with the kickoff prompt below. `agents/openai.yaml` provides a ready-made display name and default prompt.

### Step 2 — Prepare your inputs

| Input | Required | Notes |
| --- | --- | --- |
| Target: job advert text, job URL or role title | **Yes** | Paste the advert text if the URL is behind a login. |
| Duration (weeks or months) | No | Default is 24 weeks. |
| Hours per week | No | Default is 10 h/week. |
| Résumé / CV (PDF or text) | No | Attach the real file; the skill reads it rather than guessing from the filename. |
| LinkedIn profile (URL, exported PDF or pasted text) | No | LinkedIn often blocks anonymous access; an exported PDF or pasted text is more reliable. |
| Start date | No | Used for deadline-based schedules. |

Contact details are never carried into the generated note or the master prompt.

### Step 3 — Paste the kickoff prompt

```text
I am attaching the "Job Preparation Curriculum" skill: SKILL.md and the files in its
references/ folder. Read all of them before doing anything else, then follow the skill's
workflow, output contract and non-negotiable checks exactly. Open every reference the
skill links to; do not substitute a generic study-plan template.

MY TARGET
- Role / job posting: <paste the advert text or URL, or a role title>
- Résumé / CV: <attached file name, or "not supplied">
- LinkedIn: <URL, exported PDF or pasted text, or "not supplied">

MY TIME BUDGET
- Duration: <e.g. 12 weeks, or 3 months>
- Hours per week: <e.g. 8>
- Start date (optional): <YYYY-MM-DD>

OUTPUT
Produce one complete, self-contained Obsidian Markdown note named obsidian.md with the
eight curriculum sections in their original order and Appendices A, B and C, following
references/obsidian-output.md. Include at least three valid Mermaid diagrams, make every
week's hours add up to my weekly budget and the total, and adapt the plan to the
experience documented in my résumé (skip what I can already prove, diagnose what is
uncertain, focus on real gaps).

Appendix B must be a single copy-ready tutor master prompt that contains the full
syllabus, schedule, capstone, books and teaching rules, per references/master-prompt-contract.md.

Before writing, summarise in three lines how you interpreted my target and time budget.
If a required input is missing, ask me first. Then give me the finished note as a
downloadable obsidian.md file, or in one code block with an outer fence longer than any
fence inside the note so I can copy it unchanged.
```

### Step 4 — Save the file

Save the output as `obsidian.md`. A folder such as `job-prep/<role>/obsidian.md` keeps multiple targets separate. The file is plain Markdown: any editor works, and **Obsidian** renders the Mermaid diagrams, callouts, properties and checkboxes without community plugins.

Optional check of structure and time arithmetic (Python 3.8+, no dependencies):

```bash
python job-preparation-curriculum/scripts/validate_curriculum.py path/to/obsidian.md
```

The validator checks headings, frontmatter and hours — it does not fact-check research.

---

## Loop 2: Start learning and building with the tutor master prompt

Appendix B of your `obsidian.md` is a complete prompt for a **new** conversation. It contains the whole curriculum, your anonymised background, the capstone specification, the reading list, the teaching and review loop, and a portable progress checkpoint. It does not refer back to the note or to the chat that created it.

1. Open `obsidian.md` and scroll to **Appendix B — Copy-ready AI tutor master prompt**.
2. Copy **everything inside the code block** (not the heading).
3. Start a **new** chat in ChatGPT or Gemini and paste it. The tutor begins Week 1, Lesson 1 immediately.
4. Work through each lesson: the tutor teaches one idea, demonstrates it, assigns a challenge, waits for **your** attempt, then scores it against the week's acceptance criteria. Ask for the solution any time if you want to skip ahead.
5. At the end of a session, ask the tutor for a **progress checkpoint**. Paste that checkpoint into another new chat (together with Appendix B) to resume — the tutor has no memory between chats, and the prompt will not pretend otherwise.
6. The capstone project from Section 3 is built incrementally across the weeks and is the centrepiece of your portfolio and interview narrative.

The same prompt works in Pi, Claude or any assistant that accepts long prompts.

**Already have a curriculum and want to start a lesson?** Ask the agent that produced it to "start Week N" — the skill switches to its coaching mode and derives lessons from your actual plan.

---

## What makes the plan trustworthy

- **Time is enforced, not decorative.** Duration and weekly hours drive every schedule, every week's task list, the reading plan and the copied prompt. A 6-week, 4-hour plan is a focused sprint, not a compressed copy of the default.
- **Experience is credited.** When a résumé or profile is supplied, documented strengths skip beginner material, uncertain skills get a diagnostic task, and only real gaps receive the time.
- **Claims are labelled.** Verified facts, inferred information and unknowns are distinguished throughout; books, editions, certifications and URLs are not asserted without checking.
- **Personalisation changes the work.** Weekly tasks, the capstone and interview practice adapt — not just a summary paragraph.
- **The tutor is self-contained.** Appendix B passes the acceptance test: copied alone into a fresh chat, the assistant can teach any week, assess submitted work and restart from a checkpoint.

---

## For Pi users: Pi Journey (optional)

[`pi-extension/`](pi-extension/README.md) packages the same skill as **Pi Journey**, a local learning workspace with `/journey` commands, lesson state, evidence tracking, progress views and a tutor mode that uses your Appendix B prompt as system guidance. It requires Pi 1.8.0 and Node 22.19.0 or newer. See the extension README for installation and commands.

---

## FAQ

**Do I need Obsidian?**
No. The output is standard Markdown. Obsidian adds rendering for diagrams, callouts, properties and checkboxes, which is why the note is shaped for it.

**Which model should I use?**
Any capable chat model with a long context window. Research quality improves when the agent can browse; without browsing the skill labels what it could not verify.

**Can I use the same tutor prompt in the original chat?**
You can, but a fresh chat keeps the conversation focused on teaching rather than on the generation history, and makes resuming with a checkpoint reliable.

**What if I only have a few hours a week?**
Say so. Below roughly three hours a week the skill consolidates the four weekly allocations into fewer sessions and still shows how time is used.

**Is my data shared anywhere?**
Résumé and profile content goes only to the chat provider you use, under its own terms. Contact details are excluded from the generated note and the master prompt. Review the output before sharing it or committing it to a public repository.

---

## License

Released under the [MIT License](LICENSE). You may use, copy, modify, publish, distribute and sublicense this repository's skill, scripts and extension, provided the copyright and permission notice are retained. Third-party dependencies keep their own licences.
