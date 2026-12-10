// The plans, shared by the public pricing page, the in-app billing page and the server
// (src/server/plan.ts), which applies the limits. Prices exclude 18% GST, which is added at checkout.

export type PlanKey = "trial" | "starter" | "growth" | "pro";
export type Limits = {
  /** Connected social profiles (Facebook, Instagram, X), across all workspaces. */
  channels: number;
  /** AI-made posts a month: a caption and hashtags plus one image or one short video. */
  aiPosts: number;
  /** How many of those posts may be videos. */
  videoPosts: number;
  /** How many of the videos may be premium quality. */
  premiumVideos: number;
  imageRetries: number;
  videoRetries: number;
  /** Own (non-AI) posts a month; null is unlimited. */
  ownPosts: number | null;
  /** Claude premium writing: brand voice, carousel scripts and long posts. */
  premiumWriting: boolean;
  /** A ceiling on AI spend a month, in US dollars, set at the plan's worst case. Never shown as a selling point. */
  aiUsd: number;
  members: number;
};
export type Plan = {
  key: PlanKey;
  name: string;
  /** Monthly price before GST, in paise. */
  priceMinor: number | null;
  /** Yearly price before GST (two months free), in paise. */
  annualMinor: number | null;
  text: string;
  popular?: boolean;
  badge?: string;
  support: string;
  limits: Limits;
  features: string[];
};

export const TRIAL_DAYS = 7;
export const GST_RATE = 0.18;

export const PLANS: Plan[] = [
  {
    key: "starter",
    name: "Starter",
    priceMinor: 119_900,
    annualMinor: 1_199_000,
    text: "For one business or a personal brand.",
    support: "Email",
    limits: { channels: 3, aiPosts: 10, videoPosts: 0, premiumVideos: 0, imageRetries: 2, videoRetries: 0, ownPosts: 30, premiumWriting: false, aiUsd: 1.5, members: 1 },
    features: ["10 AI posts a month (images)", "3 social profiles", "2 free retries per image post", "30 of your own scheduled posts a month", "Approval before posting", "Content calendar", "Email support"],
  },
  {
    key: "growth",
    name: "Growth",
    priceMinor: 249_900,
    annualMinor: 2_499_000,
    popular: true,
    badge: "Most popular",
    text: "For growing businesses that post every week.",
    support: "WhatsApp",
    limits: { channels: 5, aiPosts: 30, videoPosts: 5, premiumVideos: 0, imageRetries: 3, videoRetries: 1, ownPosts: null, premiumWriting: true, aiUsd: 6, members: 1 },
    features: ["30 AI posts a month", "Up to 5 video posts", "5 social profiles", "3 free retries per image, 1 per video", "Premium writing with Claude", "Unlimited own scheduled posts", "WhatsApp support"],
  },
  {
    key: "pro",
    name: "Pro",
    priceMinor: 349_900,
    annualMinor: 3_499_000,
    badge: "Best value",
    text: "For brands and agencies that post every day.",
    support: "Priority WhatsApp",
    limits: { channels: 10, aiPosts: 60, videoPosts: 15, premiumVideos: 5, imageRetries: 3, videoRetries: 1, ownPosts: null, premiumWriting: true, aiUsd: 15, members: 3 },
    features: ["60 AI posts a month", "Up to 15 video posts, 5 of them premium", "10 social profiles", "3 free retries per image, 1 per standard video", "Premium writing with Claude", "Unlimited own scheduled posts", "Priority WhatsApp support"],
  },
];

/** Every new account gets this, with no card, for TRIAL_DAYS. */
export const TRIAL: Plan = {
  key: "trial",
  name: "Free trial",
  priceMinor: 0,
  annualMinor: 0,
  text: `${TRIAL_DAYS} days free with 3 AI image posts. No card needed.`,
  support: "Email",
  limits: { channels: 3, aiPosts: 3, videoPosts: 0, premiumVideos: 0, imageRetries: 2, videoRetries: 0, ownPosts: 30, premiumWriting: false, aiUsd: 0.5, members: 1 },
  features: [`${TRIAL_DAYS} days free`, "3 AI image posts", "3 social profiles", "No card needed"],
};

/** Add-ons for a month, before GST. */
export const ADD_ONS = [
  { key: "images10", name: "10 extra image posts", priceMinor: 69_900, text: "Added to this month. Each comes with the plan's free retries." },
  { key: "videos5", name: "5 extra standard video posts", priceMinor: 79_900, text: "Growth and Pro. Each comes with one free retry." },
] as const;

// "team" was the old name of Pro: a subscription or sign-up saved with it still finds the plan.
export const planNamed = (key: string | null | undefined): Plan | null => (key === "trial" ? TRIAL : PLANS.find((p) => p.key === (key === "team" ? "pro" : key)) ?? null);

export const inr = (minor: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(minor / 100);

/** "₹1,199", the price per AI post, the GST added on top and the total paid. */
export function priceParts(plan: Plan, period: "month" | "year" = "month") {
  const base = (period === "year" ? plan.annualMinor : plan.priceMinor) ?? 0;
  if (!base) return { price: "Free", perPost: "", gstMinor: 0, totalMinor: 0, monthlyEquivalent: "" };
  const gstMinor = Math.round(base * GST_RATE);
  return {
    price: inr(base),
    perPost: plan.priceMinor && plan.limits.aiPosts ? `${inr(Math.round(plan.priceMinor / plan.limits.aiPosts))} per AI post` : "",
    gstMinor,
    totalMinor: base + gstMinor,
    monthlyEquivalent: period === "year" ? `${inr(Math.round(base / 12))}/month` : "",
  };
}
