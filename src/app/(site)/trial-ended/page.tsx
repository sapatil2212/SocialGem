import Link from "next/link";
import { getServerSession } from "next-auth/next";
import { Check, CircleAlert, CreditCard, Mail } from "lucide-react";
import SignOutButton from "@/components/site/SignOutButton";
import { authOptions } from "@/lib/auth";
import { PLANS, priceParts } from "@/lib/plans";
import { chosenPlan, paymentLink } from "@/server/onboarding";

export const metadata = { title: "Your free trial has ended", robots: { index: false } };

// Where people land when their 7-day trial is over: at sign-in, or from inside the app.
export default async function TrialEnded() {
  const session = await getServerSession(authOptions).catch(() => null);
  const user = session?.user as { id?: string; email?: string | null } | undefined;
  const picked = user?.id ? (await chosenPlan(user.id)).key : "growth";

  return (
    <section className="mesh-bg border-b border-hairline">
      <div className="container-1280 py-16 lg:py-20">
        <div className="mx-auto max-w-2xl text-center">
          <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-destructive/10 text-destructive"><CircleAlert aria-hidden className="size-7" /></span>
          <h1 className="mx-auto mt-5 !text-[clamp(1.8rem,3.5vw,2.6rem)]">Your free trial has ended</h1>
          <p className="mx-auto mt-4 max-w-xl text-muted-ink">
            Thanks for trying SocialGem. Your posts, channels and media are safe. Choose a plan and pay to sign in again and keep scheduling. Prices exclude 18% GST.
          </p>
          {user?.email && <p className="mt-3 text-sm text-muted-ink">Signed in as <b className="text-foreground">{user.email}</b> · <SignOutButton /></p>}
        </div>

        <div className="mt-10 grid items-stretch gap-5 md:grid-cols-3">
          {PLANS.map((plan) => {
            const { price, perPost } = priceParts(plan);
            const mine = plan.key === picked;
            return (
              <article key={plan.key} className={`card-interactive relative flex flex-col p-6 ${mine ? "!border-brand shadow-xl" : ""}`}>
                {mine && <span className="gradient-brand absolute -top-3 left-6 rounded-full px-3 py-1 text-xs font-semibold">{user?.id ? "Your pick" : "Most popular"}</span>}
                <h2 className="!text-[1.2rem]">{plan.name}</h2>
                <p className="mt-1 min-h-10 text-sm text-muted-ink">{plan.text}</p>
                <p className="mt-4 flex items-baseline gap-1.5"><span className="text-3xl font-semibold tracking-tight">{price}</span><span className="text-muted-ink">/ month</span></p>
                <p className="mt-1 text-sm text-muted-ink">{perPost} · + 18% GST</p>
                <ul className="mt-5 mb-7 grid gap-2 text-sm">
                  {plan.features.slice(0, 4).map((f) => <li key={f} className="flex gap-2"><Check aria-hidden className="mt-0.5 size-4 shrink-0 text-brand-ink" />{f}</li>)}
                </ul>
                <a href={paymentLink(plan.key)} className={`mt-auto inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold ${mine ? "bg-brand text-white hover:bg-brand-hover" : "border border-hairline bg-card hover:border-brand/40"}`}>
                  <CreditCard aria-hidden className="size-4" /> Pay for {plan.name}
                </a>
              </article>
            );
          })}
        </div>
        <p className="mt-8 flex flex-wrap items-center justify-center gap-x-2 text-center text-sm text-muted-ink">
          <Mail aria-hidden className="size-4" /> Paid already, or need help? <Link href="/contact" className="font-medium text-brand-ink hover:underline">Contact us</Link> and we will switch your account on.
        </p>
      </div>
    </section>
  );
}
