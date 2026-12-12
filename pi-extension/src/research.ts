import type { State } from "./schema.ts";
import { publicWebUrl, safeText, truncateUtf8 } from "./sources.ts";
import { fetchWebEvidence, readWebPage } from "./web-fetch.ts";

const references = [
  { topic: "Python", match: /\bPython\b/iu, url: "https://docs.python.org/3/tutorial/" },
  { topic: "TypeScript", match: /\bTypeScript\b/iu, url: "https://www.typescriptlang.org/docs/handbook/2/basic-types.html" },
  { topic: "JavaScript", match: /\bJavaScript\b/iu, url: "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Introduction" },
  { topic: "Node.js", match: /\bNode\s?\.?js\b/iu, url: "https://nodejs.org/learn/getting-started/introduction-to-nodejs" },
  { topic: "React", match: /\bReact(?:\.js|JS)?\b/iu, url: "https://react.dev/learn" },
  { topic: "C#", match: /\bC#(?!\w)|\bC Sharp\b/iu, url: "https://learn.microsoft.com/en-us/dotnet/csharp/tour-of-csharp/overview" },
  { topic: "Unity", match: /\bUnity(?:3D)?\b/iu, url: "https://docs.unity.com/en-us/engine/6000.6/manual" },
  { topic: "Docker", match: /\bDocker\b/iu, url: "https://docs.docker.com/learn/content/what-is-a-container/" },
  { topic: "Kubernetes", match: /\b(?:Kubernetes|K8s)\b/iu, url: "https://kubernetes.io/docs/concepts/overview/" },
  { topic: "PostgreSQL", match: /\b(?:PostgreSQL|Postgres)\b/iu, url: "https://www.postgresql.org/docs/current/tutorial-concepts.html" },
  { topic: "Git", match: /\bGit\b/iu, url: "https://git-scm.com/docs/gittutorial" },
  { topic: "GitHub Actions", match: /\bGitHub Actions\b/iu, url: "https://docs.github.com/en/actions/get-started/understand-github-actions" },
  { topic: "AWS", match: /\b(?:AWS|Amazon Web Services)\b/iu, url: "https://docs.aws.amazon.com/whitepapers/latest/aws-overview/introduction.html" },
];

type Check = State["resources"][number] & { excerpt?: string };
type SearchHit = { title: string; url: string; snippet: string };

async function search(query: string, signal: AbortSignal): Promise<SearchHit[]> {
  const target = new URL("https://www.bing.com/search?format=rss");
  target.searchParams.set("q", query);
  try {
    const response = await fetch(target, { signal, redirect: "error" });
    if (!response.ok) { await response.body?.cancel(); return []; }
    const rss = await readWebPage(response);
    const hits: SearchHit[] = [];
    const text = (value: string) => safeText(value.replace(/<[^>]*>/gu, "").replace(/&amp;/giu, "&").replace(/\s+/gu, " ").trim());
    for (const [, item] of rss.matchAll(/<item>([\s\S]*?)<\/item>/giu)) {
      const href = /<link>([^<]+)<\/link>/iu.exec(item)?.[1];
      if (!href) continue;
      try {
        const link = new URL(href.trim().replace(/&amp;/giu, "&"));
        link.search = "";
        link.hash = "";
        const url = publicWebUrl(link.href);
        const title = truncateUtf8(text(/<title>([\s\S]*?)<\/title>/iu.exec(item)?.[1] ?? ""), 180);
        const snippet = truncateUtf8(text(/<description>([\s\S]*?)<\/description>/iu.exec(item)?.[1] ?? ""), 500);
        if (title && !hits.some((hit) => hit.url === url.href)) hits.push({ title, url: url.href, snippet });
        if (hits.length === 4) break;
      } catch { /* Skip malformed search results. */ }
    }
    return hits;
  } catch { return []; }
}

export async function researchGoal(goalExcerpt: string, queries: string[], signal: AbortSignal) {
  const searchSignal = AbortSignal.any([signal, AbortSignal.timeout(8_000)]);
  const searches = await Promise.all(queries.map(async (query) => ({ query, hits: await search(query, searchSignal) })));
  signal.throwIfAborted();

  const pages = new Map<string, { url: string; topic: string; focus: string }>();
  // Read one result per query before taking the second hits, then leave room for known references.
  for (const rank of [0, 1]) {
    for (const { query, hits } of searches) {
      const hit = hits[rank];
      if (hit && pages.size < 6 && !pages.has(hit.url)) {
        pages.set(hit.url, { url: hit.url, topic: hit.title, focus: truncateUtf8(`${query} ${hit.title}`, 200) });
      }
    }
  }
  for (const { match, url, topic } of references) {
    if (pages.size >= 8) break;
    if (match.test(goalExcerpt) && !pages.has(url)) pages.set(url, { url, topic, focus: topic });
  }
  return { searches, candidates: [...pages.values()] };
}

export async function readResearch(candidates: { url: string; topic: string; focus: string }[], signal: AbortSignal): Promise<Check[]> {
  const documentSignal = AbortSignal.any([signal, AbortSignal.timeout(8_000)]);
  const excerpts = await fetchWebEvidence(candidates, documentSignal).catch(() => {
    signal.throwIfAborted();
    return [];
  });
  const checks = candidates.map(({ url, topic }, index): Check => ({ url, topic, at: new Date().toISOString(),
    accessible: Boolean(excerpts[index]), excerpt: excerpts[index] }));
  signal.throwIfAborted();
  return checks;
}
