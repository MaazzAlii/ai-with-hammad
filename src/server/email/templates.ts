import { absoluteUrl } from "@/lib/seo";

/** Plain-text notification (no HTML → no injection surface in mail clients). */
export function inquiryNotification(kind: "contact" | "sponsorship", fields: Record<string, string>, adminPath: string) {
  const lines = Object.entries(fields)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}: ${v.replace(/\r?\n/g, "\n  ")}`);
  return {
    subject: `New ${kind} inquiry from ${fields.Name ?? "website"}`.replace(/[\r\n]+/g, " ").slice(0, 150),
    text: `${lines.join("\n")}\n\nOpen in admin: ${absoluteUrl(adminPath)}\n`,
  };
}

export function inviteEmail(opts: { name?: string; roleLabel: string; link: string; kind: "staff" | "client" }) {
  const greeting = opts.name?.trim() ? `Hi ${opts.name.trim()},` : "Hi,";
  const signInUrl = absoluteUrl(opts.kind === "client" ? "/portal/login" : "/kasayhobro");
  return {
    subject: opts.kind === "client" ? "Your AI With Hamad client portal invite" : "You're invited to AI With Hamad Admin",
    text: [
      greeting,
      "",
      opts.kind === "client"
        ? "You have been invited to the AI With Hamad client portal."
        : `You have been invited to the AI With Hamad CMS as ${opts.roleLabel}.`,
      "",
      "Click the link below to set your password and activate your account:",
      opts.link,
      "",
      `After setting your password, you can sign in anytime at: ${signInUrl}`,
    ].join("\n"),
  };
}

export function passwordSetupEmail(opts: { name?: string; link: string; kind: "staff" | "client" }) {
  const greeting = opts.name?.trim() ? `Hi ${opts.name.trim()},` : "Hi,";
  const signInUrl = absoluteUrl(opts.kind === "client" ? "/portal/login" : "/kasayhobro");
  return {
    subject: "Set or reset your AI With Hamad password",
    text: [
      greeting,
      "",
      "Use the link below to set or reset your password:",
      opts.link,
      "",
      `Once saved, you can sign in at: ${signInUrl}`,
    ].join("\n"),
  };
}
