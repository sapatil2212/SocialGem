import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, vi } from "vitest";

// The image benchmark: the /design chat's own art direction, prompt, painting and check, run on
// the fixed set in scripts/benchmark/prompts.json. Paid. Results go to a folder, one line each.
//
//   BENCHMARK=food-1,beauty-1 npx vitest run tests/image-benchmark.live.test.ts
//   BENCHMARK=all BENCHMARK_ENGINE=gemini BENCHMARK_OUT=<folder> npx vitest run tests/image-benchmark.live.test.ts
//
// To catch regressions, run the same ids before and after changing the prompt or model, and compare
// results.jsonl (check failures, cost, time) and the pictures side by side. Add your own verdict in
// the "human" column of each line: the automatic check is a judgement, not a measurement.

const spend: number[] = [];
vi.mock("@/lib/prisma", () => ({ prisma: { aiUsage: { aggregate: async () => ({ _sum: { costUsd: 0 } }), create: async ({ data }: { data: { costUsd: string } }) => (spend.push(Number(data.costUsd)), {}) } } }));
vi.mock("@/server/plan", () => ({ aiAllowance: async () => ({ limit: 50, spent: 0, shared: false }) }));
const wanted = process.env.BENCHMARK;
if (wanted) process.loadEnvFile(".env");

type Case = { id: string; category: string; request: string; subject: string; composition: string; style: string; format: string; words: string[] };

describe.skipIf(!wanted)("image benchmark", () => {
  const all = JSON.parse(readFileSync("scripts/benchmark/prompts.json", "utf8")) as Case[];
  const picked = wanted === "all" ? all : all.filter((c) => (wanted ?? "").split(",").includes(c.id));
  const out = process.env.BENCHMARK_OUT || "scripts/probe-output/benchmark";
  const engine = (process.env.BENCHMARK_ENGINE || "muapi") as "muapi" | "gemini" | "flux";

  it(`runs ${picked.length} cases on ${engine}`, async () => {
    mkdirSync(out, { recursive: true });
    const { direct } = await import("../src/server/creative/chat/art-director");
    const { paint } = await import("../src/server/creative/chat/paint");
    const { contextFrom } = await import("../src/server/creative/brand-context");
    const { canvasFor } = await import("../src/server/creative/formats");
    const ctx = contextFrom("Benchmark Co", null, []);
    const actor = { workspaceId: "benchmark", userId: "benchmark" };
    for (const c of picked) {
      const before = spend.reduce((n, v) => n + v, 0);
      const started = Date.now();
      try {
        const canvas = canvasFor(c.format as "ig_portrait");
        const direction = await direct(actor, { messages: [{ role: "user", text: c.request }], ctx, format: c.format, hasLogo: false, keepProduct: false, hasPicture: false, attached: [] });
        const expected = `${c.request}\nExpected subject: ${c.subject}. Composition: ${c.composition}. Style: ${c.style}.`;
        const made = await paint(actor, { direction, ctx, canvas, request: expected, sharp: false, engine, references: [] }, { keep: async () => "bg", step: async () => {} });
        writeFileSync(join(out, `${c.id}-${engine}.jpg`), made.final);
        appendFileSync(join(out, "results.jsonl"), `${JSON.stringify({
          id: c.id, category: c.category, engine, model: made.result.model, aspectRatio: made.result.aspectRatio, seconds: Math.round((Date.now() - started) / 1000),
          costUsd: Number((spend.reduce((n, v) => n + v, 0) - before).toFixed(4)), wordsExpected: c.words, wordsAsked: direction.words, check: made.qa.status,
          issues: made.qa.issues.map((i) => ({ check: i.check, fixed: i.fixed, message: i.message })), prompt: made.prompt, human: "",
        })}\n`);
      } catch (error) {
        appendFileSync(join(out, "results.jsonl"), `${JSON.stringify({ id: c.id, engine, error: (error as Error).message })}\n`);
      }
    }
  }, 60 * 60_000);
});
