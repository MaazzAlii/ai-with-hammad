"use server";

import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { getDb } from "@/db";
import { profiles } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { formDataToObject } from "@/lib/form-data";
import { canManageRole } from "@/lib/permissions";
import { createSupabaseAdminClient, isSupabaseAdminConfigured } from "@/lib/supabase/admin";
import { inviteUserSchema, userUpdateSchema } from "@/lib/validation/admin";

import { audit } from "../audit";
import { createInvitedAuthUser, sendUserSetupEmail } from "../auth/onboarding";
import { authorize } from "../auth/session";
import { runAction } from "../run-action";

type Result = ActionResult<{ id?: string; setupLink?: string; redirectTo?: string }>;

/** Invite-only onboarding: creates the auth user and sends the password-setup email. */
export async function inviteUser(_prev: unknown, fd: FormData): Promise<Result> {
  return runAction(async () => {
    const staff = await authorize("users.manage");
    const input = inviteUserSchema.parse(formDataToObject(fd));
    if (!canManageRole(staff.role, "viewer", input.role)) return fail("You cannot grant that role.");
    if (!isSupabaseAdminConfigured()) return fail("Inviting users requires SUPABASE_SECRET_KEY on the server.");
    const db = getDb();
    const [existing] = await db.select({ id: profiles.id }).from(profiles).where(eq(profiles.email, input.email));
    if (existing) return fail("A user with this email already exists.");

    const invited = await createInvitedAuthUser({
      email: input.email,
      fullName: input.fullName,
      roleLabel: input.role,
      kind: "staff",
    });
    if (!invited.ok) return fail(`Invite failed: ${invited.error}`);

    // The auth trigger created an inactive viewer profile; apply the chosen role.
    await db.update(profiles).set({ role: input.role, isActive: true, fullName: input.fullName }).where(eq(profiles.id, invited.userId));
    await audit(staff, { action: "user.invite", entityType: "user", entityId: invited.userId, summary: `Invited ${input.email} as ${input.role}` });
    if (!invited.delivered && invited.setupLink) {
      return ok(
        { id: invited.userId, setupLink: invited.setupLink },
        `User created, but email delivery failed (${invited.deliveryError ?? "SMTP unavailable"}). Share the one-time setup link below.`,
      );
    }
    return ok({ id: invited.userId }, `Invitation sent to ${input.email}`);
  });
}

export async function updateUser(id: string, _prev: unknown, fd: FormData): Promise<Result> {
  return runAction(async () => {
    z.uuid().parse(id);
    const staff = await authorize("users.manage");
    const input = userUpdateSchema.parse(formDataToObject(fd));
    const db = getDb();
    const [target] = await db.select().from(profiles).where(eq(profiles.id, id));
    if (!target || target.kind !== "staff") return fail("User not found.");
    if (target.id === staff.id) return fail("You cannot edit your own account here.");
    if (target.role === "owner" || !canManageRole(staff.role, target.role, input.role)) {
      return fail("You do not have permission to modify this user.");
    }
    try {
      await db.update(profiles).set(input).where(eq(profiles.id, id));
    } catch (e) {
      if (e instanceof Error && /last active owner/.test(`${e.message} ${(e as { cause?: Error }).cause?.message ?? ""}`)) return fail("The last active owner cannot be demoted or deactivated.");
      throw e;
    }
    if (input.role !== target.role) await audit(staff, { action: "user.role_change", entityType: "user", entityId: id, summary: `${target.email}: ${target.role} → ${input.role}` });
    if (input.isActive !== target.isActive) await audit(staff, { action: input.isActive ? "user.activate" : "user.deactivate", entityType: "user", entityId: id, summary: `${input.isActive ? "Activated" : "Deactivated"} ${target.email}` });
    if (!input.isActive && isSupabaseAdminConfigured()) {
      // Revoke sessions so a deactivated user is signed out everywhere.
      await createSupabaseAdminClient().auth.admin.signOut(id).catch(() => undefined);
    }
    return ok({ id }, "User updated");
  });
}

/** Resend password-setup / recovery email to an existing staff user. */
export async function resendUserInvite(id: string): Promise<Result> {
  return runAction(async () => {
    z.uuid().parse(id);
    const staff = await authorize("users.manage");
    if (!isSupabaseAdminConfigured()) return fail("Sending setup emails requires SUPABASE_SECRET_KEY on the server.");
    const [target] = await getDb().select().from(profiles).where(eq(profiles.id, id));
    if (!target || target.kind !== "staff") return fail("User not found.");
    if (target.role === "owner" || !canManageRole(staff.role, target.role, target.role)) {
      return fail("You do not have permission to manage this user.");
    }
    if (!target.isActive) return fail("Activate this user first before sending a setup link.");

    const sent = await sendUserSetupEmail({
      userId: target.id,
      email: target.email,
      fullName: target.fullName,
      kind: "staff",
    });
    if (!sent.ok) return fail(`Could not send setup email: ${sent.error}`);
    await audit(staff, { action: "user.resend_invite", entityType: "user", entityId: id, summary: `Sent setup link to ${target.email}` });
    if (!sent.delivered && sent.setupLink) {
      return ok(
        { id, setupLink: sent.setupLink },
        `Email delivery failed (${sent.deliveryError ?? "SMTP unavailable"}). Share the one-time setup link below.`,
      );
    }
    return ok({ id }, `Password setup email sent to ${target.email}`);
  });
}

/** Permanently delete a non-owner staff user from Auth and profiles. */
export async function deleteUser(id: string): Promise<ActionResult> {
  return runAction(async () => {
    z.uuid().parse(id);
    const staff = await authorize("users.manage");
    if (id === staff.id) return fail("You cannot delete your own account.");
    const db = getDb();
    const [target] = await db.select().from(profiles).where(eq(profiles.id, id));
    if (!target || target.kind !== "staff") return fail("User not found.");
    if (target.role === "owner" || !canManageRole(staff.role, target.role, target.role)) {
      return fail("You do not have permission to delete this user.");
    }
    if (!isSupabaseAdminConfigured()) return fail("Deleting users requires SUPABASE_SECRET_KEY on the server.");

    const { error } = await createSupabaseAdminClient().auth.admin.deleteUser(id);
    if (error && !/not found/i.test(error.message)) {
      return fail(`Delete failed: ${error.message}`);
    }
    await db.delete(profiles).where(and(eq(profiles.id, id), eq(profiles.kind, "staff")));
    await audit(staff, { action: "user.delete", entityType: "user", entityId: id, summary: `Deleted ${target.email} (${target.role})` });
    return ok(undefined, `Deleted ${target.email}`);
  });
}
