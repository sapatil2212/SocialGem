"use client";

import React from "react";
import { ArrowDownRight, ArrowUpRight, Eye, Send, TrendingUp, Users } from "lucide-react";
import { StatCard, StatGrid } from "@/components/layout/PageKit";

// Mini SVG Sparkline component
function Sparkline({ points, color = "#6d28d9", isPositive = true }) {
  if (!points || points.length < 2) return null;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const range = max - min || 1;
  const width = 80;
  const height = 28;

  const allZero = points.every((p) => p === 0);
  if (allZero) {
    return (
      <div className="shrink-0 w-20 h-7 overflow-hidden flex items-end pb-1.5 opacity-30">
        <div className="w-full h-[1.5px] border-b border-dashed border-zinc-400 dark:border-zinc-500" />
      </div>
    );
  }

  const coords = points.map((val, idx) => {
    const x = (idx / (points.length - 1)) * width;
    const y = height - ((val - min) / range) * (height - 6) - 3;
    return `${x},${y}`;
  });

  const pathD = `M ${coords.join(" L ")}`;

  return (
    <div className="shrink-0 w-20 h-7 overflow-hidden">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-full overflow-visible">
        <path
          d={pathD}
          fill="none"
          stroke={color}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

export default function MetricsSummaryCards({ kpis, loading = false }) {
  const cards = [
    {
      id: "reach",
      title: "Reach and impressions",
      tone: "brand",
      value: kpis?.totalReach?.formatted ?? "0",
      change: kpis?.totalReach?.change ?? "0%",
      isPositive: kpis?.totalReach?.isPositive ?? true,
      description: "Live views & impressions on published posts",
      Icon: Eye,
      iconColor: "text-violet-600 dark:text-violet-400",
      bgGradient: "from-violet-500/10 to-indigo-500/5",
      sparkColor: "#8b5cf6",
      sparkPoints: kpis?.totalReach?.sparkPoints || [],
    },
    {
      id: "engagement",
      title: "Engagement rate",
      tone: "emerald",
      value: kpis?.avgEngagementRate?.formatted ?? "0%",
      change: kpis?.avgEngagementRate?.change ?? "0%",
      isPositive: kpis?.avgEngagementRate?.isPositive ?? true,
      description: "Interactions, shares & comments per view",
      Icon: TrendingUp,
      iconColor: "text-emerald-600 dark:text-emerald-400",
      bgGradient: "from-emerald-500/10 to-teal-500/5",
      sparkColor: "#10b981",
      sparkPoints: kpis?.avgEngagementRate?.sparkPoints || [],
    },
    {
      id: "audience",
      title: "Channels and audience",
      tone: "sky",
      value: kpis?.totalFollowers?.formatted ?? "0 Channels",
      change: kpis?.totalFollowers?.change ?? "0%",
      isPositive: kpis?.totalFollowers?.isPositive ?? true,
      description: "Active channels receiving scheduled broadcasts",
      Icon: Users,
      iconColor: "text-sky-600 dark:text-sky-400",
      bgGradient: "from-sky-500/10 to-blue-500/5",
      sparkColor: "#0284c7",
      sparkPoints: kpis?.totalFollowers?.sparkPoints || [],
    },
    {
      id: "published",
      title: "Posts published",
      tone: "pink",
      value: kpis?.publishedPosts?.formatted ?? "0",
      change: kpis?.publishedPosts?.change ?? "0%",
      isPositive: kpis?.publishedPosts?.isPositive ?? true,
      description: "Posts dispatched across social channels",
      Icon: Send,
      iconColor: "text-pink-600 dark:text-pink-400",
      bgGradient: "from-pink-500/10 to-rose-500/5",
      sparkColor: "#ec4899",
      sparkPoints: kpis?.publishedPosts?.sparkPoints || [],
    },
  ];

  return (
    <StatGrid>
      {cards.map((card) => (
        <StatCard
          key={card.id}
          icon={card.Icon}
          tone={card.tone}
          label={card.title}
          value={card.value}
          loading={loading}
          note={
            <span className={card.isPositive ? "inline-flex items-center gap-0.5 font-medium text-emerald-600 dark:text-emerald-400" : "inline-flex items-center gap-0.5 font-medium text-destructive"}>
              {card.isPositive ? <ArrowUpRight aria-hidden className="size-3.5" /> : <ArrowDownRight aria-hidden className="size-3.5" />}
              {card.change} <span className="font-normal text-muted-ink">vs previous period</span>
            </span>
          }
          aside={<span className="hidden sm:block"><Sparkline points={card.sparkPoints} color={card.sparkColor} isPositive={card.isPositive} /></span>}
        />
      ))}
    </StatGrid>
  );
}
