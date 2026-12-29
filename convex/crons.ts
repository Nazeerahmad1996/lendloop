import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.daily(
  "refresh system clock",
  { hourUTC: 0, minuteUTC: 0 },
  internal.clock.refreshSystemClock
);

crons.interval(
  "reconcile stuck automation events",
  { minutes: 15 },
  internal.automation.reconcileStuckEvents
);

export default crons;
