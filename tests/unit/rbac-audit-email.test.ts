import { describe, expect, it, vi } from "vitest";

import { canManageRole, DEFAULT_ROLE_PERMISSIONS, PERMISSIONS } from "@/lib/permissions";
import { inviteUserSchema, userUpdateSchema } from "@/lib/validation/admin";
import { audit, scrubMetadata } from "@/server/audit";
import { sendEmailSafely } from "@/server/email";
import type { EmailProvider } from "@/server/email/types";
import { inquiryNotification, inviteEmail, passwordSetupEmail } from "@/server/email/templates";

describe("role matrix", () => {
  it("owner/admin have everything; viewer only reads", () => {
    expect([...DEFAULT_ROLE_PERMISSIONS.owner].sort()).toEqual([...PERMISSIONS].sort());
    expect(DEFAULT_ROLE_PERMISSIONS.viewer).toEqual(["cms.read"]);
  });
  it("editors cannot publish, delete, see rates or inquiries", () => {
    const e = new Set(DEFAULT_ROLE_PERMISSIONS.editor);
    for (const p of ["projects.publish", "projects.delete", "sponsorship.rates", "inquiries.read", "media.delete", "users.manage"] as const) expect(e.has(p), p).toBe(false);
  });
  it("managers can see rates but not manage users or settings", () => {
    const m = new Set(DEFAULT_ROLE_PERMISSIONS.manager);
    expect(m.has("sponsorship.rates")).toBe(true);
    expect(m.has("users.manage")).toBe(false);
    expect(m.has("settings.write")).toBe(false);
  });
  it("single-owner rule: nobody can grant or modify the owner role", () => {
    expect(canManageRole("owner", "editor", "admin")).toBe(true);
    expect(canManageRole("owner", "owner", "admin")).toBe(false);
    expect(canManageRole("owner", "editor", "owner")).toBe(false);
    expect(canManageRole("admin", "editor", "manager")).toBe(true);
    expect(canManageRole("admin", "owner", "admin")).toBe(false);
    expect(canManageRole("admin", "editor", "owner")).toBe(false);
    expect(canManageRole("manager", "viewer", "editor")).toBe(false);
  });
  it("user invite and update schemas reject the owner role", () => {
    expect(inviteUserSchema.safeParse({ email: "a@example.com", fullName: "A", role: "owner" }).success).toBe(false);
    expect(inviteUserSchema.safeParse({ email: "a@example.com", fullName: "A", role: "admin" }).success).toBe(true);
    expect(userUpdateSchema.safeParse({ fullName: "A", role: "owner", isActive: "on" }).success).toBe(false);
    expect(userUpdateSchema.safeParse({ fullName: "A", role: "admin", isActive: "on" }).success).toBe(true);
  });
});

describe("audit metadata scrubbing and owner privacy", () => {
  it("redacts secrets and internal rates", () => {
    const out = scrubMetadata({ password: "x", apiKey: "k", nested: { token: "t", standardRate: 5000, ok: "fine" }, list: [{ secret: 1 }] }) as Record<string, unknown>;
    expect(out.password).toBe("[redacted]");
    expect(out.apiKey).toBe("[redacted]");
    expect((out.nested as Record<string, unknown>).token).toBe("[redacted]");
    expect((out.nested as Record<string, unknown>).standardRate).toBe("[redacted]");
    expect((out.nested as Record<string, unknown>).ok).toBe("fine");
    expect((out.list as Record<string, unknown>[])[0]!.secret).toBe("[redacted]");
  });
  it("skips recording audit events when actor role is owner", async () => {
    await expect(audit({ id: "00000000-0000-0000-0000-000000000001", email: "owner@example.com", role: "owner" }, { action: "project.update", summary: "secret" })).resolves.toBeUndefined();
  });
});

describe("email", () => {
  it("never throws when the provider fails or hangs", async () => {
    const throwing: EmailProvider = { name: "t", send: vi.fn().mockRejectedValue(new Error("boom")) };
    expect(await sendEmailSafely({ to: ["a@b.c"], subject: "s", text: "t" }, throwing)).toEqual({ status: "failed", error: "boom" });
    const hanging: EmailProvider = { name: "h", send: () => new Promise(() => {}) };
    expect((await sendEmailSafely({ to: ["a@b.c"], subject: "s", text: "t" }, hanging, 50)).status).toBe("failed");
    expect((await sendEmailSafely({ to: [], subject: "s", text: "t" }, throwing)).status).toBe("skipped");
  });
  it("notification subject cannot inject headers", () => {
    const m = inquiryNotification("contact", { Name: "Eve\r\nBcc: x@y.z" }, "/admin");
    expect(m.subject).not.toMatch(/[\r\n]/);
  });
  it("builds invite and password setup emails with direct links", () => {
    const inv = inviteEmail({ name: "Hammad", roleLabel: "admin", link: "https://aiwithhammad.com/auth/confirm?token_hash=abc&type=invite&next=/auth/set-password", kind: "staff" });
    expect(inv.subject).toContain("invited");
    expect(inv.text).toContain("https://aiwithhammad.com/auth/confirm?token_hash=abc");
    expect(inv.text).toContain("/kasayhobro");
    const setup = passwordSetupEmail({ name: "Hammad", link: "https://aiwithhammad.com/auth/confirm?token_hash=xyz&type=recovery&next=/auth/set-password", kind: "staff" });
    expect(setup.text).toContain("https://aiwithhammad.com/auth/confirm?token_hash=xyz");
  });
});
