import Link from "next/link";
import { Check, CreditCard, Film, ImageIcon, Minus, RefreshCcw, ShieldCheck, Sparkles } from "lucide-react";
import { Faq } from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import PricingPlans from "@/components/site/PricingPlans";
import { ADD_ONS, PLANS, TRIAL, TRIAL_DAYS, inr, priceParts } from "@/lib/plans";

export const metadata = {
  title: "Pricing",
  description: `A ${TRIAL_DAYS}-day free trial, then AI social posts from ₹1,199 a month. Starter, Growth and Pro plans for Facebook, Instagram and X.`,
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
      row("AI posts a month", (p) => String(p.limits.aiPosts)),
      row("Video posts included", (p) => (p.limits.videoPosts ? `Up to ${p.limits.videoPosts}` : "Images only")),
      row("Video quality", (p) => (!p.limits.videoPosts ? false : p.limits.premiumVideos ? `Standard; up to ${p.limits.premiumVideos} premium` : "Standard")),
      row("Free retries per image post", (p) => String(p.limits.imageRetries)),
      row("Free retries per video post", (p) => (p.limits.videoRetries ? (p.limits.premiumVideos ? `${p.limits.videoRetries} (standard only)` : String(p.limits.videoRetries)) : false)),
      row("Premium writing with Claude", (p) => p.limits.premiumWriting),
    ],
  },
  {
    title: "Publishing",
    rows: [
      row("Social profiles (Facebook, Instagram, X)", (p) => String(p.limits.channels)),
      row("Your own (non-AI) scheduled posts", (p) => (p.limits.ownPosts === null ? "Unlimited" : `${p.limits.ownPosts} a month`)),
      row("Approval before posting", () => true),
      row("Content calendar", () => true),
    ],
  },
  { title: "Support", rows: [row("Support", (p) => p.support)] },
];

const RULES = [
  { Icon: Check, title: "Counted when you approve", text: "A post is used when you approve or schedule it, not when it is generated. Try ideas freely." },
  { Icon: RefreshCcw, title: "Free retries", text: "Each image post comes with free retries. Retries beyond your plan's limit use another post." },
  { Icon: Film, title: "Premium video", text: "Premium video has no free retry. A new try uses another video post." },
  { Icon: ShieldCheck, title: "Refunded if it fails", text: "If a post or video cannot be generated, it is returned to your balance automatically." },
];

const QUESTIONS = [
  ["What counts as an AI post?", "One AI-made social post: a caption and hashtags plus one image or one short video, ready to schedule to Facebook, Instagram or X. It counts as used when you approve or schedule it."],
  ["How does the free trial work?", `Every new account gets ${TRIAL_DAYS} days free with ${TRIAL.limits.aiPosts} AI image posts. No card is needed. When it ends, choose a plan to keep posting.`],
  ["Do unused posts carry over?", "No. Your AI posts reset at the start of every month."],
  ["What is premium writing?", "Growth and Pro use Claude for writing that needs more care: your brand voice, carousel scripts and long posts. Every plan writes captions and hashtags with AI."],
  ["What if I need more posts?", `Buy an add-on for the month: 10 extra image posts for ${inr(ADD_ONS[0].priceMinor)}, or 5 extra standard video posts for ${inr(ADD_ONS[1].priceMinor)}. Or move to a bigger plan any time.`],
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
          <h1 className="mx-auto">AI posts for less than <em className="accent gradient-text">₹60 each</em></h1>
          <p className="mx-auto mt-6 max-w-xl text-base text-muted-ink">
            Every plan writes the caption and hashtags and makes the image or video for you. Approve it, and it goes out on time. Try it free for {TRIAL_DAYS} days.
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
          Pro gives you twice the posts of Growth for {inr((pro.priceMinor ?? 0) - (growth.priceMinor ?? 0))} more a month, and {pro.limits.aiPosts / starter.limits.aiPosts}× Starter&apos;s posts at under 3× the price.
        </p>
      </section>

      <section className="container-1280 pb-16" aria-labelledby="addons">
        <h2 id="addons" className="text-center">Need more this month?</h2>
        <p className="mx-auto mt-3 max-w-xl text-center text-muted-ink">Top up any time. Add-ons are for the current month and do not carry over.</p>
        <div className="mx-auto mt-8 grid max-w-3xl gap-5 md:grid-cols-2">
          {ADD_ONS.map((a, i) => {
            const Icon = i === 0 ? ImageIcon : Film;
            return (
              <article key={a.key} className="card-interactive flex items-start gap-4 p-6">
                <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-tint text-brand-ink"><Icon aria-hidden className="size-5" /></span>
                <div>
                  <h3 className="!text-base !font-semibold">{a.name}</h3>
                  <p className="mt-1 text-sm text-muted-ink">{a.text}</p>
                  <p className="mt-3 text-2xl font-semibold tracking-tight">{inr(a.priceMinor)} <span className="text-sm font-normal text-muted-ink">+ GST</span></p>
                </div>
              </article>
            );
          })}
        </div>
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
