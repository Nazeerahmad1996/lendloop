"use client";

import { useEffect, useState } from "react";
import { formatRelativeTime } from "@/lib/constants";

export function RelativeTime({
  timestamp,
  className = "",
}: {
  timestamp: number;
  className?: string;
}) {
  const [now, setNow] = useState<number>(() => timestamp);

  useEffect(() => {
    setNow(Date.now());
    const id = window.setInterval(() => {
      setNow(Date.now());
    }, 30_000);
    return () => window.clearInterval(id);
  }, [timestamp]);

  const date = new Date(timestamp);
  return (
    <time
      dateTime={date.toISOString()}
      title={date.toLocaleString()}
      className={`tabular-nums ${className}`}
    >
      {formatRelativeTime(timestamp, now)}
    </time>
  );
}
