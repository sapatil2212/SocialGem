"use client";

import Link from "next/link";
import { useState } from "react";
import { Tabs } from "radix-ui";
import { ArrowRight, CalendarCheck, CircleAlert, FilePenLine, PenTool, Stethoscope, Store, Users } from "lucide-react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { FaFacebook, FaInstagram, FaYoutube } from "react-icons/fa";
import { FaXTwitter } from "react-icons/fa6";
import { FiBriefcase, FiCheck, FiImage } from "react-icons/fi";
import { Button } from "@/components/ui/button";
import { TRIAL_DAYS } from "@/lib/plans";

const VERSIONS = [
  { key: "fb", label: "Facebook", Icon: FaFacebook, text: "New frames are in. Drop by before 8 pm and our optician will help you choose." },
  { key: "ig", label: "Instagram", Icon: FaInstagram, text: "New frames, same honest advice.\n\n#eyewear #punestyle" },
  { key: "x", label: "X", Icon: FaXTwitter, text: "New frames are in. Open till 8 tonight." },
];

function ComposeMini() {
  const [tab, setTab] = useState("fb");
  const current = VERSIONS.find((v) => v.key === tab);
  return (
    <div className="sg-mini">
      <div className="sg-mini-tabs" role="group" aria-label="Platform version">
        {VERSIONS.map(({ key, label, Icon }) => (
          <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)}>
            <Icon aria-hidden="true" /> {label}
          </button>
        ))}
      </div>
      <AnimatePresence mode="wait" initial={false}>
        <motion.p key={tab} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
          {current.text}
        </motion.p>
      </AnimatePresence>
      <div className="sg-mini-foot"><FiImage aria-hidden="true" /> 1 photo <span>{[...current.text].length} characters</span></div>
    </div>
  );
}

