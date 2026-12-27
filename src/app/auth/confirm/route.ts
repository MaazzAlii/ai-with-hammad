import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";

import { createSupabaseServerClient } from "@/lib/supabase/server";

const ALLOWED_TYPES: EmailOtpType[] = ["invite", "recovery", "magiclink", "email", "email_change"];
const ALLOWED_NEXT = new Set(["/auth/set-password", "/admin", "/portal"]);

/**
 * Email link handler (invite / password recovery). Supports both:
 * - Token hash flow: {{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=<type>&next=/auth/set-password
 * - PKCE code flow:  {{ .SiteURL }}/auth/confirm?code=<code>&next=/auth/set-password
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const code = searchParams.get("code");
  const nextParam = searchParams.get("next") ?? "/admin";
  const next = ALLOWED_NEXT.has(nextParam) ? nextParam : "/admin";
  const supabase = await createSupabaseServerClient();

  if (tokenHash && type && ALLOWED_TYPES.includes(type)) {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (!error) return NextResponse.redirect(new URL(next, request.url));
  }
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next, request.url));
  }
  return NextResponse.redirect(new URL("/kasayhobro?error=link", request.url));
}
