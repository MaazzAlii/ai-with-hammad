import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { AuthShell } from "@/components/site/auth-shell";
import { NOINDEX } from "@/lib/seo";
import { createSupabaseServerClient } from "@/lib/supabase/server";

import { SetPasswordForm } from "./set-password-form";
import { SetPasswordSessionLoader } from "./set-password-session-loader";

export const metadata: Metadata = { title: "Set password", ...NOINDEX };

export default async function SetPasswordPage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await props.searchParams;
  const code = typeof sp.code === "string" ? sp.code : undefined;
  const tokenHash = typeof sp.token_hash === "string" ? sp.token_hash : undefined;
  const type = typeof sp.type === "string" ? sp.type : undefined;

  if (code) {
    redirect(`/auth/confirm?code=${encodeURIComponent(code)}&next=/auth/set-password`);
  }
  if (tokenHash && type) {
    redirect(`/auth/confirm?token_hash=${encodeURIComponent(tokenHash)}&type=${encodeURIComponent(type)}&next=/auth/set-password`);
  }

  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) {
    return (
      <AuthShell title="Set your password" description="Verifying your invitation or password reset link.">
        <SetPasswordSessionLoader />
      </AuthShell>
    );
  }
  return (
    <AuthShell title="Set your password" description={`Signed in as ${data.user.email}. Choose a password of at least 12 characters.`}>
      <SetPasswordForm />
    </AuthShell>
  );
}
