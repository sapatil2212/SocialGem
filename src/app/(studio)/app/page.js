import { redirect } from "next/navigation";

// The dashboard used to live at /app. Old links that opened something on the calendar
// (such as ?compose=true or ?repurpose=...) still work; everything else goes to Overview.
export default async function OldDashboard({ searchParams }) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) if (typeof value === "string") params.set(key, value);
  redirect(params.size ? `/calendar?${params}` : "/overview");
}
