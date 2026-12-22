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
  const initialTab = searchParams.get("tab") === "activities" ? "activities" : "regular";
  const [tab, setTab] = useState<"regular" | "activities">(initialTab);

  return (
    <div className="space-y-4">
      <div className="inline-flex rounded-xl border border-[#dadce0] bg-[#f8f9fa] p-1">
        <button
          type="button"
          onClick={() => setTab("regular")}
          className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
            tab === "regular"
              ? "bg-white text-[#1a73e8] shadow-xs"
              : "text-[#5f6368] hover:text-[#202124]"
          }`}
        >
          Regular Attendance
        </button>
        <button
          type="button"
          onClick={() => setTab("activities")}
          className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
            tab === "activities"
              ? "bg-white text-[#1a73e8] shadow-xs"
              : "text-[#5f6368] hover:text-[#202124]"
          }`}
        >
          Activities
        </button>
      </div>

      {tab === "regular" ? regularView : <StudentActivitiesTab />}
    </div>
  );
}
