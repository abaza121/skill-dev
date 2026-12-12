import { Type, type Static, type TSchema } from "typebox";
import { Value } from "typebox/value";

const object = <T extends Record<string, TSchema>>(properties: T) =>
  Type.Object(properties, { additionalProperties: false });
const text = (maxLength = 500) => Type.String({ minLength: 1, maxLength });
const list = <T extends TSchema>(item: T, maxItems = 100) => Type.Array(item, { maxItems });
const id = Type.String({ pattern: "^[a-z0-9][a-z0-9-]{0,71}$" });
const ids = list(id);
const revision = Type.Integer({ minimum: 1, maximum: 1_000_000 });
const minutes = Type.Integer({ minimum: 1, maximum: 10_080 });
const level = Type.Integer({ minimum: 0, maximum: 5 });
const claimedLevel = Type.Union([level, Type.Null()]);
const timestamp = Type.String({ pattern: "^\\d{4}-\\d{2}-\\d{2}T" });
const digest = Type.String({ pattern: "^[a-f0-9]{64}$" });
const relativePath = text(1024);

export const goalSchema = object({
  kind: Type.Enum(["role", "capability", "project"]),
  title: text(160),
  background: Type.String({ maxLength: 2000 }),
  preferences: Type.String({ maxLength: 1000 }),
  start: Type.String({ pattern: "^\\d{4}-\\d{2}-\\d{2}$" }),
  hours: Type.Number({ minimum: 1 / 60, maximum: 168 }),
  duration: Type.Integer({ minimum: 1, maximum: 104 }),
  unit: Type.Enum(["weeks", "months"]),
});

const sourceSchema = object({
  id, kind: Type.Enum(["candidate", "goal"]), label: text(260), hash: digest,
  path: Type.Optional(relativePath), reviewed: Type.Boolean(), spans: list(text(40), 240),
});
const skillSchema = object({ id, label: text(100), aliases: list(text(80), 12), definition: text(), domain: text(80) });
const edgeSchema = object({ from: id, to: id, kind: Type.Enum(["prerequisite", "related", "part_of", "alternative"]), basis: text() });
const originSchema = object({ sourceId: id, span: text(40) });
export const claimSchema = object({
  skillId: id, level: claimedLevel, note: text(), origin: Type.Optional(originSchema),
});
const requirementSchema = object({
  id, skillId: id, description: text(), depth: Type.Integer({ minimum: 1, maximum: 5 }),
  priority: Type.Enum(["required", "preferred", "optional"]), basis: text(), origin: Type.Optional(originSchema),
});
const adjustmentSchema = object({
  requirementId: id, action: Type.Enum(["include", "deprioritize", "waive"]), reason: text(),
});
export const baselineSchema = object({
  skills: list(skillSchema), edges: list(edgeSchema, 250), claims: list(claimSchema), requirements: list(requirementSchema),
  adjustments: list(adjustmentSchema),
});
const objectiveSchema = object({
  id, skillId: id, requirements: ids, action: text(), depth: Type.Integer({ minimum: 1, maximum: 5 }), criteria: text(),
});
const criterionSchema = object({ id, description: text() });
const activitySchema = object({
  id, title: text(140), objectives: ids, predecessors: ids, minutes, output: text(),
  rubric: Type.Array(criterionSchema, { minItems: 1, maxItems: 12 }),
  resources: list(object({ title: text(160), url: Type.Optional(text(500)) }), 10),
});
export const curriculumSchema = object({ objectives: list(objectiveSchema), activities: list(activitySchema, 160) });
export const obsidianMappingSchema = object({
  kind: Type.Optional(goalSchema.properties.kind), baseline: baselineSchema, objectives: list(objectiveSchema),
  weeks: list(object({ week: revision, objectives: ids, prerequisites: list(revision, 160) }), 160),
});
const weekSchema = object({ number: revision, start: text(10), end: text(10), minutes: Type.Integer({ minimum: 0 }) });
const planSchema = object({
  version: revision, goal: goalSchema, baseline: baselineSchema,
  objectives: list(objectiveSchema), activities: list(activitySchema, 160),
  start: text(10), end: text(10), weeks: list(weekSchema, 460), capacity: Type.Integer({ minimum: 0 }),
  carried: ids,
  schedule: list(object({ activityId: id, week: revision }), 160),
  omissions: list(object({ subject: id, reason: text() }), 360),
});

export const lessonSchema = object({
  outcome: text(), explanation: text(3200), example: text(2400), exercise: text(1600), checklist: list(text(300), 12),
});
const artifactSchema = object({ path: relativePath, hash: digest });
const assistance = Type.Enum(["none", "guided", "assistant-solution", "unknown"]);
export const assessmentSchema = object({
  outcomes: list(object({ criterionId: id, met: Type.Boolean(), reason: text() }), 12),
  observed: list(object({ objectiveId: id, level }), 30), feedback: text(1200),
});
const verificationSchema = object({
  artifact: artifactSchema, executable: text(260), args: list(Type.String({ maxLength: 260 }), 25),
  exitCode: Type.Union([Type.Integer(), Type.Null()]), output: text(1600), at: timestamp,
});
const attemptSchema = object({
  id, activityId: id, planVersion: revision, submissionHash: digest,
  artifact: Type.Optional(artifactSchema), assistance, at: timestamp,
  execution: Type.Enum(["read", "inspected", "executed"]), verification: Type.Optional(verificationSchema),
  assessment: assessmentSchema,
});

export const stateSchema = object({
  schema: Type.Literal(1), id, revision, createdAt: timestamp, updatedAt: timestamp, sources: list(sourceSchema, 40),
  goal: goalSchema, baseline: baselineSchema, plans: list(planSchema, 500),
  obsidian: Type.Optional(object({ markdown: text(200_000), tutorPrompt: text(200_000) })),
  current: Type.Union([id, Type.Null()]),
  progress: list(object({ activityId: id, version: revision, status: Type.Enum(["in_progress", "submitted", "completed", "skipped", "archived"]), quality: Type.Optional(text(160)) }), 4000),
  attempts: list(attemptSchema, 4000),
  logs: list(object({ id, activityId: id, version: revision, minutes, at: timestamp }), 10000),
  lessons: list(object({ activityId: id, version: revision, lesson: lessonSchema }), 4000),
  links: list(object({ path: relativePath, label: text(100), kind: Type.Enum(["note", "project"]) }), 500),
  resources: list(object({ url: text(500), topic: text(200), at: timestamp, accessible: Type.Boolean() }), 500),
  history: list(object({ revision, reason: text(160), at: timestamp }), 15000),
});

export type Goal = Static<typeof goalSchema>;
export type Source = Static<typeof sourceSchema>;
export type Baseline = Static<typeof baselineSchema>;
export type Claim = Static<typeof claimSchema>;
export type Curriculum = Static<typeof curriculumSchema>;
export type Plan = Static<typeof planSchema>;
export type Activity = Static<typeof activitySchema>;
export type Lesson = Static<typeof lessonSchema>;
export type Assessment = Static<typeof assessmentSchema>;
export type Attempt = Static<typeof attemptSchema>;
export type Verification = Static<typeof verificationSchema>;
export type State = Static<typeof stateSchema>;

export function decode<T extends TSchema>(schema: T, data: unknown, label: string): Static<T> {
  if (!Value.Check(schema, data)) {
    const issue = Value.Errors(schema, data)[0];
    throw new Error(`${label} does not match its schema${issue?.instancePath ? ` at ${issue.instancePath}` : ""}.`);
  }
  return data as Static<T>;
}
