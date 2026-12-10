import { HttpError } from "../../errors";

/** One more try when Claude's reply stream drops (the library retries only before a reply starts). */
export async function onceMore<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (!(error instanceof HttpError) || (error.code !== "AI_PROVIDER" && error.code !== "AI_SHAPE")) throw error;
    return fn();
  }
}
