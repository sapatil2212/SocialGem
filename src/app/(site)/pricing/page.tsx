import Link from "next/link";
import { Check, CreditCard, Film, Minus, RefreshCcw, ShieldCheck, Sparkles } from "lucide-react";
import { Faq } from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import PricingPlans from "@/components/site/PricingPlans";
import { NETWORK_NAMES, PLANS, TRIAL, TRIAL_DAYS, inr, priceParts } from "@/lib/plans";

export const metadata = {
  title: "Pricing",
  description: `A ${TRIAL_DAYS}-day free trial, then AI social posts from ₹1,499 a month. Starter, Growth and Pro plans for Facebook, Instagram, YouTube and more.`,
};

type Cell = string | boolean;
const [starter, growth, pro] = PLANS;
const row = (label: string, pick: (p: (typeof PLANS)[number]) => Cell) => ({ label, cells: PLANS.map(pick) });

const GROUPS: { title: string; rows: { label: string; cells: Cell[] }[] }[] = [
  {
    title: "Price",
    rows: [
      row("Monthly price", (p) => `${priceParts(p).price}`),
      row("Price per AI post", (p) => inr(Math.round((p.priceMinor ?? 0) / p.limits.aiPosts))),
      row("Yearly price (2 months free)", (p) => priceParts(p, "year").price),
    ],
  },
  {
    title: "AI posts",
    rows: [
      row("Posts a month (with AI images)", (p) => String(p.limits.aiPosts)),
      row("AI tokens a month", (p) => p.limits.aiTokens.toLocaleString("en-IN")),
      row("AI captions and hashtags", () => true),
      row("Premium writing with Claude", (p) => p.limits.premiumWriting),
    ],
  },
  {
    title: "Publishing",
    rows: [
      row("Social profiles", (p) => String(p.limits.channels)),
      row("Networks", (p) => (p.limits.networks ? p.limits.networks.map((n) => NETWORK_NAMES[n]).join(", ") : "All available")),
      row("Approval before posting", () => true),
      row("Content calendar", () => true),
    ],
  },
  { title: "Support", rows: [row("Support", (p) => p.support)] },
];

const RULES = [
  { Icon: Check, title: "Counted when you approve", text: "A post is used when you schedule it. Each image and caption also uses AI tokens from your monthly allowance." },
  { Icon: RefreshCcw, title: "Retries use tokens", text: "A retry of an image uses its AI tokens again. Unused posts and tokens do not carry over." },
  { Icon: Film, title: "Upgrade when you need more", text: "We warn you at 80% of your posts or tokens. At 100%, move up to the next plan." },
  { Icon: ShieldCheck, title: "Refunded if it fails", text: "If a post cannot be generated, it is returned to your balance automatically." },
];

const QUESTIONS = [
  ["What counts as an AI post?", "One AI-made social post: a caption and hashtags plus one image, ready to schedule to Facebook, Instagram or YouTube. It counts as used when you approve or schedule it."],
  ["How does the free trial work?", `Every new account gets ${TRIAL_DAYS} days free with ${TRIAL.limits.aiPosts} posts and 50,000 AI tokens. No card is needed. When it ends, choose a plan to keep posting.`],
  ["Do unused posts carry over?", "No. Your AI posts reset at the start of every month."],
  ["What is premium writing?", "Growth and Pro use Claude for writing that needs more care: your brand voice, carousel scripts and long posts. Every plan writes captions and hashtags with AI."],
  ["What if I need more posts?", "Move to a bigger plan any time. There are no add-ons. Posts and AI tokens reset every month and do not carry over."],
  ["Is GST included?", "No. Prices exclude 18% GST, which is added at checkout. Every invoice shows the GST separately, with your GSTIN if you add it."],
  ["How do I pay?", "UPI, cards and more through Razorpay. Pay monthly, or yearly and get two months free. You can change or cancel your plan at any time."],
  ["Is there a free plan?", `No, but the ${TRIAL_DAYS}-day trial lets you try the whole app before you pay.`],
];

function Value({ v }: { v: Cell }) {
  if (v === true) return <Check aria-label="Included" className="mx-auto size-5 text-brand-ink" />;
  if (v === false) return <Minus aria-label="Not included" className="mx-auto size-4 text-muted-ink/60" />;
  return <span>{v}</span>;
}

