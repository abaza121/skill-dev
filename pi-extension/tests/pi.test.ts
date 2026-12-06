import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createAssistantMessageEventStream, getCurrentSystemMessage, getCurrentTools } from "@earendil-works/pi-ai";
import type { AssistantMessage, JsonObject, Model, TranscriptContext } from "@earendil-works/pi-ai";
import { createAgentSession, DefaultResourceLoader, SessionManager, SettingsManager } from "@earendil-works/pi-coding-agent";
import type { ExtensionUIContext, InlineExtension } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import journey from "../src/index.ts";
import { Store } from "../src/store.ts";
import { goal, profile, work } from "./fixture.ts";

test("Pi drives onboarding, text proposals, tutoring, assessment, off, and restart", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "pi-journey-pi-"));
  const agentDir = mkdtempSync(join(tmpdir(), "pi-journey-fixture-config-"));
  t.after(() => { rmSync(root, { force: true, recursive: true }); rmSync(agentDir, { force: true, recursive: true }); });
  const privateMarker = "SYNTHETIC-PRIVATE-SOURCE-TEXT";
  const draftMarker = "SYNTHETIC-UNREVIEWED-DRAFT-TEXT";
  const rawSource = `Synthetic CV\n${privateMarker}\n`;
  writeFileSync(join(root, "CV.txt"), rawSource);
  const requests: TranscriptContext[] = [];
  let baselineRequests = 0;
  let assessmentRequests = 0;
  let unexpectedCalls = 0;
  let nextSelection = "";
  let selectedModel: Model<any> | undefined;
  let startOverride: string | undefined;
  let manualBrief = goal.title;
  const dateDefaults: string[] = [];
  const notices: string[] = [];
  const statuses: Array<string | undefined> = [];
  const answers: Partial<ExtensionUIContext> = {
    async select(title, options) {
      if (nextSelection) { const option = nextSelection; nextSelection = ""; return option === "cancel" ? undefined : option; }
      if (title === "Goal type") return "project";
      if (title === "Duration unit") return "weeks";
      if (title.startsWith("Select a CV")) return options[2] ?? options[0];
      if (title.startsWith("Select a job")) return options[0];
      if (title.startsWith("Review plan")) return "Approve plan";
      if (title === "Review rubric outcomes") return "Accept evidence and complete activity";
      return options[0];
    },
    async input(title, value) {
      assert.notEqual(title, "Target outcome");
      if (title === "Number of weeks") return "3";
      return value ?? "";
    },
    async editor(title, value) {
      if (title.startsWith("Learning goal,")) return manualBrief;
      if (title === "Study start date (YYYY-MM-DD)") {
        assert.equal(value, new Date().toLocaleDateString("sv-SE"));
        dateDefaults.push(value);
        return startOverride ?? value;
      }
      return title === "Enter the answer to assess" ? "Here is the test case and the expected output." : value;
    },
    async confirm() { return true; },
    notify(text) { notices.push(text); },
    setStatus(_key, value) { statuses.push(value); },
    setWidget() {},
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
      streamSimple(model, context) {
        requests.push(structuredClone(context));
        const effective = getCurrentSystemMessage(context.messages);
        const prompt = JSON.stringify(effective);
        const last = context.messages.at(-1);
        const userText = last?.role === "user" ? (typeof last.content === "string" ? last.content :
          last.content.flatMap((part) => part.type === "text" ? [part.text] : []).join("\n")) : "";
        let result: JsonObject | undefined;
        let draft = "";
        if (userText.includes("Draft requirements")) {
          baselineRequests++;
          if (baselineRequests === 1) draft = draftMarker;
          else result = manualBrief ? { title: goal.title, baseline: profile } : { baseline: profile };
        }
        if (userText.includes("Draft a compact curriculum")) result = work;
        if (userText.includes("Prepare one focused lesson")) result = { outcome: "Write a function", explanation: "One narrow idea", example: "A short sample", exercise: "Write the boundary test", checklist: ["Show the test result"] };
        const unexpected = userText.includes("Assess the selected activity") && ++assessmentRequests === 1;
        if (userText.includes("Assess the selected activity") && !unexpected) result = { outcomes: [{ criterionId: "tests", met: true, reason: "The answer explains the test." }], observed: [{ objectiveId: "python-module", level: 3 }], feedback: "Well explained." };
        if (result) draft = result === work ? `\`\`\`json\n${JSON.stringify(result)}\n\`\`\`` : JSON.stringify(result);
        const stageClaim = userText === "Please stage the claim";
        const tool = unexpected ? "fixture_unexpected" : stageClaim ? "journey_stage" : undefined;
        const stream = createAssistantMessageEventStream();
        const response: AssistantMessage = {
          role: "assistant", api: model.api, provider: model.provider, model: model.id, timestamp: Date.now(),
          content: tool ? [{ type: "toolCall", id: `call_${requests.length}`, name: tool,
            arguments: unexpected ? {} : { action: "claim", claim: { skillId: "python", level: 2, note: "Claim from chat" } } }]
            : [{ type: "text", text: draft || "Synthetic tutor response" }],
          usage: { input: 10, output: 5, totalTokens: 15, cacheRead: 0, cacheWrite: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
          stopReason: tool ? "toolUse" : "stop",
        };
        if (draft) assert.match(prompt, /Return one complete JSON object/);
        stream.push({ type: "start", partial: response });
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
    assert.equal(statuses.at(-1), undefined);
    assert.equal(existsSync(join(root, ".journey")), false);
    await session.prompt("ordinary question");
    assert.ok(!session.systemPrompt.includes("pi_journey"));
    nextSelection = "cancel";
    await session.prompt("/journey");
    assert.equal(existsSync(join(root, ".journey")), false);
    assert.equal(requests.length, 1);
    await session.prompt("/journey");
    assert.ok(existsSync(join(root, ".journey", "manifest.json")), notices.join("\n"));
    assert.equal(new Store(root).read().goal.title, goal.title);
    assert.equal(new Store(root).read().plans[0].start, dateDefaults[0]);
    assert.equal(baselineRequests, 2);
    assert.ok(requests.some((request) => JSON.stringify(request).includes(privateMarker)));
    const drafts = requests.filter((item) => JSON.stringify(getCurrentSystemMessage(item.messages)).includes("Return one complete JSON object"));
    assert.equal(drafts.length, 3);
    assert.ok(JSON.stringify(drafts[0].messages[1]).includes(goal.title));
    for (const request of drafts) {
      assert.deepEqual(getCurrentTools(request.messages), []);
      assert.equal(request.messages.length, 2);
      assert.ok(!JSON.stringify(request).includes("ordinary question"));
    }
    assert.ok(!JSON.stringify(drafts[1]).includes(draftMarker));
    assert.ok(!JSON.stringify(sessionManager.getEntries()).includes(privateMarker));
    assert.ok(!JSON.stringify(sessionManager.getEntries()).includes(draftMarker));
    assert.equal(readFileSync(join(root, "CV.txt"), "utf8"), rawSource);
    assert.ok(readFileSync(join(root, "learning", "README.md"), "utf8").includes(goal.title));
    assert.ok(!readFileSync(join(root, "learning", "profile.md"), "utf8").includes(privateMarker));
    const beforeViews = requests.length;
    await session.prompt("/journey progress");
    assert.equal(requests.length, beforeViews);
    await session.prompt("/journey next");
    await session.prompt("What should I practice?");
    assert.equal(new Store(root).read().current, "exercise");
    const activePrompt = JSON.stringify(getCurrentSystemMessage(requests.at(-1)!.messages));
    assert.match(activePrompt, /Teach the selected Journey objective/);
    assert.match(activePrompt, /User fixture policy/);
    assert.match(activePrompt, /Other extension policy/);
    assert.ok(!JSON.stringify(requests.at(-1)).includes(privateMarker));
    await session.prompt("Please stage the claim");
    assert.equal(new Store(root).read().baseline.claims[0].level, 3);
    await session.prompt("/journey review");
    assert.equal(new Store(root).read().baseline.claims[0].level, 2, notices.join("\n"));
    await session.prompt("/journey log 45m");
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
    const exported = await session.exportToHtml(join(root, "fixture-session.html"));
    assert.ok(!readFileSync(exported, "utf8").includes(privateMarker));
    await session.prompt("/journey replan");
    assert.equal(new Store(root).read().plans.length, 2, notices.join("\n"));
    nextSelection = "Generate a new proposal with Pi";
    await session.prompt("/journey replan");
    assert.equal(new Store(root).read().plans.length, 3, notices.join("\n"));
    await session.reload();
    assert.match(statuses.at(-1) ?? "", /1\/2 complete/);
  } finally { session.dispose(); }

  const resumed = await open(root);
  try {
    const count = requests.length;
    await resumed.session.prompt("/journey progress");
    assert.equal(requests.length, count);
    assert.match(statuses.at(-1) ?? "", /1\/2 complete/);
  } finally { resumed.session.dispose(); }

  const nested = join(root, "nested");
  // Use a second Journey without a brief to exercise the optional title and date override together.
  mkdirSync(nested);
  startOverride = goal.start;
  manualBrief = "";
  const nestedSession = await open(nested);
  try {
    await nestedSession.session.prompt("/journey init --nested");
    assert.ok(existsSync(join(nested, ".journey", "manifest.json")), notices.join("\n"));
    const state = new Store(nested).read();
    assert.equal(state.goal.title, "Project learning");
    assert.equal(state.goal.start, startOverride);
    assert.equal(state.plans[0].start, startOverride);
  } finally { nestedSession.session.dispose(); }
});
