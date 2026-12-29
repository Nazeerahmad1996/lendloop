import { auth } from "@clerk/nextjs/server";
import { HomeClient } from "@/components/HomeClient";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  let initialSignedIn = false;
  const clerkKey = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
  if (clerkKey && !clerkKey.includes("replace_me")) {
    try {
      const session = await auth();
      initialSignedIn = Boolean(session.userId);
    } catch {
      initialSignedIn = false;
    }
  }
  return <HomeClient initialSignedIn={initialSignedIn} />;
}
