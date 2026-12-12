import type { ExtensionAPI, ExtensionCommandContext, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { getMarkdownTheme } from "@earendil-works/pi-coding-agent";
import { Markdown } from "@earendil-works/pi-tui";
import type { Static, TSchema } from "typebox";
import { decode } from "./schema.ts";
import { safeText, truncateUtf8 } from "./sources.ts";

const lessonEntry = "journey-lesson";

export function registerLessonRenderer(pi: ExtensionAPI): void {
  pi.registerEntryRenderer<string>(lessonEntry, ({ data }) =>
    typeof data === "string" ? new Markdown(data, 1, 0, getMarkdownTheme()) : undefined);
}

export async function presentLesson(pi: ExtensionAPI, ctx: ExtensionContext, markdown: string): Promise<void> {
  if (ctx.mode === "tui") pi.appendEntry(lessonEntry, markdown);
  else await present(pi, ctx, "Journey lesson", markdown);
}

export class Cancelled extends Error {
  constructor() { super("Journey operation cancelled."); }
}

export function need<T>(value: T | undefined): T {
  if (value === undefined) throw new Cancelled();
  return value;
}

export function interactive(ctx: ExtensionContext): boolean { return ctx.hasUI && (ctx.mode === "tui" || ctx.mode === "rpc"); }

export function show(_pi: ExtensionAPI, ctx: ExtensionContext, input: string): void {
  const content = safeText(input);
  if (interactive(ctx)) ctx.ui.notify(content, "info");
  else if (ctx.mode === "print") process.stdout.write(`${content}\n`);
}

export async function present(pi: ExtensionAPI, ctx: ExtensionContext, title: string, input: string): Promise<void> {
  if (interactive(ctx)) await ctx.ui.editor(title, safeText(input));
  else show(pi, ctx, input);
}

export async function confirm(ctx: ExtensionCommandContext, title: string, description: string): Promise<void> {
  if (!(await ctx.ui.confirm(title, safeText(description)))) throw new Cancelled();
}

export async function edit<T extends TSchema>(ctx: ExtensionCommandContext, title: string, value: Static<T>, schema: T): Promise<Static<T>> {
  const text = need(await ctx.ui.editor(title, JSON.stringify(value, null, 2)));
  return decode(schema, JSON.parse(text), title);
}

export function shortLabel(text: string, limit = 120): string { return truncateUtf8(safeText(text).replace(/\s+/gu, " ").trim(), limit); }

export const setupStages = ["Researching", "Writing curriculum", "Building plan", "Saving journey", "Starting lesson"] as const;
export type SetupStage = typeof setupStages[number];

export function showProgress(ctx: ExtensionContext, progress?: SetupStage | { done: number; count: number }): void {
  if (ctx.mode !== "tui" || !ctx.hasUI) return;
  if (!progress) { ctx.ui.setWidget("journey", undefined); return; }
  const building = typeof progress === "string";
  const label = building ? progress : `Journey ${progress.done}/${progress.count}`;
  const segments = building ? setupStages.length : 10;
  const filled = building ? setupStages.indexOf(progress) : Math.floor(segments * progress.done / (progress.count || 1));
  const width = label.length + segments + (building ? 4 : 2);
  ctx.ui.setWidget("journey", (tui, theme) => {
    const frames = ["◐", "◓", "◑", "◒"];
    const bar = theme.fg("accent", "━".repeat(filled)) + theme.fg("dim", "─".repeat(segments - filled));
    let frame = 0;
    const component = {
      render() {
        return [`${building ? theme.fg("accent", `${frames[frame]} `) : ""}${theme.fg("text", label)}  ${bar}`];
      },
      invalidate() {},
    };
    const overlay = tui.showOverlay(component, { anchor: "top-right", width, margin: { right: 1 }, maxHeight: 1,
      nonCapturing: true, visible: (width, height) => width >= 28 && height >= 7 });
    const timer = building && setInterval(() => {
      frame = (frame + 1) % frames.length;
      tui.requestRender();
    }, 180).unref();
    return {
      render: () => [],
      invalidate() {},
      dispose() {
        if (timer) clearInterval(timer);
        overlay.hide();
      },
    };
  });
}
