import { prisma } from "@/lib/prisma";
import { aiAllowance } from "../plan";

/** This workspace's AI use this month, for the meter at the bottom of the sidebar. */
export async function aiUsageSummary(workspaceId: string) {
  const start = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
  const where = { workspaceId, createdAt: { gte: start } };
  const [allowance, sums, byTask] = await Promise.all([
    aiAllowance(workspaceId),
    prisma.aiUsage.aggregate({ where, _sum: { inputTokens: true, outputTokens: true, images: true }, _count: true }),
    prisma.aiUsage.groupBy({ by: ["task"], where, _sum: { costUsd: true }, _count: true }),
  ]);
  return {
    spent: Number(allowance.spent.toFixed(4)),
    limit: allowance.limit,
    shared: allowance.shared,
    // Only on a plan: the same allowance in the tokens customers are sold.
    ...(allowance.shared ? { tokenLimit: allowance.tokenLimit, tokensUsed: allowance.tokensUsed } : {}),
    tokens: (sums._sum.inputTokens ?? 0) + (sums._sum.outputTokens ?? 0),
    images: sums._sum.images ?? 0,
    calls: sums._count,
    tasks: byTask.map((t) => ({ task: t.task, spent: Number(Number(t._sum.costUsd ?? 0).toFixed(4)), calls: t._count })).sort((a, b) => b.spent - a.spent),
    resetsAt: new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1)).toISOString(),
  };
}
