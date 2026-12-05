import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createAssistantMessageEventStream, getCurrentSystemMessage } from "@earendil-works/pi-ai";
import type { AssistantMessage, JsonObject, Model, TranscriptContext } from "@earendil-works/pi-ai";
import { createAgentSession, DefaultResourceLoader, SessionManager, SettingsManager } from "@earendil-works/pi-coding-agent";
import type { ExtensionUIContext, InlineExtension } from "@earendil-works/pi-coding-agent";
import journey from "../src/index.ts";
import { Store } from "../src/store.ts";
import { goal, profile, work } from "./fixture.ts";

test("Pi drives onboarding, bounded proposals, tutoring, assessment, off, and restart", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "pi-journey-pi-"));
  const agentDir = mkdtempSync(join(tmpdir(), "pi-journey-fixture-config-"));
  t.after(() => { rmSync(root, { force: true, recursive: true }); rmSync(agentDir, { force: true, recursive: true }); });
  const privateMarker = "SYNTHETIC-PRIVATE-SOURCE-TEXT";
  const rawSource = `Synthetic CV\n${privateMarker}\n`;
  writeFileSync(join(root, "CV.txt"), rawSource);
  const requests: TranscriptContext[] = [];
  let baselineRequests = 0;
  let nextSelection = "";
  let selectedModel: Model<any> | undefined;
  const notices: string[] = [];
  const statuses: Array<string | undefined> = [];
  const answers: Partial<ExtensionUIContext> = {
    async select(title, options) {
      if (nextSelection) { const option = nextSelection; nextSelection = ""; return option === "cancel" ? undefined : option; }
      if (title === "Goal type") return "project";
      if (title === "Duration unit") return "weeks";
      if (title.startsWith("Select a CV")) return options[2];
      if (title.startsWith("Select a job")) return options[0];
      if (title.startsWith("Review plan")) return "Approve plan";
      if (title === "Review rubric outcomes") return "Accept evidence and complete activity";
      return options[0];
    },
    async input(title, value) {
      if (title === "Target outcome") return goal.title;
      if (title === "Study start date (YYYY-MM-DD)") return goal.start;
      if (title === "Number of weeks") return "3";
      return value ?? "";
    },
    async editor(title, value) { return title === "Enter the answer to assess" ? "Here is the test case and the expected output." : value; },
    async confirm() { return true; },
    notify(text) { notices.push(text); },
    setStatus(_key, value) { statuses.push(value); },
    setWidget() {},
  };
  const provider: InlineExtension = { name: "journey-test-provider", factory(pi) {
    pi.on("before_agent_start", (event) => { event.systemPromptOptions.sections.other_fixture = "Other extension policy"; });
    pi.on("session_start", (_event, ctx) => { selectedModel = ctx.modelRegistry.find("journey-fixture", "fixture"); });
    pi.registerProvider("journey-fixture", {
      name: "Journey synthetic provider", apiKey: "synthetic", api: "openai-completions",
      baseUrl: "https://example.invalid/v1",
      models: [{ id: "fixture", name: "Synthetic only", reasoning: false, input: ["text"],
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 50_000, maxTokens: 12_000 }],
      streamSimple(model, context) {
        requests.push(structuredClone(context));
        const effective = getCurrentSystemMessage(context.messages);
        const prompt = JSON.stringify(effective);
        let result: JsonObject | undefined;
        if (prompt.includes("Draft requirements")) result = ++baselineRequests === 1 ? { bad: true } : profile;
        if (prompt.includes("Draft a compact curriculum")) result = work;
        if (prompt.includes("Prepare one focused lesson")) result = { outcome: "Write a function", explanation: "One narrow idea", example: "A short sample", exercise: "Write the boundary test", checklist: ["Show the test result"] };
        if (prompt.includes("Assess the selected activity")) result = { outcomes: [{ criterionId: "tests", met: true, reason: "The answer explains the test." }], observed: [{ objectiveId: "python-module", level: 3 }], feedback: "Well explained." };
        const last = context.messages.at(-1);
        const stageClaim = last?.role === "user" && (typeof last.content === "string" ? last.content.includes("stage the claim") :
          last.content.some((part) => part.type === "text" && part.text.includes("stage the claim")));
        const call = result ? "journey_submit_proposal" : stageClaim ? "journey_stage" : undefined;
        const stream = createAssistantMessageEventStream();
        const response: AssistantMessage = {
          role: "assistant", api: model.api, provider: model.provider, model: model.id, timestamp: Date.now(),
          content: call ? [{ type: "toolCall", id: `call_${requests.length}`, name: call,
            arguments: result ?? { action: "claim", claim: { skillId: "python", level: 2, note: "Claim from chat" } } }]
            : [{ type: "text", text: "Synthetic tutor response" }],
          usage: { input: 10, output: 5, totalTokens: 15, cacheRead: 0, cacheWrite: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
          stopReason: call ? "toolUse" : "stop",
        };
        stream.push({ type: "start", partial: response });
        stream.push({ type: "done", reason: response.stopReason as "stop" | "toolUse", message: response });
        return stream;
      },
    });
  } };
  async function open(cwd: string) {
    const settingsManager = SettingsManager.inMemory({ compaction: { enabled: false, keepRecentTokens: 80 } });
    const resourceLoader = new DefaultResourceLoader({ cwd, agentDir, settingsManager, noContextFiles: true, noSkills: true,
      appendSystemPrompt: ["User fixture policy"], extensionFactories: [journey, provider] });
    await resourceLoader.reload();
    const sessionManager = SessionManager.create(cwd, join(agentDir, "test-sessions"));
    const { session } = await createAgentSession({ cwd, agentDir, resourceLoader, settingsManager, sessionManager });
    await session.bindExtensions({ mode: "tui", uiContext: answers as ExtensionUIContext });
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
    assert.equal(baselineRequests, 2);
    assert.ok(requests.some((request) => JSON.stringify(request).includes(privateMarker)));
    for (const request of requests.filter((item) => JSON.stringify(getCurrentSystemMessage(item.messages)).includes("Produce a proposal"))) {
      assert.deepEqual(getCurrentSystemMessage(request.messages)?.toolsAdded?.map((tool) => tool.name), ["journey_submit_proposal"]);
    }
    assert.ok(!JSON.stringify(sessionManager.getEntries()).includes(privateMarker));
    assert.equal(readFileSync(join(root, "CV.txt"), "utf8"), rawSource);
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
});
