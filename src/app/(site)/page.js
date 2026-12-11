import Link from "next/link";
import { ArrowRight } from "lucide-react";
import HeroStage, { NetworkStrip } from "@/components/site/HeroStage";
import Showcase from "@/components/site/Showcase";
import Features, { Roles } from "@/components/site/Features";
import Flight from "@/components/site/Flight";
import PlatformTable from "@/components/site/PlatformTable";
import { Button } from "@/components/ui/button";
import { Faq } from "@/components/ui/accordion";
import { FAQ } from "@/content/landing";
import PricingPlans from "@/components/site/PricingPlans";
import { TRIAL_DAYS } from "@/lib/plans";

export const metadata = {
  title: { absolute: "SocialGem: social media scheduling for small businesses" },
  description: "Plan, create and schedule social posts from one calendar. Built for shops, clinics, freelancers and small agencies.",
};


export default function LandingPage() {
  return (
    <>
      <HeroStage />
      <NetworkStrip />
      <Showcase />

      <section id="features" className="sg-section sg-wrap">
        <header className="sg-head reveal">
          <h2>Everything a small team needs to <em className="accent gradient-text">post well</em></h2>
          <p>These are working previews. Click, type and drag.</p>
        </header>
        <Features />
      </section>


      <div id="reliability" className="sg-tint"><Flight /></div>

      <section className="sg-section sg-wrap">
        <header className="sg-head reveal"><h2>Built around <em className="accent gradient-text">how you work</em></h2><p>Pick your kind of business to see a sample week.</p></header>
        <Roles />
      </section>

      <section id="platforms" className="sg-section sg-tint">
        <div className="sg-wrap">
          <header className="sg-head reveal">
            <h2>What each platform accepts</h2>
            <p>Sort by platform name or caption length.</p>
          </header>
          <PlatformTable />
        </div>
      </section>

      <section id="pricing" className="sg-section sg-wrap">
        <header className="sg-head reveal">
          <h2>Start free. <em className="accent gradient-text">Pick a plan later.</em></h2>
          <p>Try everything for {TRIAL_DAYS} days, no card needed. Prices exclude 18% GST, and you can change or cancel any time.</p>
        </header>
        <PricingPlans />
        <p className="mt-8 text-center text-sm text-muted-ink">
          Every plan includes the AI assistant, insights and the full calendar.{" "}
          <Link href="/pricing" className="font-medium text-brand-ink underline-offset-4 hover:underline">Compare plans and billing questions</Link>
        </p>
      </section>

      <section className="sg-section sg-wrap sg-faq">
        <h2>Questions, answered</h2>
        <Faq items={FAQ} />
      </section>

      <section className="sg-wrap sg-final-end">
        <div className="sg-final">
          <div aria-hidden className="sg-aurora"><i /><i /><i /></div>
          <div className="sg-final-body relative grid justify-items-center gap-6 text-center">
            <h2 className="max-w-4xl !text-[clamp(2.1rem,4.6vw,3.6rem)] !leading-[1.08]">Your next week of posts starts with <em className="accent sg-prism">one</em></h2>
            <p className="sg-final-lead max-w-2xl text-white/75">SocialGem is in early access. Set up your workspace and help shape what comes next.</p>
            <Button asChild size="lg" className="sg-final-cta shimmer bg-white text-navy hover:bg-[#ece6ff]"><Link href="/signup">Get started free <ArrowRight /></Link></Button>
          </div>
        </div>
      </section>
    </>
  );
}
