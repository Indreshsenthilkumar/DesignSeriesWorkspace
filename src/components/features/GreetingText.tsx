"use client";

import { useEffect, useState } from "react";
import { greeting } from "@/lib/dates";

/**
 * Live IST greeting text that recomputes on mount and every 30s so Next.js
 * Router Cache never shows a stale Morning/Afternoon/Evening label across
 * client-side navigation or time-of-day boundaries.
 */
export function GreetingText({ initialGreeting }: { initialGreeting: string }) {
  const [text, setText] = useState(initialGreeting);

  useEffect(() => {
    const sync = () => {
      if (document.hidden) return;
      setText(greeting(new Date()));
    };
    sync();
    const id = window.setInterval(sync, 60_000);
    return () => window.clearInterval(id);
  }, []);

  return <span suppressHydrationWarning>{text}</span>;
}
