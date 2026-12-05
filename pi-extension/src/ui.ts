import type { ExtensionAPI, ExtensionCommandContext, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { Static, TSchema } from "typebox";
import { decode } from "./schema.ts";
import { safeText, truncateUtf8 } from "./sources.ts";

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
