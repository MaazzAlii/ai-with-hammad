import "server-only";

import { publicEnv, serverEnv } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

import { sendEmailSafely } from "../email";
import { inviteEmail, passwordSetupEmail } from "../email/templates";

export function hasResendConfigured(): boolean {
  const env = serverEnv();
  return Boolean(env.resendApiKey && env.emailFrom);
}

function confirmRedirectUrl(): string {
  return `${publicEnv.siteUrl}/auth/confirm?next=/auth/set-password`;
}

function buildDirectAuthLink(hashedToken: string | undefined, actionLink: string | undefined, type: "invite" | "recovery"): string | undefined {
  if (hashedToken) {
    return `${publicEnv.siteUrl}/auth/confirm?token_hash=${encodeURIComponent(hashedToken)}&type=${type}&next=/auth/set-password`;
  }
  return actionLink;
}

export type OnboardingLinkResult =
  | { ok: true; userId: string; delivered: boolean; deliveryError?: string; setupLink?: string }
  | { ok: false; error: string };

/**
 * Create an invited Supabase Auth user and send their password-setup email.
 * Uses Resend when configured (avoiding Supabase's 2/hr built-in SMTP limit),
 * falling back to Supabase Auth's built-in emailer, and finally returning a
 * copyable one-time setup link if email delivery fails.
 */
export async function createInvitedAuthUser(opts: {
  email: string;
  fullName: string;
  roleLabel: string;
  kind: "staff" | "client";
}): Promise<OnboardingLinkResult> {
  const admin = createSupabaseAdminClient();
  const redirectTo = confirmRedirectUrl();

  if (hasResendConfigured()) {
    const { data, error } = await admin.auth.admin.generateLink({
      type: "invite",
      email: opts.email,
      options: { data: { full_name: opts.fullName }, redirectTo },
    });
    if (error || !data.user) return { ok: false, error: error?.message ?? "unknown error" };
    const setupLink = buildDirectAuthLink(data.properties?.hashed_token, data.properties?.action_link, "invite");
    if (!setupLink) return { ok: true, userId: data.user.id, delivered: false, deliveryError: "Could not build setup link" };
    const emailRes = await sendEmailSafely({
      to: [opts.email],
      ...inviteEmail({ name: opts.fullName, roleLabel: opts.roleLabel, link: setupLink, kind: opts.kind }),
    });
    return {
      ok: true,
      userId: data.user.id,
      delivered: emailRes.status === "sent",
      deliveryError: emailRes.status === "failed" ? emailRes.error : undefined,
      setupLink: emailRes.status === "sent" ? undefined : setupLink,
    };
  }

  const { data, error } = await admin.auth.admin.inviteUserByEmail(opts.email, {
    data: { full_name: opts.fullName },
    redirectTo,
  });
  if (!error && data.user) return { ok: true, userId: data.user.id, delivered: true };

  // If Supabase's built-in SMTP failed (e.g. rate limit), create via generateLink so the admin gets a manual link.
  if (error && !/already registered|already exists/i.test(error.message)) {
    const gen = await admin.auth.admin.generateLink({
      type: "invite",
      email: opts.email,
      options: { data: { full_name: opts.fullName }, redirectTo },
    });
    if (!gen.error && gen.data.user) {
      const setupLink = buildDirectAuthLink(gen.data.properties?.hashed_token, gen.data.properties?.action_link, "invite");
      return { ok: true, userId: gen.data.user.id, delivered: false, deliveryError: error.message, setupLink };
    }
  }
  return { ok: false, error: error?.message ?? "unknown error" };
}

/**
 * Send a password-setup / recovery email to an existing user (e.g. resend invite or password reset).
 * Confirms email on the auth record first if the initial invite link was never opened,
 * so GoTrue always allows generating a recovery link.
 */
export async function sendUserSetupEmail(opts: {
  userId: string;
  email: string;
  fullName?: string;
  kind: "staff" | "client";
}): Promise<OnboardingLinkResult> {
  const admin = createSupabaseAdminClient();
  const { data: authData, error: fetchError } = await admin.auth.admin.getUserById(opts.userId);
  if (fetchError || !authData.user) {
    return { ok: false, error: fetchError?.message ?? "Auth account not found for this user." };
  }
  if (!authData.user.email_confirmed_at) {
    const { error: confirmErr } = await admin.auth.admin.updateUserById(opts.userId, { email_confirm: true });
    if (confirmErr) return { ok: false, error: confirmErr.message };
  }

  const redirectTo = confirmRedirectUrl();
  if (hasResendConfigured()) {
    const { data, error } = await admin.auth.admin.generateLink({
      type: "recovery",
      email: opts.email,
      options: { redirectTo },
    });
    if (error || !data.user) return { ok: false, error: error?.message ?? "Could not generate setup link." };
    const setupLink = buildDirectAuthLink(data.properties?.hashed_token, data.properties?.action_link, "recovery");
    if (!setupLink) return { ok: false, error: "Could not build setup link." };
    const emailRes = await sendEmailSafely({
      to: [opts.email],
      ...passwordSetupEmail({ name: opts.fullName, link: setupLink, kind: opts.kind }),
    });
    return {
      ok: true,
      userId: opts.userId,
      delivered: emailRes.status === "sent",
      deliveryError: emailRes.status === "failed" ? emailRes.error : undefined,
      setupLink: emailRes.status === "sent" ? undefined : setupLink,
    };
  }

  const { error: resetError } = await admin.auth.resetPasswordForEmail(opts.email, { redirectTo });
  if (!resetError) return { ok: true, userId: opts.userId, delivered: true };

  // Fallback: generate a one-time setup link if Supabase's built-in emailer rate-limited or failed.
  const gen = await admin.auth.admin.generateLink({
    type: "recovery",
    email: opts.email,
    options: { redirectTo },
  });
  if (!gen.error && gen.data.user) {
    const setupLink = buildDirectAuthLink(gen.data.properties?.hashed_token, gen.data.properties?.action_link, "recovery");
    return { ok: true, userId: opts.userId, delivered: false, deliveryError: resetError.message, setupLink };
  }
  return { ok: false, error: resetError.message };
}
