"use client";

import { useUser } from "@clerk/nextjs";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { AlertCircle, MailWarning, X } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { api } from "@convex/_generated/api";
import { extractErrorMessage } from "@/lib/constants";

export interface SyncedUser {
  _id: string;
  displayName: string;
  role: "user" | "admin";
  isTrustedLender: boolean;
  hasEmail: boolean;
}

// Syncs the signed-in Clerk user into Convex once per session.
export function UserSyncGate({
  children,
}: {
  children: (me: SyncedUser) => ReactNode;
}) {
  const { isAuthenticated, isLoading: authLoading } = useConvexAuth();
  const { user: clerkUser, isLoaded: clerkLoaded } = useUser();
  const me = useQuery(api.users.getMe, isAuthenticated ? {} : "skip");
  const syncUser = useMutation(api.users.syncCurrentUser);
  const syncedKeyRef = useRef<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [dismissEmailWarn, setDismissEmailWarn] = useState(false);

  useEffect(() => {
    if (!isAuthenticated || !clerkLoaded || !clerkUser?.id) {
      syncedKeyRef.current = null;
      setSyncError(null);
      return;
    }
    const sessionKey = `${clerkUser.id}:${retryTick}`;
    if (syncedKeyRef.current === sessionKey) return;
    syncedKeyRef.current = sessionKey;

    let cancelled = false;
    syncUser().catch((err) => {
      if (cancelled) return;
      syncedKeyRef.current = null;
      setSyncError(extractErrorMessage(err, "Could not sync your account."));
    });
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, clerkLoaded, clerkUser?.id, retryTick, syncUser]);

  if (syncError && !me) {
    return (
      <div className="min-h-dvh bg-canvas flex items-center justify-center p-6">
        <div className="max-w-sm w-full text-center">
          <div className="size-11 rounded-full bg-danger-soft text-danger flex items-center justify-center mx-auto mb-5">
            <AlertCircle
              aria-hidden="true"
              strokeWidth={1.75}
              className="size-5"
            />
          </div>
          <h1 className="text-xl font-semibold tracking-[-0.02em] text-ink text-balance mb-2">
            Account sync failed
          </h1>
          <p className="text-sm text-ink-2 text-pretty mb-6">{syncError}</p>
          <button
            type="button"
            onClick={() => {
              setSyncError(null);
              syncedKeyRef.current = null;
              setRetryTick((n) => n + 1);
            }}
            className="min-h-11 px-5 py-2 rounded-full bg-ink text-white text-sm font-medium hover:bg-ink-hover transition-[background-color,transform] duration-150 ease-[var(--ease-out-quart)] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-ring-focus cursor-pointer"
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  if (authLoading || me === undefined || me === null) {
    return (
      <div
        role="status"
        aria-busy="true"
        className="min-h-dvh bg-canvas flex flex-col items-center justify-center p-6 gap-4"
      >
        <p className="text-sm font-medium text-ink-2">Signing you in…</p>
        <div className="w-40 space-y-2" aria-hidden="true">
          <div className="h-2 rounded-full bg-surface animate-pulse" />
          <div className="h-2 w-2/3 mx-auto rounded-full bg-surface animate-pulse" />
        </div>
      </div>
    );
  }

  return (
    <>
      {!me.hasEmail && !dismissEmailWarn && (
        <div
          role="alert"
          className="bg-warn-soft border-b border-warn/15 text-ink px-4 py-2 text-xs"
        >
          <div className="max-w-5xl mx-auto flex items-center justify-between gap-3">
            <span className="flex items-start sm:items-center gap-2 text-pretty">
              <MailWarning
                aria-hidden="true"
                strokeWidth={1.75}
                className="size-4 text-warn shrink-0 mt-0.5 sm:mt-0"
              />
              <span>
                Your account doesn’t have a verified email yet, so email updates
                are paused. Verify your email — or for local setup, add{" "}
                <code className="px-1.5 py-0.5 bg-canvas rounded-md font-mono text-[11px]">
                  email
                </code>{" "}
                and{" "}
                <code className="px-1.5 py-0.5 bg-canvas rounded-md font-mono text-[11px]">
                  email_verified
                </code>{" "}
                to your Clerk JWT template (README Step 1).
              </span>
            </span>
            <button
              type="button"
              onClick={() => setDismissEmailWarn(true)}
              aria-label="Dismiss email warning"
              className="min-h-11 min-w-11 -my-1.5 -mr-2 flex items-center justify-center rounded-full text-ink-2 hover:bg-canvas/70 hover:text-ink transition-[background-color,color,transform] duration-150 ease-[var(--ease-out-quart)] active:scale-[0.94] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-warn/50 cursor-pointer shrink-0"
            >
              <X aria-hidden="true" strokeWidth={1.75} className="size-3.5" />
            </button>
          </div>
        </div>
      )}
      {children(me)}
    </>
  );
}