export default function PricingPage() {
  return (
    <>
      <section className="mesh-bg border-b border-hairline">
        <div className="container-1280 py-20 text-center lg:py-24">
          <h1 className="mx-auto">AI posts from <em className="accent gradient-text">under ₹50 each</em></h1>
          <p className="mx-auto mt-6 max-w-xl text-base text-muted-ink">
            Every plan writes the caption and hashtags and makes the image for you. Approve it, and it goes out on time. Try it free for {TRIAL_DAYS} days.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm text-muted-ink">
            <span className="flex items-center gap-1.5"><Sparkles aria-hidden className="size-4 text-brand-ink" /> {TRIAL_DAYS}-day free trial, no card</span>
            <span className="flex items-center gap-1.5"><ShieldCheck aria-hidden className="size-4 text-brand-ink" /> Only pay for posts you approve</span>
            <span className="flex items-center gap-1.5"><CreditCard aria-hidden className="size-4 text-brand-ink" /> UPI and cards through Razorpay</span>
          </div>
        </div>
      </section>

      <section className="container-1280 py-16">
        <PricingPlans />
        <p className="mt-8 text-center text-sm text-muted-ink">All prices are in rupees and exclude 18% GST.</p>
      </section>

      <section className="container-1280 pb-16" aria-labelledby="compare">
        <h2 id="compare" className="text-center">Compare plans</h2>
        <div className="mt-8 overflow-x-auto rounded-2xl border border-hairline bg-card shadow-sm">
          <table className="w-full min-w-[640px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-hairline">
                <th scope="col" className="w-[34%] p-4 text-left font-medium text-muted-ink">Plan</th>
                {PLANS.map((p) => (
                  <th key={p.key} scope="col" className={`p-4 text-center ${p.popular ? "bg-tint/60" : ""}`}>
                    <span className="block text-base font-semibold">{p.name}</span>
                    {p.badge && <span className="mt-1 inline-block rounded-full bg-tint px-2 py-0.5 text-[11px] font-semibold text-brand-ink">{p.badge}</span>}
                  </th>
                ))}
              </tr>
            </thead>
            {GROUPS.map((g) => (
              <tbody key={g.title}>
                <tr><th colSpan={4} scope="colgroup" className="bg-tint/40 px-4 py-2 text-left text-xs font-semibold tracking-wide text-muted-ink uppercase">{g.title}</th></tr>
                {g.rows.map((r) => (
                  <tr key={r.label} className="border-t border-hairline">
                    <th scope="row" className="p-4 text-left font-normal">{r.label}</th>
                    {r.cells.map((c, i) => <td key={PLANS[i].key} className={`p-4 text-center tabular-nums ${PLANS[i].popular ? "bg-tint/60" : ""}`}><Value v={c} /></td>)}
                  </tr>
                ))}
              </tbody>
            ))}
            <tfoot>
              <tr className="border-t border-hairline">
                <td className="p-4" />
                {PLANS.map((p) => (
                  <td key={p.key} className={`p-4 text-center ${p.popular ? "bg-tint/60" : ""}`}>
                    <Button asChild variant={p.popular ? "default" : "outline"}><Link href={`/signup?plan=${p.key}`}>Try {p.name}</Link></Button>
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="mt-4 text-center text-sm text-muted-ink">
          Pro gives you {pro.limits.aiPosts - growth.limits.aiPosts} more posts than Growth for {inr((pro.priceMinor ?? 0) - (growth.priceMinor ?? 0))} more a month, and {pro.limits.aiPosts / starter.limits.aiPosts}× Starter&apos;s posts at under 3× the price.
        </p>
      </section>

      <section className="container-1280 pb-16" aria-labelledby="rules">
        <h2 id="rules" className="text-center">How posts are counted</h2>
        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {RULES.map(({ Icon, title, text }) => (
            <div key={title} className="rounded-2xl border border-hairline bg-card p-5">
              <Icon aria-hidden className="size-5 text-brand-ink" />
              <h3 className="mt-3 !text-base !font-semibold">{title}</h3>
              <p className="mt-1 text-sm text-muted-ink">{text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="sg-wrap sg-faq sg-section"><h2>About plans and billing</h2><Faq items={QUESTIONS} /></section>
    </>
  );
}
