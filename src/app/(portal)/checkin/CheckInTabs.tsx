"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { StudentActivitiesTab } from "./StudentActivitiesTab";

export function CheckInTabs({
  regularView,
}: {
  regularView: React.ReactNode;
}) {
  const searchParams = useSearchParams();
  const routeKey = `${searchParams.get("tab") ?? ""}-${searchParams.get("scan") ?? ""}-${searchParams.get("qr") ?? ""}`;
  const forceRegular =
    searchParams.get("tab") === "regular" ||
    searchParams.get("scan") === "1" ||
    Boolean(searchParams.get("qr"));
  const routeTab: "activities" | "regular" = forceRegular ? "regular" : "activities";
  const [manualTab, setManualTab] = useState<{
    key: string;
    tab: "activities" | "regular";
  } | null>(null);
  const tab = manualTab?.key === routeKey ? manualTab.tab : routeTab;

  return (
    <div className="space-y-4">
      <div className="inline-flex rounded-xl border border-[#dadce0] bg-[#f8f9fa] p-1">
        <button
          type="button"
          onClick={() => setManualTab({ key: routeKey, tab: "activities" })}
          className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors cursor-pointer ${
            tab === "activities"
              ? "bg-white text-[#1a73e8] shadow-xs"
              : "text-[#5f6368] hover:text-[#202124]"
          }`}
        >
          Activity
        </button>
        <button
          type="button"
          onClick={() => setManualTab({ key: routeKey, tab: "regular" })}
          className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors cursor-pointer ${
            tab === "regular"
              ? "bg-white text-[#1a73e8] shadow-xs"
              : "text-[#5f6368] hover:text-[#202124]"
          }`}
        >
          Regular Attendance
        </button>
      </div>

      {tab === "activities" ? <StudentActivitiesTab /> : regularView}
    </div>
  );
}
