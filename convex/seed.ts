import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { parseAdminEmails } from "./lib/auth";
import { getUtcTodayString } from "./lib/dates";

function addUtcDays(days: number): string {
  return getUtcTodayString(Date.now() + days * 86_400_000);
}

// Seed local demo data: npx convex run seed:seedDemoData
export const seedDemoData = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const ensureClock = await ctx.db
      .query("systemClock")
      .withIndex("by_key", (q) => q.eq("key", "utc_date"))
      .unique();
    if (!ensureClock) {
      await ctx.db.insert("systemClock", {
        key: "utc_date",
        currentDate: getUtcTodayString(now),
        updatedAt: now,
      });
    }

    const upsertUser = async (spec: {
      clerkId: string;
      displayName: string;
      email: string;
      role: "user" | "admin";
      isTrustedLender: boolean;
    }) => {
      const existing = await ctx.db
        .query("users")
        .withIndex("by_clerk_id", (q) => q.eq("clerkId", spec.clerkId))
        .unique();
      if (existing) return existing._id;
      return await ctx.db.insert("users", {
        clerkId: spec.clerkId,
        tokenIdentifier: `seed|${spec.clerkId}`,
        displayName: spec.displayName,
        email: spec.email,
        role: spec.role,
        isTrustedLender: spec.isTrustedLender,
        createdAt: now,
        updatedAt: now,
      });
    };

    const mayaId = await upsertUser({
      clerkId: "seed_maya",
      displayName: "Maya Patel",
      email: "maya@lendloop.local",
      role: "user",
      isTrustedLender: true,
    });
    const samId = await upsertUser({
      clerkId: "seed_sam",
      displayName: "Sam Rivera",
      email: "sam@lendloop.local",
      role: "user",
      isTrustedLender: false,
    });
    const elenaId = await upsertUser({
      clerkId: "seed_elena",
      displayName: "Elena Brooks",
      email: "elena@lendloop.local",
      role: "user",
      isTrustedLender: true,
    });

    const existingTools = await ctx.db.query("tools").take(1);
    if (existingTools.length > 0) {
      return { seeded: false, message: "Demo data already present." };
    }

    const drillId = await ctx.db.insert("tools", {
      ownerId: mayaId,
      name: "DeWalt 20V Cordless Drill",
      category: "power_tools",
      condition: "like_new",
      description: "Includes two charged batteries, charger, and bit set.",
      isRemoved: false,
      createdAt: now - 86_400_000 * 10,
      updatedAt: now - 86_400_000 * 10,
    });
    const mowerId = await ctx.db.insert("tools", {
      ownerId: mayaId,
      name: "Electric Pressure Washer",
      category: "garden",
      condition: "good",
      description: "1800 PSI washer great for decks, walkways, and patio furniture.",
      isRemoved: false,
      createdAt: now - 86_400_000 * 9,
      updatedAt: now - 86_400_000 * 9,
    });
    await ctx.db.insert("tools", {
      ownerId: elenaId,
      name: "Cast Iron Dutch Oven (6 Qt)",
      category: "kitchen",
      condition: "like_new",
      description: "Heavy enameled Dutch oven ideal for sourdough or stews.",
      isRemoved: false,
      createdAt: now - 86_400_000 * 7,
      updatedAt: now - 86_400_000 * 7,
    });
    const tentId = await ctx.db.insert("tools", {
      ownerId: elenaId,
      name: "4-Person Dome Camping Tent",
      category: "camping",
      condition: "good",
      description: "Waterproof rainfly, stakes, and footprint included. Clean and dry.",
      isRemoved: false,
      createdAt: now - 86_400_000 * 6,
      updatedAt: now - 86_400_000 * 6,
    });
    await ctx.db.insert("tools", {
      ownerId: samId,
      name: "Socket Wrench Set (48 pc)",
      category: "automotive",
      condition: "good",
      description: "Metric and SAE sockets with ratchet handle in carrying case.",
      isRemoved: false,
      createdAt: now - 86_400_000 * 5,
      updatedAt: now - 86_400_000 * 5,
    });
    await ctx.db.insert("tools", {
      ownerId: samId,
      name: "Bypass Pruning Shears",
      category: "hand_tools",
      condition: "fair",
      description: "Freshly sharpened blades for roses and light tree trimming.",
      isRemoved: false,
      createdAt: now - 86_400_000 * 4,
      updatedAt: now - 86_400_000 * 4,
    });

    // Overdue loan (ended 3 days ago) for testing Workflow 02
    const overdueLoanId = await ctx.db.insert("loans", {
      toolId: mowerId,
      toolNameSnapshot: "Electric Pressure Washer",
      toolCategorySnapshot: "garden",
      ownerId: mayaId,
      borrowerId: samId,
      startDate: addUtcDays(-7),
      endDate: addUtcDays(-3),
      note: "Cleaning the back patio before family visits.",
      status: "approved",
      decidedAt: now - 86_400_000 * 8,
      reminderCount: 1,
      lastReminderSentAt: now - 86_400_000 * 2,
      lastReminderDate: addUtcDays(-2),
      createdAt: now - 86_400_000 * 8,
      updatedAt: now - 86_400_000 * 2,
    });

    await ctx.db.insert("automationEvents", {
      loanId: overdueLoanId,
      idempotencyKey: `request_approved:${overdueLoanId}`,
      eventType: "request_approved",
      direction: "outbound_to_n8n",
      status: "delivered",
      channel: "email",
      summary: "Approval email sent to borrower",
      attempts: 1,
      createdAt: now - 86_400_000 * 8,
      updatedAt: now - 86_400_000 * 8,
      deliveredAt: now - 86_400_000 * 8,
    });
    await ctx.db.insert("automationEvents", {
      loanId: overdueLoanId,
      idempotencyKey: `seed_reminder:${overdueLoanId}`,
      eventType: "overdue_reminder",
      direction: "inbound_from_n8n",
      status: "delivered",
      channel: "email",
      summary: "Overdue reminder sent",
      attempts: 1,
      createdAt: now - 86_400_000 * 2,
      updatedAt: now - 86_400_000 * 2,
      deliveredAt: now - 86_400_000 * 2,
    });

    // 2. Active approved loan (currently out)
    await ctx.db.insert("loans", {
      toolId: tentId,
      toolNameSnapshot: "4-Person Dome Camping Tent",
      toolCategorySnapshot: "camping",
      ownerId: elenaId,
      borrowerId: mayaId,
      startDate: addUtcDays(-1),
      endDate: addUtcDays(2),
      note: "Weekend trip up at Pine Ridge.",
      status: "approved",
      decidedAt: now - 86_400_000 * 2,
      reminderCount: 0,
      createdAt: now - 86_400_000 * 3,
      updatedAt: now - 86_400_000 * 2,
    });

    // 3. Pending request
    const pendingId = await ctx.db.insert("loans", {
      toolId: drillId,
      toolNameSnapshot: "DeWalt 20V Cordless Drill",
      toolCategorySnapshot: "power_tools",
      ownerId: mayaId,
      borrowerId: elenaId,
      startDate: addUtcDays(1),
      endDate: addUtcDays(3),
      note: "Hanging two floating shelves on Saturday.",
      status: "pending",
      reminderCount: 0,
      createdAt: now - 3_600_000 * 3,
      updatedAt: now - 3_600_000 * 3,
    });
    await ctx.db.insert("automationEvents", {
      loanId: pendingId,
      idempotencyKey: `request_created:${pendingId}`,
      eventType: "request_created",
      direction: "outbound_to_n8n",
      status: "delivered",
      channel: "email",
      summary: "Request notification sent to lender",
      attempts: 1,
      createdAt: now - 3_600_000 * 3,
      updatedAt: now - 3_600_000 * 3,
      deliveredAt: now - 3_600_000 * 3,
    });

    return { seeded: true, overdueLoanId };
  },
});

