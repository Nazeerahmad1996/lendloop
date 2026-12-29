"use client";

import { useConvexAuth } from "convex/react";
import { Dashboard } from "./Dashboard";
import { PublicLanding } from "./PublicLanding";
import { UserSyncGate } from "./UserSyncGate";

export function HomeClient({
  initialSignedIn = false,
}: {
  initialSignedIn?: boolean;
}) {
  const { isAuthenticated, isLoading } = useConvexAuth();

  if (isLoading && initialSignedIn) {
    return (
      <div
        role="status"
        aria-busy="true"
        className="min-h-dvh bg-canvas flex flex-col items-center justify-center p-6 gap-4"
      >
        <p className="text-sm font-medium text-ink-2">
          Loading <span translate="no">LendLoop</span>…
        </p>
        <div className="w-40 space-y-2" aria-hidden="true">
          <div className="h-2 rounded-full bg-surface animate-pulse" />
          <div className="h-2 w-2/3 mx-auto rounded-full bg-surface animate-pulse" />
        </div>
      </div>
    );
  }

  if (isLoading || !isAuthenticated) {
    return <PublicLanding authLoading={isLoading} />;
  }

  return <UserSyncGate>{(me) => <Dashboard me={me} />}</UserSyncGate>;
}
