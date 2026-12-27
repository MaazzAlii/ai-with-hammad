"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { buttonVariants } from "@/components/ui/button";
import { Alert } from "@/components/ui/misc";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

/**
 * Handles implicit-flow invite/recovery links that land on /auth/set-password#access_token=...
 * Server Components cannot read URL fragments, so we establish the Supabase cookie session
 * client-side and refresh the route.
 */
export function SetPasswordSessionLoader() {
  const router = useRouter();
  const [status, setStatus] = useState<"checking" | "invalid">("checking");
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    let cancelled = false;
    async function hydrateSessionFromHash() {
      const hash = window.location.hash.startsWith("#") ? window.location.hash.slice(1) : "";
      const params = new URLSearchParams(hash);
      const accessToken = params.get("access_token");
      const refreshToken = params.get("refresh_token");
      const errDesc = params.get("error_description") ?? params.get("error");

      if (!accessToken || !refreshToken) {
        if (!cancelled) {
          setErrorMessage(errDesc ? errDesc.replace(/\+/g, " ") : "This link is invalid or has expired.");
          setStatus("invalid");
        }
        return;
      }

      try {
        const supabase = createSupabaseBrowserClient();
        const { error } = await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
        if (error) {
          if (!cancelled) {
            setErrorMessage("This link has expired or was already used.");
            setStatus("invalid");
          }
          return;
        }
        router.refresh();
      } catch {
        if (!cancelled) {
          setErrorMessage("Could not verify this link.");
          setStatus("invalid");
        }
      }
    }
    hydrateSessionFromHash();
    return () => {
      cancelled = true;
    };
  }, [router]);

  if (status === "checking") {
    return <p className="text-sm text-muted">Verifying your link…</p>;
  }

  return (
    <div className="space-y-4">
      <Alert tone="danger">{errorMessage}</Alert>
      <Link href="/kasayhobro" className={buttonVariants({ size: "lg", className: "w-full" })}>
        Go to sign in
      </Link>
    </div>
  );
}