function CalendarMini() {
  const [picked, setPicked] = useState([4, 10, 18]);
  return (
    <div className="sg-mini">
      <div className="sg-mini-head"><strong>This month</strong><span>{picked.length} scheduled</span></div>
      <div className="sg-cal">
        {Array.from({ length: 28 }, (_, i) => {
          const on = picked.includes(i);
          return (
            <button
              key={i}
              type="button"
              aria-pressed={on}
              aria-label={`Day ${i + 1}`}
              onClick={() => setPicked((p) => (on ? p.filter((d) => d !== i) : [...p, i]))}
            >
              {i + 1}
              {on && <motion.i layoutId={`dot-${i}`} initial={{ scale: 0 }} animate={{ scale: 1 }} />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const METERS = [["X", 280], ["Threads", 500], ["Instagram", 2200]];

function LimitMini() {
  const [length, setLength] = useState(240);
  return (
    <div className="sg-mini">
      <label className="sg-mini-head">
        <strong>Post length</strong><span>{length} characters</span>
        <input type="range" min="20" max="700" value={length} onChange={(e) => setLength(Number(e.target.value))} />
      </label>
      {METERS.map(([name, max]) => {
        const over = length > max;
        return (
          <div key={name} className={`sg-limit ${over ? "is-over" : ""}`}>
            <span>{name}</span>
            <div className="sg-meter"><i style={{ transform: `scaleX(${Math.min(1, length / max)})` }} /></div>
            <b>{over ? `${length - max} over` : "Fits"}</b>
          </div>
        );
      })}
    </div>
  );
}

const BRANDS = [
  { name: "Aarogya Dental", color: "#6d28d9", posts: 6 },
  { name: "Filter & Co.", color: "#e0762d", posts: 11 },
  { name: "Meher Boutique", color: "#b8407a", posts: 4 },
];

function BrandMini() {
  const [at, setAt] = useState(0);
  return (
    <div className="sg-mini sg-brands">
      <div role="group" aria-label="Brand">
        {BRANDS.map((b, i) => (
          <button key={b.name} type="button" aria-pressed={at === i} onClick={() => setAt(i)}>
            <span style={{ background: b.color }}>{b.name[0]}</span>{b.name}{at === i && <FiCheck aria-hidden="true" />}
          </button>
        ))}
      </div>
      <motion.div key={at} className="sg-brand-now" initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }}>
        <FiBriefcase aria-hidden="true" />
        <b>{BRANDS[at].posts}</b>
        <span>posts this week, only for {BRANDS[at].name}</span>
      </motion.div>
    </div>
  );
}

const CARDS = [
  { tone: "sky", Demo: ComposeMini, title: "One post, a version for each platform", text: "Change the Instagram caption without touching the Facebook one." },
  { tone: "mint", Demo: CalendarMini, title: "See the whole month", text: "Pick a day, drag to move, and spot the gaps before your followers do." },
  { tone: "peach", Demo: LimitMini, title: "Know before you schedule", text: "Limits are checked as you type, so posts do not fail later." },
  { tone: "lilac", Demo: BrandMini, title: "A separate space for every brand", text: "Keep each client's accounts, media and calendar apart." },
];

export default function Features() {
  return (
    <MotionConfig reducedMotion="user">
      <div className="sg-cards">
        {CARDS.map(({ tone, Demo, title, text }) => (
          <article key={title} className="sg-feature card-interactive reveal">
            <div className={`sg-stage-box is-${tone}`}><Demo /></div>
            <h3>{title}</h3>
            <p>{text}</p>
          </article>
        ))}
      </div>
    </MotionConfig>
  );
}

const CHANNELS = {
  fb: { name: "Facebook", Icon: FaFacebook, color: "#1877f2" },
  ig: { name: "Instagram", Icon: FaInstagram, color: "#e4127b" },
  yt: { name: "YouTube", Icon: FaYoutube, color: "#ff0000" },
};
const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

// Sample businesses shown on the landing page.
const ROLES = [
  {
    key: "shop", label: "Shops and cafés", Icon: Store,
    title: "Plan on Monday, serve all week",
    lead: "Sit down once with your chai, line up the week, then get back to your customers.",
    points: [
      ["Line up offers before the rush", "Schedule the weekend deal while the shop is still quiet."],
      ["Reuse photos you already have", "Keep your best shots in one library and pick from it."],
      ["Post while you are at the counter", "Scheduled posts go out on time without you."],
    ],
    account: "Filter & Co.", kind: "Café",
    posts: [
      { day: "Mon", time: "9:00 am", text: "Monsoon menu is here. Open till 10 tonight.", on: ["fb", "ig"], status: "Scheduled" },
      { day: "Wed", time: "5:30 pm", text: "Ginger chai and masala toast, the rainy day pair.", on: ["ig"], status: "Scheduled" },
      { day: "Sat", time: "11:00 am", text: "Weekend special: two filter coffees, one free bun.", on: ["fb", "ig"], status: "Scheduled" },
    ],
  },
  {
    key: "clinic", label: "Clinics", Icon: Stethoscope,
    title: "Stay visible between appointments",
    lead: "Keep patients informed with a steady plan you have read and checked yourself.",
    points: [
      ["Share camps and timings early", "Tell families about a check-up day well ahead."],
      ["Keep a steady, calm presence", "A few helpful posts a week, spaced out for you."],
      ["Check every post before it goes", "Leave it as a draft until you are happy with it."],
    ],
    account: "Aarogya Dental", kind: "Dental clinic",
    posts: [
      { day: "Tue", time: "10:00 am", text: "Free check-ups for children this Saturday.", on: ["fb", "ig"], status: "Scheduled" },
      { day: "Thu", time: "6:00 pm", text: "Two minutes, twice a day. A simple brushing guide.", on: ["ig", "yt"], status: "Draft" },
      { day: "Fri", time: "9:30 am", text: "Open till 8 pm this week. Call to book a slot.", on: ["fb"], status: "Scheduled" },
    ],
  },
  {
    key: "free", label: "Freelancers", Icon: PenTool,
    title: "Show your work without losing a day",
    lead: "Finish the client work first. Your own posts are already planned.",
    points: [
      ["Batch a month in one sitting", "Fill the calendar once, then get on with client work."],
      ["Adjust tone for each platform", "Edit one caption without touching the others."],
      ["Move posts when plans change", "Drag a post to a better day on the calendar."],
    ],
    account: "Studio Rhea", kind: "Brand designer",
    posts: [
      { day: "Mon", time: "11:00 am", text: "Three logos, one brief. Here is how we chose.", on: ["ig"], status: "Scheduled" },
      { day: "Thu", time: "7:00 pm", text: "From first sketch to shopfront in 40 seconds.", on: ["ig", "yt"], status: "Scheduled" },
      { day: "Sun", time: "10:00 am", text: "Two project slots open for next month.", on: ["fb", "ig"], status: "Draft" },
    ],
  },
  {
    key: "agency", label: "Small agencies", Icon: Users,
    title: "Every client in its own space",
    lead: "Move between brands with confidence and catch problems before a client does.",
    points: [
      ["Accounts never mix between clients", "Each brand has its own channels, media and calendar."],
      ["Set a timezone per brand", "Posts go out at the client's local time."],
      ["See failures across clients", "Anything that needs attention is easy to spot."],
    ],
    account: "Northlight Media", kind: "3 client spaces",
    posts: [
      { day: "Tue", time: "9:00 am", client: "Meher Boutique", text: "Wedding season orders are open.", on: ["fb", "ig"], status: "Scheduled" },
      { day: "Wed", time: "1:00 pm", client: "Filter & Co.", text: "Lunch thali, in one photo.", on: ["ig"], status: "Needs check" },
      { day: "Fri", time: "6:30 pm", client: "Aarogya Dental", text: "Meet our new children's dentist.", on: ["fb", "yt"], status: "Scheduled" },
    ],
  },
];
const STATUS = { Scheduled: [CalendarCheck, "is-ok"], Draft: [FilePenLine, "is-draft"], "Needs check": [CircleAlert, "is-warn"] };

function SampleWeek({ role }) {
  return (
    <figure className="sg-week-card" aria-label={`Sample week for ${role.account}`}>
      <figcaption>
        <span className="sg-week-avatar" aria-hidden="true">{role.account[0]}</span>
        <span className="sg-week-name"><strong>{role.account}</strong><small>{role.kind}</small></span>
        <em>Sample week</em>
      </figcaption>
      <ol className="sg-week-days" aria-hidden="true">
        {WEEK.map((d) => <li key={d} className={role.posts.some((p) => p.day === d) ? "is-on" : undefined}>{d}</li>)}
      </ol>
      <ul className="sg-week-posts">
        {role.posts.map((post) => {
          const [Icon, tone] = STATUS[post.status];
          return (
            <li key={post.text}>
              <p className="sg-week-when"><strong>{post.day}</strong><span>{post.time}</span></p>
              <div>
                {post.client && <p className="sg-week-client">{post.client}</p>}
                <p className="sg-week-text">{post.text}</p>
                <p className="sg-week-meta">
                  <span className="sg-week-on">
                    {post.on.map((c) => {
                      const { name, Icon: Logo, color } = CHANNELS[c];
                      return <span key={c} title={name}><Logo aria-hidden="true" style={{ color }} /><span className="sr-only">{name}</span></span>;
                    })}
                  </span>
                  <span className={`sg-week-status ${tone}`}><Icon aria-hidden="true" />{post.status}</span>
                </p>
              </div>
            </li>
          );
        })}
      </ul>
    </figure>
  );
}

export function Roles() {
  return (
    <Tabs.Root defaultValue="shop" className="sg-roles reveal">
      <Tabs.List className="sg-role-tabs" aria-label="Type of business">
        {ROLES.map(({ key, label, Icon }) => (
          <Tabs.Trigger key={key} value={key}><Icon aria-hidden="true" />{label}</Tabs.Trigger>
        ))}
      </Tabs.List>
      {/* All panels share one grid cell, so switching never moves the page. */}
      <div className="sg-role-panels">
        {ROLES.map((role) => (
          <Tabs.Content key={role.key} value={role.key} forceMount className="sg-role">
            <div className="sg-role-copy">
              <h3>{role.title}</h3>
              <p className="sg-role-lead">{role.lead}</p>
              <ul>
                {role.points.map(([name, detail]) => (
                  <li key={name}><span className="sg-role-tick"><FiCheck aria-hidden="true" /></span><div><strong>{name}</strong><p>{detail}</p></div></li>
                ))}
              </ul>
              <Button asChild size="lg" className="w-fit"><Link href="/signup">Start {TRIAL_DAYS}-day free trial <ArrowRight aria-hidden="true" /></Link></Button>
            </div>
            <div className="sg-role-art"><SampleWeek role={role} /></div>
          </Tabs.Content>
        ))}
      </div>
    </Tabs.Root>
  );
}
