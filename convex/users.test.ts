import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";

describe("users & live-JWT RBAC", () => {
  beforeEach(() => {
    vi.stubEnv("ADMIN_EMAILS", "admin@lendloop.local");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns null from getMe before sync and populates after syncCurrentUser", async () => {
    const t = convexTest(schema, modules);
    const asUser = t.withIdentity({
      subject: "user_alice",
      tokenIdentifier: "https://clerk.example|user_alice",
      email: "alice@example.com",
      emailVerified: true,
      name: "Alice Johnson",
    });

    expect(await asUser.query(api.users.getMe)).toBeNull();
    const synced = await asUser.mutation(api.users.syncCurrentUser);
    expect(synced).toMatchObject({
      displayName: "Alice Johnson",
      role: "user",
      isTrustedLender: false,
      hasEmail: true,
    });
  });

  it("does NOT persist unverified email and blocks ADMIN_EMAILS elevation when emailVerified is false", async () => {
    const t = convexTest(schema, modules);

    const unverified = t.withIdentity({
      subject: "user_spoof",
      tokenIdentifier: "https://clerk.example|user_spoof",
      email: "admin@lendloop.local",
      emailVerified: false,
      name: "Spoof User",
    });
    const unverifiedSynced = await unverified.mutation(api.users.syncCurrentUser);
    expect(unverifiedSynced.role).toBe("user");
    expect(unverifiedSynced.hasEmail).toBe(false);
    await expect(unverified.query(api.users.listLenders)).rejects.toMatchObject({
      data: expect.stringContaining('"code":"FORBIDDEN"'),
    });

    const verified = t.withIdentity({
      subject: "user_real_admin",
      tokenIdentifier: "https://clerk.example|user_real_admin",
      email: "ADMIN@lendloop.local",
      emailVerified: true,
      name: "Real Admin",
    });
    const verifiedSynced = await verified.mutation(api.users.syncCurrentUser);
    expect(verifiedSynced.role).toBe("admin");
    expect(verifiedSynced.hasEmail).toBe(true);

    const lenders = await verified.query(api.users.listLenders);
    expect(lenders.length).toBe(2);
    for (const lender of lenders) {
      expect(lender).not.toHaveProperty("email");
      expect(lender).not.toHaveProperty("clerkId");
      expect(lender).not.toHaveProperty("tokenIdentifier");
    }
  });

  it("ignores undocumented top-level role claim and revokes publicMetadata.role live", async () => {
    const t = convexTest(schema, modules);

    // Top-level role claim must not grant admin.
    const topLevelRole = t.withIdentity({
      subject: "user_generic",
      tokenIdentifier: "https://clerk.example|user_generic",
      email: "generic@example.com",
      emailVerified: true,
      name: "Generic Role",
      role: "admin",
    });
    const g = await topLevelRole.mutation(api.users.syncCurrentUser);
    expect(g.role).toBe("user");

    // publicMetadata.role === "admin" grants admin
    const withAdminClaim = t.withIdentity({
      subject: "user_mod",
      tokenIdentifier: "https://clerk.example|user_mod",
      email: "mod@example.com",
      emailVerified: true,
      name: "Mod User",
      publicMetadata: { role: "admin" },
    });
    const synced = await withAdminClaim.mutation(api.users.syncCurrentUser);
    expect(synced.role).toBe("admin");
    expect((await withAdminClaim.query(api.users.listLenders)).length).toBe(2);

    // Revoking the claim immediately denies access.
    const revokedClaim = t.withIdentity({
      subject: "user_mod",
      tokenIdentifier: "https://clerk.example|user_mod",
      email: "mod@example.com",
      emailVerified: true,
      name: "Mod User",
    });
    expect((await revokedClaim.query(api.users.getMe))?.role).toBe("user");
    await expect(revokedClaim.query(api.users.listLenders)).rejects.toMatchObject({
      data: expect.stringContaining('"code":"FORBIDDEN"'),
    });

    const resynced = await revokedClaim.mutation(api.users.syncCurrentUser);
    expect(resynced.role).toBe("user");
  });

  it("enforces admin RBAC and records immutable auditLogs for setTrustedLender", async () => {
    const t = convexTest(schema, modules);
    const asAdmin = t.withIdentity({
      subject: "user_admin",
      tokenIdentifier: "https://clerk.example|user_admin",
      email: "admin@lendloop.local",
      emailVerified: true,
      name: "Admin One",
    });
    const asNeighbor = t.withIdentity({
      subject: "user_bob",
      tokenIdentifier: "https://clerk.example|user_bob",
      email: "bob@example.com",
      emailVerified: true,
      name: "Bob Neighbor",
    });

    await asAdmin.mutation(api.users.syncCurrentUser);
    const bob = await asNeighbor.mutation(api.users.syncCurrentUser);

    await expect(
      asNeighbor.mutation(api.users.setTrustedLender, {
        userId: bob._id,
        isTrustedLender: true,
      })
    ).rejects.toMatchObject({ data: expect.stringContaining('"code":"FORBIDDEN"') });
    await expect(asNeighbor.query(api.users.listAuditLogs)).rejects.toMatchObject({
      data: expect.stringContaining('"code":"FORBIDDEN"'),
    });

    await asAdmin.mutation(api.users.setTrustedLender, {
      userId: bob._id,
      isTrustedLender: true,
      reason: "5 timely loans completed",
    });
    await asAdmin.mutation(api.users.setTrustedLender, {
      userId: bob._id,
      isTrustedLender: false,
      reason: "   ",
    });

    const logs = await asAdmin.query(api.users.listAuditLogs);
    expect(logs).toHaveLength(2);
    expect(logs[0].reason).toBeUndefined(); // whitespace-only normalized
    expect(logs[1]).toMatchObject({
      actorDisplayName: "Admin One",
      action: "set_trusted_lender",
      targetType: "user",
      targetId: bob._id,
      reason: "5 timely loans completed",
    });
  });

  it("falls back to random non-reversible alias when name is omitted or control-char-only", async () => {
    const t = convexTest(schema, modules);
    const asAnon = t.withIdentity({
      subject: "user_9876543210",
      tokenIdentifier: "https://clerk.example|user_9876543210",
      email: "secret@example.com",
      emailVerified: true,
      name: "\u0001\u0002",
    });
    const user = await asAnon.mutation(api.users.syncCurrentUser);
    expect(user.displayName).toMatch(/^Neighbor [A-Z2-9]{4}$/);
    expect(user.displayName).not.toContain("3210");
    expect(user.displayName).not.toContain("secret");
  });
});
