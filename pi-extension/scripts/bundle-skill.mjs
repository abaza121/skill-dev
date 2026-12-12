import { cpSync, existsSync, mkdirSync } from "node:fs";

const source = new URL("../../job-preparation-curriculum/", import.meta.url);
const destination = new URL("../skill/", import.meta.url);
if (existsSync(new URL("SKILL.md", source))) {
  mkdirSync(destination, { recursive: true });
  cpSync(new URL("SKILL.md", source), new URL("SKILL.md", destination));
  cpSync(new URL("references/", source), new URL("references/", destination), { recursive: true });
} else if (!existsSync(new URL("SKILL.md", destination))) {
  throw new Error("The original job-preparation-curriculum skill is required to pack Pi Journey.");
}
