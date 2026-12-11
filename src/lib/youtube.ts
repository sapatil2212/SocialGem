// What YouTube asks before a video can go out, shared by the composer and the server.

export const YT_TITLE_MAX = 100;
/** YouTube counts bytes, not characters: Hindi and Marathi letters take three each. */
export const YT_DESCRIPTION_BYTES = 5000;
const YT_TAGS_MAX = 500;

/** The categories our publishing service accepts. */
export const YT_CATEGORIES = [
  { value: "22", label: "People & Blogs" },
  { value: "2", label: "Autos & Vehicles" },
  { value: "23", label: "Comedy" },
  { value: "27", label: "Education" },
  { value: "24", label: "Entertainment" },
  { value: "1", label: "Film & Animation" },
  { value: "20", label: "Gaming" },
  { value: "26", label: "How-to & Style" },
  { value: "10", label: "Music" },
  { value: "25", label: "News & Politics" },
  { value: "29", label: "Nonprofits & Activism" },
  { value: "15", label: "Pets & Animals" },
  { value: "28", label: "Science & Technology" },
  { value: "17", label: "Sports" },
  { value: "19", label: "Travel & Events" },
];

export const YT_PRIVACY = [
  { value: "public", label: "Public", hint: "Everyone can watch it" },
  { value: "unlisted", label: "Unlisted", hint: "Anyone with the link" },
  { value: "private", label: "Private", hint: "Only you" },
];

/**
 * Our publishing service cannot set YouTube's own "altered content" switch, so a video the person
 * says is altered or AI-made carries this line, and they are reminded to set the switch themselves.
 */
export const AI_NOTE = "This video contains altered or AI-generated content.";

export const bytesOf = (text: string) => new TextEncoder().encode(text).length;

/** The description as YouTube will get it. */
export const youtubeDescription = (text: string, aiContent?: boolean | null) =>
  !aiContent || text.includes(AI_NOTE) ? text.trim() : [text.trim(), AI_NOTE].filter(Boolean).join("\n\n");

/** As many tags as fit in YouTube's 500 characters. One with spaces counts two more, for its quotes. */
export function youtubeTags(tags: string[]) {
  let room = YT_TAGS_MAX;
  return tags.filter((t) => (room -= t.length + (t.includes(" ") ? 3 : 1)) >= 0);
}

export type YouTubeDetails = { title: string; description: string; madeForKids?: boolean | null; aiContent?: boolean | null };

/** Why YouTube would refuse this, or "" when it is ready. */
export function youtubeProblem({ title, description, madeForKids, aiContent }: YouTubeDetails) {
  if (!title.trim()) return "YouTube needs a title.";
  if ([...title.trim()].length > YT_TITLE_MAX) return `Keep the YouTube title to ${YT_TITLE_MAX} characters.`;
  if (/[<>]/.test(title + description)) return "YouTube does not allow < or > in a title or description.";
  if (bytesOf(youtubeDescription(description, aiContent)) > YT_DESCRIPTION_BYTES) return "The YouTube description is too long.";
  if (typeof madeForKids !== "boolean") return "Say whether the YouTube video is made for kids.";
  if (typeof aiContent !== "boolean") return "Say whether the YouTube video has altered or AI-generated content.";
  return "";
}

/** The page in YouTube Studio where a published video's details are edited, or "" when we cannot tell. */
export function youtubeStudioUrl(videoUrl: string | null | undefined) {
  const id = (videoUrl ?? "").match(/(?:[?&]v=|youtu\.be\/|\/shorts\/|\/video\/)([\w-]{11})/)?.[1];
  return id ? `https://studio.youtube.com/video/${id}/edit` : "";
}
