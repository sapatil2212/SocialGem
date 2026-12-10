import { after } from "next/server";
import { answerInput, answerQuestion } from "@/server/creative/pipeline";
import { guardWorkspace } from "@/server/guard";

// The person's answer to the designer's question; the brief and words are written again.
export const POST = guardWorkspace({ body: answerInput, limit: { name: "creative-start", max: 60, seconds: 86400 } }, async ({ user, workspace, params, body }) => {
  const { job, run } = await answerQuestion(workspace, user.id, params.id, body.answer);
  after(run);
  return { job };
});
