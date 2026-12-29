"use client";

import { ClerkProvider, useAuth } from "@clerk/nextjs";
import { ConvexReactClient } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import { Wrench } from "lucide-react";
import type { ReactNode } from "react";

const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
const clerkKey = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;

const isConfigured =
  Boolean(convexUrl) &&
  Boolean(clerkKey) &&
  !clerkKey!.includes("replace_me") &&
  !convexUrl!.includes("replace_me");

const convex = isConfigured ? new ConvexReactClient(convexUrl!) : null;

export function ConvexClientProvider({ children }: { children: ReactNode }) {
  if (!convex || !clerkKey || !isConfigured) {
    return (
      <div className="min-h-dvh bg-canvas text-ink flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-canvas rounded-2xl p-8 shadow-[0_12px_32px_-8px_rgba(17,17,19,0.08),0_0_0_1px_rgba(17,17,19,0.06)]">
          <div className="flex items-center gap-2.5 mb-5">
            <div className="size-7 rounded-lg bg-ink text-white flex items-center justify-center">
              <Wrench aria-hidden="true" strokeWidth={1.75} className="size-3.5" />
            </div>
            <span
              translate="no"
              className="text-[15px] font-semibold tracking-[-0.02em] text-ink"
            >
              LendLoop
            </span>
          </div>
          <h1 className="text-lg font-semibold tracking-[-0.02em] text-ink text-balance mb-2">
            Local environment setup required
          </h1>
          <p className="text-sm text-ink-2 leading-relaxed text-pretty mb-4">
            Copy{" "}
            <code className="px-1.5 py-0.5 bg-surface rounded-md font-mono text-xs text-ink">
              .env.example
            </code>{" "}
            to{" "}
            <code className="px-1.5 py-0.5 bg-surface rounded-md font-mono text-xs text-ink">
              .env.local
            </code>{" "}
            and add your Clerk publishable/secret keys and Convex URL:
          </p>
          <ul className="space-y-1.5 text-xs font-mono text-ink bg-surface p-4 rounded-xl">
            <li>NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_...</li>
            <li>CLERK_SECRET_KEY=sk_test_...</li>
            <li>NEXT_PUBLIC_CONVEX_URL=http://127.0.0.1:3210</li>
          </ul>
          <p className="text-xs text-ink-3 mt-4">
            See{" "}
            <code className="px-1.5 py-0.5 bg-surface rounded-md font-mono text-[11px] text-ink">
              README.md
            </code>{" "}
            for setup instructions.
          </p>
        </div>
      </div>
    );
  }

  return (
    <ClerkProvider publishableKey={clerkKey}>
      <ConvexProviderWithClerk client={convex} useAuth={useAuth}>
        {children}
      </ConvexProviderWithClerk>
    </ClerkProvider>
  );
}