// Attach sample listings and requests to a signed-in user:
// npx convex run seed:attachDemoDataToUser '{"email":"you@example.com"}'
// Admin access still comes strictly from verified Clerk JWT claims or ADMIN_EMAILS.
export const attachDemoDataToUser = internalMutation({
  args: {
    email: v.string(),
  },
  handler: async (ctx, args) => {
    const normalizedEmail = args.email.trim().toLowerCase();
    if (!normalizedEmail) {
      throw new Error("Please provide a non-empty verified email address.");
    }
    const matches = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", normalizedEmail))
      .collect();
    if (matches.length === 0) {
      throw new Error(
        `No synced user found for ${normalizedEmail}. Sign in to the app first (and ensure your Clerk JWT template includes email + email_verified).`
      );
    }
    if (matches.length > 1) {
      throw new Error(
        `Multiple user records matched ${normalizedEmail}. Resolve duplicate accounts before attaching demo data.`
      );
    }
    const user = matches[0];
    const isAllowlistedAdmin = parseAdminEmails(process.env.ADMIN_EMAILS).has(
      normalizedEmail
    );

    // Skip if already attached.
    const existingTools = await ctx.db
      .query("tools")
      .withIndex("by_owner_removed", (q) =>
        q.eq("ownerId", user._id).eq("isRemoved", false)
      )
      .collect();
    if (existingTools.some((t) => t.name === "Random Orbital Sander")) {
      return {
        attached: false,
        alreadyAttached: true,
        userId: user._id,
        isAllowlistedAdmin,
      };
    }

    const now = Date.now();
    const sam = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", "seed_sam"))
      .unique();
    const elena = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", "seed_elena"))
      .unique();

    const sanderId = await ctx.db.insert("tools", {
      ownerId: user._id,
      name: "Random Orbital Sander",
      category: "power_tools",
      condition: "like_new",
      description: "5-inch orbital sander with dust bag and 120/220 grit discs.",
      isRemoved: false,
      createdAt: now - 86_400_000 * 3,
      updatedAt: now - 86_400_000 * 3,
    });

    if (sam) {
      const incomingId = await ctx.db.insert("loans", {
        toolId: sanderId,
        toolNameSnapshot: "Random Orbital Sander",
        toolCategorySnapshot: "power_tools",
        ownerId: user._id,
        borrowerId: sam._id,
        startDate: addUtcDays(1),
        endDate: addUtcDays(3),
        note: "Refinishing a small dining table.",
        status: "pending",
        reminderCount: 0,
        createdAt: now - 1_800_000,
        updatedAt: now - 1_800_000,
      });
      await ctx.db.insert("automationEvents", {
        loanId: incomingId,
        idempotencyKey: `request_created:${incomingId}`,
        eventType: "request_created",
        direction: "outbound_to_n8n",
        status: "delivered",
        channel: "email",
        summary: "Request notification sent to lender",
        attempts: 1,
        createdAt: now - 1_800_000,
        updatedAt: now - 1_800_000,
        deliveredAt: now - 1_800_000,
      });
    }

    if (elena) {
      const elenaTool = await ctx.db
        .query("tools")
        .withIndex("by_owner_removed", (q) =>
          q.eq("ownerId", elena._id).eq("isRemoved", false)
        )
        .first();
      if (elenaTool) {
        await ctx.db.insert("loans", {
          toolId: elenaTool._id,
          toolNameSnapshot: elenaTool.name,
          toolCategorySnapshot: elenaTool.category,
          ownerId: elena._id,
          borrowerId: user._id,
          startDate: addUtcDays(2),
          endDate: addUtcDays(5),
          note: "Would love to borrow this for the weekend.",
          status: "pending",
          reminderCount: 0,
          createdAt: now - 7_200_000,
          updatedAt: now - 7_200_000,
        });
      }
    }

    return {
      attached: true,
      alreadyAttached: false,
      userId: user._id,
      isAllowlistedAdmin,
    };
  },
});
