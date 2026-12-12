import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createAssistantMessageEventStream, getCurrentSystemMessage, getCurrentTools } from "@earendil-works/pi-ai";
import type { AssistantMessage, JsonObject, Model, TranscriptContext } from "@earendil-works/pi-ai";
import { createAgentSession, DefaultResourceLoader, initTheme, SessionManager, SettingsManager } from "@earendil-works/pi-coding-agent";
import type { ExtensionUIContext, InlineExtension } from "@earendil-works/pi-coding-agent";
import { stripTerminalSequences } from "@earendil-works/pi-tui";
import { Type } from "typebox";
import undici from "undici";
import journey from "../src/index.ts";
import { Store } from "../src/store.ts";
import { fetchWebEvidence } from "../src/web-fetch.ts";
import { goal, obsidianFixture, profile, work } from "./fixture.ts";

test("Pi drives onboarding, text proposals, tutoring, assessment, off, and restart", async (t) => {
  initTheme("dark", false);
  const root = mkdtempSync(join(tmpdir(), "pi-journey-pi-"));
  const agentDir = mkdtempSync(join(tmpdir(), "pi-journey-fixture-config-"));
  t.after(() => { rmSync(root, { force: true, recursive: true }); rmSync(agentDir, { force: true, recursive: true }); });
  const privateMarker = "SYNTHETIC-PRIVATE-SOURCE-TEXT";
  const draftMarker = "SYNTHETIC-UNREVIEWED-DRAFT-TEXT";
  const candidatePriority = "Build on your experience with typed interfaces by prioritising input validation.";
  const lessonBody = "Validate input at the module boundary before invoking the core function.";
  const lessonExample = "For an empty input, return an error before saving the task.";
  const lessonExercise = "Write the boundary test";
  const firstObjectiveId = "obj-week1-native-crash-baseline";
  const rawSource = `Synthetic CV\n${privateMarker}\nPast work in TypeScript\n`;
  writeFileSync(join(root, "CV.txt"), rawSource);
  const advert = "Build a Python HTTP API. Docker experience is desirable.";
  writeFileSync(join(root, "Job Description.md"), advert);
  writeFileSync(join(root, "notes.md"), "UNSELECTED-NOTES");
  const checkedUrl = "https://docs.python.org/3/tutorial/";
  const unavailableUrl = "https://docs.docker.com/learn/content/what-is-a-container/";
  const searchUrl = "https://www.bing.com/search?format=rss&q=Python+official+documentation";
  const discoveredUrl = "https://fastapi.tiangolo.com/tutorial/body/";
  const sourceDetail = "FastAPI uses Pydantic models to validate a JSON request body and expose the schema in OpenAPI.";
  const tutorMarker = "SYNTHETIC-APPENDIX-B-TUTOR";
  const lookups: string[] = [];
  const draftDeadlines: { milliseconds: number; controller: AbortController }[] = [];
  const createDeadline = AbortSignal.timeout;
  t.mock.method(AbortSignal, "timeout", (milliseconds: number) => {
    if (milliseconds !== 100_000 && milliseconds !== 600_000) return createDeadline(milliseconds);
    const controller = new AbortController();
    draftDeadlines.push({ milliseconds, controller });
    return controller.signal;
  });
  t.mock.method(globalThis, "fetch", async (url: URL) => {
    lookups.push(url.href);
    assert.equal(url.href, searchUrl);
    return new Response(`<rss><channel><item><title>FastAPI request body</title><link>${discoveredUrl}?campaign=test</link>` +
      `</item><item><title>Private host</title><link>https://127.0.0.1/</link></item></channel></rss>`, { headers: { "content-type": "text/xml" } });
  });
  t.mock.method(undici, "fetch", async (url: URL, options?: RequestInit & { dispatcher?: unknown }) => {
    lookups.push(url.href);
    assert.ok(options?.dispatcher);
    assert.equal(options?.redirect, "error");
    if (url.href === discoveredUrl) {
      return new undici.Response(`<nav>Navigation ignored during evidence extraction.</nav><main><h1>FastAPI request body</h1><p>${sourceDetail}</p></main>`,
        { headers: { "content-type": "text/html" } });
    }
    if (url.href === checkedUrl) {
      await delay(220);
      return new undici.Response("<main><h1>Python Tutorial</h1><p>Use modules to organize Python programs. The tutorial covers defining functions and handling errors in small programs.</p></main>",
        { headers: { "content-type": "text/html" } });
    }
    return new undici.Response(null, { status: 503 });
  });
  const refused = await fetchWebEvidence([
    { url: "https://127.0.0.1/", focus: "Local page" },
    { url: `${discoveredUrl}?private=test`, focus: "Python documentation" },
  ], new AbortController().signal);
  assert.deepEqual(refused, [undefined, undefined]);
  assert.deepEqual(lookups, []);
  const requests: TranscriptContext[] = [];
  let markdownRequests = 0;
  let lessonRequests = 0;
  let assessmentRequests = 0;
  let unexpectedCalls = 0;
  let nextSelection = "";
  let selectedModel: Model<any> | undefined;
  let expireCurriculum = false;
  let skipWebFetch = false;
  let rejectMapping = false;
  let rejectLesson = false;
  let duration = "3 weeks";
  let weeklyHours: (string | undefined)[] = [undefined, "7.5"];
  const setupDialogs: string[] = [];
  const notices: string[] = [];
  const overlayLabels: string[] = [];
  let overlayText: string | undefined;
  let disposeWidget: (() => void) | undefined;
  let animationFrames = 0;
  const answers: Partial<ExtensionUIContext> = {
    async select(title, options) {
      if (nextSelection) { const option = nextSelection; nextSelection = ""; return option === "cancel" ? undefined : option; }
      if (title === "Review rubric outcomes") return "Accept evidence and complete activity";
      setupDialogs.push(title);
      return options[0];
    },
    async input(title, value) {
      setupDialogs.push(title);
      if (title.startsWith("How long")) {
        if (nextSelection === "cancel") { nextSelection = ""; return; }
        return duration;
      }
      if (title.startsWith("How many hours")) return weeklyHours.length ? weeklyHours.shift() : "";
      return value ?? "";
    },
    async editor(title, value) {
      setupDialogs.push(title);
      if (title === "Paste a learning goal or job description") return "Build a Python exercise with observable tests and a documented API.";
      return title === "Enter the answer to assess" ? "Here is the test case and the expected output." : value;
    },
    async confirm(title) { setupDialogs.push(title); return true; },
    notify(text) { notices.push(text); },
    setStatus() { assert.fail("Journey no longer writes footer status"); },
    setWidget(_key, content) {
      disposeWidget?.();
      disposeWidget = undefined;
      if (typeof content !== "function") return;
      const tui = {
        showOverlay(component: Parameters<Parameters<typeof content>[0]["showOverlay"]>[0], options: Parameters<Parameters<typeof content>[0]["showOverlay"]>[1]) {
          assert.equal(options?.anchor, "top-right");
          assert.equal(options?.nonCapturing, true);
          assert.equal(options?.visible?.(20, 24), false);
          assert.equal(options?.visible?.(28, 24), true);
          assert.equal(component.render(27)[0].length, options?.width);
          overlayText = component.render(34)[0];
          overlayLabels.push(overlayText);
          return { hide() { overlayText = undefined; } };
        },
        requestRender() { animationFrames++; },
      } as unknown as Parameters<typeof content>[0];
      disposeWidget = content(tui, { fg: (_color, text) => text } as Parameters<typeof content>[1]).dispose;
    },
  };
  const provider: InlineExtension = { name: "journey-test-provider", factory(pi) {
    pi.on("before_agent_start", (event) => { event.systemPromptOptions.sections.other_fixture = "Other extension policy"; });
    pi.on("session_start", (_event, ctx) => { selectedModel = ctx.modelRegistry.find("journey-fixture", "auto"); });
    pi.registerTool({ name: "fixture_unexpected", label: "Unexpected draft tool", description: "Test draft tool isolation",
      parameters: Type.Object({}), async execute() { unexpectedCalls++; return { content: [], details: {} }; },
    });
    pi.registerProvider("journey-fixture", {
      name: "Journey synthetic provider", apiKey: "synthetic", api: "openai-completions",
      baseUrl: "https://example.invalid/v1",
      models: [{ id: "fixture", name: "Synthetic only", reasoning: false, input: ["text"],
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 50_000, maxTokens: 12_000 }],
      streamSimple(model, context, options) {
        requests.push(structuredClone(context));
        const effective = getCurrentSystemMessage(context.messages);
        const prompt = JSON.stringify(effective);
        const last = context.messages.at(-1);
        const afterWebFetch = last?.role === "toolResult" && last.toolName === "journey_webfetch";
        const inputMessage = afterWebFetch ? context.messages.findLast((item) => item.role === "user") : last;
        const userText = inputMessage?.role === "user" ? (typeof inputMessage.content === "string" ? inputMessage.content :
          inputMessage.content.flatMap((part) => part.type === "text" ? [part.text] : []).join("\n")) : "";
        const writing = userText.startsWith("Write the complete obsidian.md");
        const callWebFetch = writing && !afterWebFetch && !skipWebFetch && !expireCurriculum &&
          getCurrentTools(context.messages).some((tool) => tool.name === "journey_webfetch");
        let result: JsonObject | undefined;
        let draft = "";
        if (userText.startsWith("Select public research queries")) {
          assert.ok(!userText.includes(privateMarker));
          draft = userText.includes(advert) ? "Python official documentation" : "NONE";
        }
        if (writing && !callWebFetch && !expireCurriculum) {
          assert.match(prompt, /Appendix B/);
          const input = JSON.parse(userText.split(/\n\n(?:Retrieved web evidence|Repair)/u, 1)[0].split("\n\n").at(-1)!) as
            { goal: { hoursPerWeek: number }; calendar: { weeks: { minutes: number; allocationLabels: string[] }[] } };
          const candidate = userText.includes(privateMarker);
          draft = obsidianFixture(userText.includes(advert) ? goal.title : "Capability development",
            input.calendar.weeks.map((week) => week.minutes), input.goal.hoursPerWeek, candidate, candidate ? discoveredUrl : checkedUrl);
          if (candidate) {
            assert.deepEqual(input.calendar.weeks[0].allocationLabels,
              ["Theory (1.5h)", "Practice (3.75h)", "Design / applied judgment (1.5h)", "Review (0.75h)"]);
            assert.ok(userText.includes("### Candidate baseline and transferability"));
            assert.ok(userText.includes("### Evidence-based gap analysis"));
            assert.ok(userText.includes("### Candidate-specific priorities"));
            assert.ok(userText.includes("### Candidate source ledger"));
            draft = draft.replace("### Candidate baseline and transferability", "### Candidate Baseline & Transferability")
              .replace("### Evidence-based gap analysis", "#### Evidence‑Based Gap Analysis")
              .replace("### Candidate source ledger", "**Candidate Evidence Ledger:**")
              .replace("Candidate-specific priority is validating inputs.", candidatePriority)
              .replace("- **Theory (1.5h):**", "- **Theory (90 min):**")
              .replace("- **Practice (3.75h):**", "- **Practice (4h):**")
              .replace(/^# [^\n]+\n+/mu, "")
              .replace("## 2. 3-week learning roadmap", "## 2) 3‑Week Roadmap\n\n[[#2) 3‑Week Roadmap|Roadmap]]")
              .replace(tutorMarker, `${tutorMarker}\n## 1. Tutor notes`);
          }
          if (++markdownRequests === 1) draft = draft.replace("**Candidate Evidence Ledger:**", "### Role source ledger") + `\n<!-- ${draftMarker} -->`;
          if (markdownRequests === 2) {
            assert.ok(userText.includes("Validation feedback: Add the missing candidate content in Appendix C under `### Candidate source ledger`."));
            assert.ok(!userText.includes(draftMarker));
          }
        }
        if (userText.startsWith("Convert the already written Obsidian curriculum")) {
          assert.ok(!userText.includes(privateMarker));
          const input = JSON.parse(userText.split("Reviewed data\n")[1].split("\n\nRepair")[0]) as { weeks: { week: number }[] };
          const baseline = structuredClone(profile);
          baseline.skills[0].aliases.push("Python 3");
          baseline.requirements.push({ ...profile.requirements[0], id: "req-api", skillId: "api", depth: 4 },
            { ...profile.requirements[0], id: "req-deeper-python", depth: 4 });
          const objectives = [
            { ...work.objectives[0], id: firstObjectiveId, skillId: "python-3", requirements: ["req", "req-api", "unknown-req", "req-deeper-python"] },
            { ...work.objectives[1], skillId: "api-implementation", requirements: ["req-api"] },
          ];
          const weeks = input.weeks.map(({ week }) => ({ week, objectives: [week === 1 ? firstObjectiveId : "http-service"], prerequisites: week === 1 ? [] : [1] }));
          result = { baseline, objectives, weeks: rejectMapping ? [] : weeks };
        }
        if (userText.startsWith("Draft a compact curriculum")) {
          result = JSON.parse(userText.split("Reviewed data\n")[1]).previous;
        }
        if (userText.includes("Prepare one focused lesson")) {
          assert.ok(prompt.includes(tutorMarker));
          result = { outcome: "Write a function", explanation: ++lessonRequests === 1 || rejectLesson ? lessonExercise : lessonBody,
            example: `${lessonExample}\n\n\`\`\`python\nassert not is_valid(\"\")\n\`\`\``, exercise: lessonExercise, checklist: ["Show the test result"] };
        }
        const unexpected = userText.includes("Assess the selected activity") && ++assessmentRequests === 1;
        if (userText.includes("Assess the selected activity") && !unexpected) result = { outcomes: [{ criterionId: "done-when", met: true, reason: "The answer explains the test." }], observed: [{ objectiveId: firstObjectiveId, level: 3 }], feedback: "Well explained." };
        if (result) draft = userText.includes("Draft a compact curriculum") ? `\`\`\`json\n${JSON.stringify(result)}\n\`\`\`` : JSON.stringify(result);
        const stageClaim = userText === "Please stage the claim";
        const tool = callWebFetch ? "journey_webfetch" : unexpected ? "fixture_unexpected" : stageClaim ? "journey_stage" :
          userText === "Explain the current lesson" ? "journey_context" : undefined;
        const stream = createAssistantMessageEventStream();
        const response: AssistantMessage = {
          role: "assistant", api: model.api, provider: model.provider, model: model.id, timestamp: Date.now(),
          content: tool ? [{ type: "toolCall", id: `call_${requests.length}`, name: tool,
            arguments: stageClaim ? { action: "claim", claim: { skillId: "python", level: 2, note: "Claim from chat" } } : {} }]
            : [{ type: "text", text: draft || "Synthetic tutor response" }],
          usage: { input: 10, output: 5, totalTokens: 15, cacheRead: 0, cacheWrite: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
          stopReason: tool ? "toolUse" : "stop",
        };
        if (result) assert.match(prompt, /Return one complete JSON object/);
        stream.push({ type: "start", partial: response });
        if (expireCurriculum && userText.startsWith("Write the complete obsidian.md")) {
          assert.ok(options?.signal);
          options.signal.addEventListener("abort", () => {
            stream.push({ type: "error", reason: "aborted", error: { ...response, stopReason: "aborted" } });
          }, { once: true });
          setImmediate(() => draftDeadlines.at(-1)!.controller.abort(new DOMException("The operation was aborted due to timeout", "TimeoutError")));
          return stream;
        }
        stream.push({ type: "done", reason: response.stopReason as "stop" | "toolUse", message: response });
        return stream;
      },
    });
    pi.registerVirtualModel({ provider: "journey-fixture", id: "auto", name: "Selected synthetic router", route(request, ctx) {
      if (request.messages.some((item) => item.role === "user" && JSON.stringify(item.content).includes("Output JSON schema"))) {
        assert.notEqual(request.reason, "direct");
      }
      return { model: ctx.modelRegistry.find("journey-fixture", "fixture")!, thinkingLevel: "off" };
    } });
  } };
  async function open(cwd: string) {
    const settingsManager = SettingsManager.inMemory({ compaction: { enabled: false, keepRecentTokens: 80 } });
    const resourceLoader = new DefaultResourceLoader({ cwd, agentDir, settingsManager, noContextFiles: true, noSkills: true,
      appendSystemPrompt: ["User fixture policy"], extensionFactories: [journey, provider] });
    await resourceLoader.reload();
    const sessionManager = SessionManager.create(cwd, join(agentDir, "test-sessions"));
    const { session } = await createAgentSession({ cwd, agentDir, resourceLoader, settingsManager, sessionManager });
    const cancel = async () => ({ cancelled: true });
    await session.bindExtensions({ mode: "tui", uiContext: answers as ExtensionUIContext,
      abortHandler: () => { void session.abort(); },
      onError: (error) => { notices.push(error.error); },
      commandContextActions: { waitForIdle: () => session.waitForIdle(), newSession: cancel, fork: cancel,
        navigateTree: cancel, switchSession: cancel, reload: () => session.reload() },
    });
    const model = selectedModel;
    assert.ok(model);
    await session.setModel(model);
    return { session, sessionManager };
  }

  const { session, sessionManager } = await open(root);
  try {
    assert.equal(requests.length, 0);
    assert.equal(overlayText, undefined);
    assert.equal(existsSync(join(root, ".journey")), false);
    await session.prompt("ordinary question");
    assert.ok(!session.systemPrompt.includes("pi_journey"));
    nextSelection = "cancel";
    await session.prompt("/journey");
    assert.equal(existsSync(join(root, ".journey")), false);
    assert.equal(requests.length, 1);
    await session.prompt("/journey");
    assert.equal(existsSync(join(root, ".journey")), false);
    assert.equal(requests.length, 1);
    setupDialogs.length = 0;
    await session.prompt("/journey");
    assert.ok(existsSync(join(root, ".journey", "manifest.json")), notices.join("\n"));
    const initial = new Store(root).read();
    assert.equal(setupDialogs.length, 2, setupDialogs.join("\n"));
    assert.match(setupDialogs[0], /Job Description\.md, CV\.txt → journey-fixture\/auto/);
    assert.match(setupDialogs[1], /How many hours per week/);
    assert.equal(initial.goal.title, goal.title);
    assert.equal(initial.goal.kind, "role");
    assert.equal(initial.goal.duration, 3);
    assert.equal(initial.goal.hours, 7.5);
    assert.equal(initial.plans[0].capacity, 1350);
    assert.equal(initial.plans[0].start, new Date().toLocaleDateString("sv-SE"));
    assert.deepEqual(lookups, [searchUrl, discoveredUrl, checkedUrl, unavailableUrl]);
    assert.deepEqual(initial.resources.map(({ url, accessible }) => [url, accessible]), [[discoveredUrl, true], [checkedUrl, true], [unavailableUrl, false]]);
    assert.deepEqual(initial.plans[0].activities[0].resources, [{ title: "FastAPI request body", url: discoveredUrl }]);
    assert.deepEqual(initial.plans[0].schedule.map(({ activityId, week }) => [activityId, week]), [["week-1", 1], ["week-2", 2], ["week-3", 3]]);
    assert.deepEqual(initial.plans[0].objectives.map(({ id, skillId, requirements }) => ({ id, skillId, requirements })), [
      { id: firstObjectiveId, skillId: "python", requirements: ["req"] },
      { id: "http-service", skillId: "api", requirements: [] },
    ]);
    assert.deepEqual(initial.plans[0].omissions.map(({ subject }) => subject), ["req-api", "req-deeper-python"]);
    assert.equal(initial.plans[0].activities[0].output, "Module 1 and representative test results.");
    assert.equal(initial.plans[0].activities[0].minutes, 450);
    assert.equal(initial.current, "week-1");
    assert.match(overlayText ?? "", /Journey 0\/3/);
    assert.ok(overlayLabels.some((line) => line.includes("Researching")));
    assert.ok(overlayLabels.some((line) => line.includes("Saving journey")));
    assert.ok(overlayLabels.some((line) => line.includes("Starting lesson")));
    assert.ok(animationFrames > 0);
    assert.equal(markdownRequests, 2);
    assert.ok(requests.some((request) => JSON.stringify(request).includes(privateMarker)));
    const drafts = requests.slice(1);
    assert.equal(drafts.length, 7);
    assert.match(JSON.stringify(drafts[0].messages[1]), /Select public research queries/);
    assert.match(JSON.stringify(drafts[1].messages[1]), /Write the complete obsidian.md/);
    assert.match(JSON.stringify(drafts[1].messages[1]), /call `journey_webfetch` exactly once/);
    assert.match(JSON.stringify(drafts[4].messages[1]), /Convert the already written Obsidian curriculum/);
    assert.match(JSON.stringify(drafts[4].messages[1]), /Module 1 and representative test results/);
    assert.ok(JSON.stringify(drafts[1].messages[1]).includes(advert));
    assert.ok(!JSON.stringify(drafts).includes("UNSELECTED-NOTES"));
    const fetched = drafts[2].messages.at(-1);
    assert.ok(fetched?.role === "toolResult" && fetched.toolName === "journey_webfetch");
    const curriculumPrompt = JSON.stringify(fetched.content);
    assert.match(curriculumPrompt, /Use modules to organize Python programs/);
    assert.ok(curriculumPrompt.includes(sourceDetail));
    assert.ok(!curriculumPrompt.includes("Navigation ignored during evidence extraction"));
    assert.ok(!curriculumPrompt.includes("campaign=test"));
    assert.ok(!JSON.stringify(drafts[4]).includes(privateMarker));
    const tutorPrompt = initial.obsidian?.tutorPrompt;
    assert.ok(tutorPrompt && tutorPrompt.includes(tutorMarker));
    assert.ok(JSON.stringify(getCurrentSystemMessage(drafts[5].messages)).includes(JSON.stringify(tutorPrompt).slice(1, -1)));
    for (const [index, request] of drafts.entries()) {
      assert.deepEqual(getCurrentTools(request.messages).map((tool) => tool.name), index === 1 || index === 2 ? ["journey_webfetch"] : []);
      assert.equal(request.messages.length, index === 2 ? 4 : 2);
      assert.ok(!JSON.stringify(request).includes("ordinary question"));
    }
    assert.ok(!JSON.stringify(drafts[1]).includes(draftMarker));
    assert.ok(!JSON.stringify(sessionManager.getEntries()).includes(privateMarker));
    assert.ok(!JSON.stringify(sessionManager.getEntries()).includes(draftMarker));
    assert.ok(sessionManager.getEntries().some((entry) => entry.type === "message" &&
      entry.message.role === "toolResult" && entry.message.toolName === "journey_webfetch"));
    assert.equal(readFileSync(join(root, "CV.txt"), "utf8"), rawSource);
    assert.ok(readFileSync(join(root, "learning", "README.md"), "utf8").includes(goal.title));
    assert.ok(!readFileSync(join(root, "learning", "profile.md"), "utf8").includes(privateMarker));
    const curriculumReport = readFileSync(join(root, "learning", "curriculum.md"), "utf8");
    assert.ok(curriculumReport.includes(discoveredUrl));
    assert.ok(readFileSync(join(root, "learning", "resources", "README.md"), "utf8").includes(discoveredUrl));
    const noteReport = readFileSync(join(root, "learning", "obsidian.md"), "utf8");
    assert.equal(noteReport, initial.obsidian?.markdown + "\n");
    assert.match(noteReport, /## Appendix C — Research notes, sources and assumptions/);
    assert.ok(noteReport.includes("### Candidate baseline and transferability"));
    assert.ok(noteReport.includes("### Evidence-based gap analysis"));
    assert.ok(noteReport.includes("### Candidate source ledger"));
    assert.ok(noteReport.includes(`### Candidate-specific priorities\n\n${candidatePriority}`));
    assert.match(noteReport, /^# Build a small learning API — 3-Week Job Preparation Curriculum$/mu);
    assert.match(noteReport, /^## 2\. 3-week learning roadmap$/mu);
    assert.match(noteReport, /- \*\*Theory \(1\.5h\):\*\* Read the module documentation\.\n- \*\*Practice \(3\.75h\):\*\*/u);
    assert.ok(noteReport.includes("[[#2. 3-week learning roadmap|Roadmap]]"));
    assert.match(tutorPrompt, /^1\. Tutor notes$/mu);
    const beforeViews = requests.length;
    await session.prompt("/journey progress");
    assert.equal(requests.length, beforeViews);
    setupDialogs.length = 0;
    await session.prompt("/journey next");
    assert.deepEqual(setupDialogs, []);
    assert.equal(lessonRequests, 2);
    const lessonEntry = sessionManager.getBranch().findLast((entry) => entry.type === "custom" && entry.customType === "journey-lesson");
    assert.ok(lessonEntry?.type === "custom" && typeof lessonEntry.data === "string");
    const markdown = lessonEntry.data;
    assert.ok(markdown.indexOf(lessonBody) >= 0 && markdown.indexOf(lessonBody) < markdown.indexOf(lessonExercise));
    assert.ok(markdown.includes(lessonExample));
    assert.ok(markdown.includes("```python\nassert not is_valid(\"\")\n```"));
    const renderer = session.extensionRunner.getEntryRenderer("journey-lesson");
    assert.ok(renderer);
    const rendered = renderer(lessonEntry, { expanded: false, keyHint: () => "", keyText: () => "" }, {} as Parameters<typeof renderer>[2]);
    assert.ok(rendered);
    assert.ok(stripTerminalSequences(rendered.render(100).join("\n")).includes(lessonBody));
    assert.equal(readFileSync(join(root, "learning", "lessons", "v1-week-1.md"), "utf8"), markdown + "\n");

    const cachedRevision = new Store(root).read().revision;
    const requestsBeforeResume = requests.length;
    await session.prompt("/journey");
    assert.equal(requests.length, requestsBeforeResume);
    assert.equal(new Store(root).read().revision, cachedRevision);
    assert.deepEqual(setupDialogs, []);
    await session.prompt("Explain the current lesson");
    assert.equal(new Store(root).read().current, "week-1");
    const activePrompt = JSON.stringify(getCurrentSystemMessage(requests.at(-1)!.messages));
    assert.match(activePrompt, /Teach the selected Journey objective/);
    assert.ok(!getCurrentTools(requests.at(-1)!.messages).some((tool) => tool.name === "journey_webfetch"));
    assert.match(activePrompt, /User fixture policy/);
    assert.match(activePrompt, /Other extension policy/);
    assert.ok(activePrompt.includes(JSON.stringify(tutorPrompt).slice(1, -1)));
    assert.ok(!JSON.stringify(requests[requestsBeforeResume]).includes(lessonBody));
    assert.ok(JSON.stringify(requests.at(-1)).includes(lessonBody));
    assert.ok(JSON.stringify(requests.at(-1)).includes(lessonExample));
    assert.ok(!JSON.stringify(requests.at(-1)).includes(privateMarker));
    await session.prompt("Please stage the claim");
    assert.equal(new Store(root).read().baseline.claims[0].level, 3);
    await session.prompt("/journey review");
    assert.equal(new Store(root).read().baseline.claims[0].level, 2, notices.join("\n"));
    const annotatedNote = noteReport + "\nLearner annotation.\n";
    writeFileSync(join(root, "learning", "obsidian.md"), annotatedNote);
    await session.prompt("/journey log 45m");
    assert.equal(readFileSync(join(root, "learning", "obsidian.md"), "utf8"), annotatedNote);
    assert.equal(new Store(root).read().obsidian?.tutorPrompt, tutorPrompt);
    await session.prompt("/journey assess");
    assert.equal(new Store(root).read().attempts[0]?.execution, "read", notices.join("\n"));
    assert.equal(assessmentRequests, 2);
    assert.equal(unexpectedCalls, 0);
    assert.equal(new Store(root).read().logs[0]?.minutes, 45);
    const compacted = await session.compact();
    assert.ok(compacted.summary.length);
    await session.prompt("Resume after compaction");
    assert.match(JSON.stringify(getCurrentSystemMessage(requests.at(-1)!.messages)), /Teach the selected Journey objective/);
    await session.prompt("/journey mode off");
    await session.prompt("ordinary coding question");
    const offPrompt = JSON.stringify(getCurrentSystemMessage(requests.at(-1)!.messages));
    assert.ok(!offPrompt.includes("pi_journey"));
    assert.ok(!offPrompt.includes("journey_stage"));
    assert.ok(!offPrompt.includes(tutorMarker));
    const exported = await session.exportToHtml(join(root, "fixture-session.html"));
    assert.ok(!readFileSync(exported, "utf8").includes(privateMarker));
    await session.prompt("/journey replan");
    assert.equal(new Store(root).read().plans.length, 2, notices.join("\n"));
    nextSelection = "Generate a new proposal with Pi";
    await session.prompt("/journey replan");
    assert.equal(new Store(root).read().plans.length, 3, notices.join("\n"));
    await session.reload();
    assert.match(overlayText ?? "", /Journey 1\/3/);
    await session.prompt("/journey widget off");
    assert.equal(overlayText, undefined);
    await session.prompt("/journey widget on");
    assert.match(overlayText ?? "", /Journey 1\/3/);
    await session.prompt("/journey");
    assert.equal(new Store(root).read().current, "week-2");
  } finally { session.dispose(); }

  const beforeReopen = requests.length;
  const resumed = await open(root);
  try {
    assert.equal(requests.length, beforeReopen);
    const entry = resumed.sessionManager.getBranch().findLast((item) => item.type === "custom" && item.customType === "journey-lesson");
    assert.ok(entry?.type === "custom" && String(entry.data).includes("Build module 2"));
    await resumed.session.prompt("/journey progress");
    assert.equal(requests.length, beforeReopen);
    assert.match(overlayText ?? "", /Journey 1\/3/);
  } finally { resumed.session.dispose(); }

  const nested = join(root, "nested");
  mkdirSync(nested);
  duration = "";
  const nestedSession = await open(nested);
  const beforeNested = requests.length;
  try {
    skipWebFetch = true;
    expireCurriculum = true;
    await nestedSession.session.prompt("/journey init --nested");
    assert.equal(existsSync(join(nested, ".journey")), false);
    assert.match(overlayText ?? "", /Journey 1\/3/);
    assert.match(notices.at(-1) ?? "", /Journey waited 10 minutes for the model/);
    expireCurriculum = false;
    rejectMapping = true;
    await nestedSession.session.prompt("/journey init --nested");
    assert.equal(existsSync(join(nested, ".journey")), false);
    assert.match(notices.at(-1) ?? "", /Map each positive-budget week/);
    rejectMapping = false;
    rejectLesson = true;
    weeklyHours = ["0", "169", ""];
    setupDialogs.length = 0;
    await nestedSession.session.prompt("/journey init --nested");
    assert.ok(existsSync(join(nested, ".journey", "manifest.json")), notices.join("\n"));
    const state = new Store(nested).read();
    assert.equal(state.goal.title, "Capability development");
    assert.equal(state.goal.duration, 6);
    assert.equal(state.goal.unit, "months");
    assert.equal(state.goal.hours, 10);
    assert.equal(state.goal.start, new Date().toLocaleDateString("sv-SE"));
    assert.ok(state.resources.some((source) => source.url === checkedUrl && source.accessible));
    assert.ok(requests.slice(beforeNested).some((request) => getCurrentTools(request.messages).length === 0 &&
      JSON.stringify(request.messages).includes("Retrieved web evidence")));
    assert.equal(state.current, null);
    assert.match(notices.at(-1) ?? "", /Journey is saved/);
    assert.equal(setupDialogs.length, 5);
    rejectLesson = false;
    await nestedSession.session.prompt("/journey");
    assert.equal(new Store(nested).read().current, "week-1");
    assert.equal(setupDialogs.length, 5);
    assert.equal(draftDeadlines.length, requests.filter((request) => {
      const system = JSON.stringify(getCurrentSystemMessage(request.messages));
      return /Return one complete JSON object|Follow this complete Job Preparation Curriculum skill|Research protocol and evidence ledger/u.test(system) &&
        !request.messages.some((item) => item.role === "toolResult");
    }).length);
    assert.ok(draftDeadlines.every(({ milliseconds }) => milliseconds === 600_000));
  } finally { nestedSession.session.dispose(); }
});
