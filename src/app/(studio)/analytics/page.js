"use client";

import { inWorkspace } from "@/lib/workspace-client";
import React, { useState, useEffect } from "react";
import MetricsSummaryCards from "@/components/analytics/MetricsSummaryCards";
import GrowthChart from "@/components/analytics/GrowthChart";
import TopPostsTable from "@/components/analytics/TopPostsTable";
import PostComposerModal from "@/components/composer/PostComposerModal";
import { CalendarDays, Download, Plus, RefreshCw } from "lucide-react";
import { ChoiceMenu, Page, Toolbar, btn } from "@/components/layout/PageKit";
import { cn } from "@/lib/utils";
import { toast } from "react-hot-toast";

const DATE_RANGE_OPTIONS = [
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "90d", label: "Last 90 days" },
  { value: "365d", label: "Past 12 months" },
];

export default function AnalyticsPage() {
  const [range, setRange] = useState("30d");
  const [analyticsData, setAnalyticsData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerInitialPost, setComposerInitialPost] = useState(null);
  const [composerWithAi, setComposerWithAi] = useState(false);

  const fetchAnalytics = async (selectedRange = range) => {
    setLoading(true);
    try {
      const res = await fetch(inWorkspace(`/analytics?range=${selectedRange}`));
      if (res.ok) {
        const data = await res.json();
        setAnalyticsData(data);
      } else {
        toast.error("Failed to load analytics data");
      }
    } catch (err) {
      console.error("Error fetching analytics:", err);
      toast.error("Error connecting to analytics service");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const t = setTimeout(() => fetchAnalytics(range), 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range]);

  const handleExport = () => {
    if (!analyticsData) return;
    const blob = new Blob([JSON.stringify(analyticsData, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `analytics-report-${range}-${new Date().toISOString().split("T")[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Analytics report exported successfully!");
  };

  const handleRepurposePost = (post) => {
    setComposerInitialPost({
      title: `[Repurposed] ${post.title}`,
      description: post.description,
      platform: post.platform,
      mediaUrl: post.mediaUrl,
    });
    setComposerWithAi(true);
    setComposerOpen(true);
  };

  return (
    <>
      <Page>
        {/* 1. Overview KPI Summary Cards */}
        <MetricsSummaryCards kpis={analyticsData?.kpis} loading={loading} />

        <Toolbar>
          <ChoiceMenu icon={CalendarDays} label="Date range" value={range} options={DATE_RANGE_OPTIONS} onChange={setRange} />
          <button type="button" onClick={() => fetchAnalytics(range)} disabled={loading} aria-label="Refresh" title="Refresh" className={btn.icon}>
            <RefreshCw aria-hidden className={cn("size-4", loading && "animate-spin")} />
          </button>
          <button type="button" onClick={handleExport} disabled={!analyticsData} className={btn.secondary}>
            <Download aria-hidden className="size-4" /> Export
          </button>
          <button
            type="button"
            onClick={() => {
              setComposerInitialPost(null);
              setComposerWithAi(false);
              setComposerOpen(true);
            }}
            className={cn(btn.primary, "md:ml-auto")}
          >
            <Plus aria-hidden className="size-4" /> Schedule post
          </button>
        </Toolbar>

        {/* 2. Interactive Growth Curve Chart */}
        <GrowthChart series={analyticsData?.growthSeries} loading={loading} />

        {/* 3. Top-Performing Content Leaderboard */}
        <TopPostsTable
          posts={analyticsData?.topPosts}
          onRepurpose={handleRepurposePost}
          loading={loading}
        />
      </Page>

      {/* Composer Modal for Repurposing / Scheduling from Analytics */}
      <PostComposerModal
        isOpen={composerOpen}
        onClose={() => setComposerOpen(false)}
        initialPost={composerInitialPost}
        initialOpenAiWriter={composerWithAi}
        onPostSaved={() => {
          fetchAnalytics(range);
          toast.success("Post saved!");
        }}
      />
    </>
  );
}
