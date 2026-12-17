"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Lightweight inline feedback state for repetitive button actions (e.g. "Saved", "Signed off", "Copied").
 * Automatically clears after `durationMs` and cleans up pending timers on unmount.
 */
export function useActionFeedback(durationMs = 2000) {
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clear = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setActiveKey(null);
  }, []);

  const trigger = useCallback(
    (key = "default") => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
      setActiveKey(key);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        setActiveKey(null);
      }, durationMs);
    },
    [durationMs]
  );

  const isDone = useCallback((key = "default") => activeKey === key, [activeKey]);

  useEffect(() => clear, [clear]);

  return { activeKey, trigger, isDone, clear };
}

