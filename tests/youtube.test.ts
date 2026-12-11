import { describe, expect, it } from "vitest";
import { AI_NOTE, youtubeDescription, youtubeProblem, youtubeStudioUrl, youtubeTags } from "../src/lib/youtube";

const ready = { title: "Monsoon menu", description: "What is new", madeForKids: false, aiContent: false };

describe("what YouTube asks", () => {
  it("wants a title and both answers, and takes no for an answer", () => {
    expect(youtubeProblem(ready)).toBe("");
    expect(youtubeProblem({ ...ready, title: " " })).toContain("title");
    expect(youtubeProblem({ ...ready, title: "x".repeat(101) })).toContain("100");
    expect(youtubeProblem({ ...ready, madeForKids: null })).toContain("kids");
    expect(youtubeProblem({ ...ready, aiContent: undefined })).toContain("AI");
    expect(youtubeProblem({ ...ready, description: "a > b" })).toContain(">");
  });
  it("counts the description in bytes, so long Marathi text is caught before YouTube refuses it", () => {
    expect(youtubeProblem({ ...ready, description: "a".repeat(5000) })).toBe("");
    expect(youtubeProblem({ ...ready, description: "म".repeat(1700) })).toContain("too long");
    // The note takes room too.
    expect(youtubeProblem({ ...ready, description: "a".repeat(5000), aiContent: true })).toContain("too long");
  });
  it("adds the AI note once, and only when there is altered content", () => {
    expect(youtubeDescription("Hi", false)).toBe("Hi");
    expect(youtubeDescription("Hi", true)).toBe(`Hi\n\n${AI_NOTE}`);
    expect(youtubeDescription(youtubeDescription("Hi", true), true)).toBe(`Hi\n\n${AI_NOTE}`);
  });
  it("keeps tags within 500 characters", () => {
    expect(youtubeTags(Array.from({ length: 60 }, () => "x".repeat(19))).length).toBe(25);
  });
  it("links to the video in YouTube Studio", () => {
    for (const u of ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://youtu.be/dQw4w9WgXcQ", "https://youtube.com/shorts/dQw4w9WgXcQ"]) expect(youtubeStudioUrl(u)).toBe("https://studio.youtube.com/video/dQw4w9WgXcQ/edit");
    expect(youtubeStudioUrl(null)).toBe("");
  });
});
