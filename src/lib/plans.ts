// The plans, shared by the public pricing page, the in-app billing page and the server
// (src/server/plan.ts), which applies the limits. Prices exclude 18% GST, which is added at checkout.

export type PlanKey = "trial" | "starter" | "growth" | "pro";
export type Network = "facebook" | "instagram" | "youtube";
export const NETWORK_NAMES: Record<Network, string> = { facebook: "Facebook", instagram: "Instagram", youtube: "YouTube" };
/** What Starter, and the trial before it, can connect. */
const STARTER_NETWORKS: Network[] = ["facebook", "instagram", "youtube"];

export type Limits = {
  /** Connected social profiles (Facebook, Instagram, X, YouTube), across all workspaces. */
  channels: number;
  /** The only networks this plan may connect and post to; null is every one that is available. */
  networks: Network[] | null;
  /** AI-made posts a month: a caption and hashtags plus one image. */
  aiPosts: number;
  /** How many of those posts may be AI videos. Zero on every plan: we do not generate videos. */
  videoPosts: number;
  /** How many of the videos may be premium quality. */
  premiumVideos: number;
  /** Own (non-AI) posts a month; null is unlimited. */
  ownPosts: number | null;
  /** Claude premium writing: brand voice, carousel scripts and long posts. */
  premiumWriting: boolean;
  /** A ceiling on AI spend a month, in US dollars, set at the plan's worst case. Never shown as a selling point. */
  aiUsd: number;
  /** AI tokens a month. Each image and caption uses some; shown to customers instead of a count of images left. */
  aiTokens: number;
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
    priceMinor: 149_900,
    annualMinor: 1_499_000,
    text: "For one business or a personal brand.",
    support: "Email",
    limits: { channels: 3, networks: STARTER_NETWORKS, aiPosts: 30, videoPosts: 0, premiumVideos: 0, ownPosts: 0, premiumWriting: false, aiUsd: 1.5, aiTokens: 600_000, members: 1 },
    features: ["30 posts a month, with AI images", "600,000 AI tokens a month", "3 social profiles: Facebook, Instagram and YouTube", "AI captions and hashtags", "Approval before posting", "Content calendar", "Email support"],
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
    limits: { channels: 5, networks: null, aiPosts: 60, videoPosts: 0, premiumVideos: 0, ownPosts: 0, premiumWriting: true, aiUsd: 3, aiTokens: 1_200_000, members: 1 },
    features: ["60 posts a month, with AI images", "1,200,000 AI tokens a month", "5 social profiles, on any available network", "AI captions and hashtags", "Premium writing with Claude", "Approval before posting", "Content calendar", "WhatsApp support"],
  },
  {
    key: "pro",
    name: "Pro",
    priceMinor: 349_900,
    annualMinor: 3_499_000,
    badge: "Best value",
    text: "For brands and agencies that post every day.",
    support: "Priority WhatsApp",
    limits: { channels: 10, networks: null, aiPosts: 90, videoPosts: 0, premiumVideos: 0, ownPosts: 0, premiumWriting: true, aiUsd: 5, aiTokens: 2_000_000, members: 3 },
    features: ["90 posts a month, with AI images", "2,000,000 AI tokens a month", "10 social profiles, on any available network", "AI captions and hashtags", "Premium writing with Claude", "Approval before posting", "Content calendar", "Priority WhatsApp support"],
  },
];

/** Every new account gets this, with no card, for TRIAL_DAYS. */
export const TRIAL: Plan = {
  key: "trial",
  name: "Free trial",
  priceMinor: 0,
  annualMinor: 0,
  text: `${TRIAL_DAYS} days free with 3 posts and 50,000 AI tokens. No card needed.`,
  support: "Email",
  limits: { channels: 3, networks: STARTER_NETWORKS, aiPosts: 3, videoPosts: 0, premiumVideos: 0, ownPosts: 0, premiumWriting: false, aiUsd: 0.5, aiTokens: 50_000, members: 1 },
  features: [`${TRIAL_DAYS} days free`, "3 posts", "50,000 AI tokens", "3 social profiles: Facebook, Instagram and YouTube", "No card needed"],
};

/** There are no add-ons: a customer at a limit moves up to the next plan. */
export const ADD_ONS = [] as const;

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
