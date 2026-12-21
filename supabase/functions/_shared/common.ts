// Shared helpers for CHATS Edge Functions. Secrets only ever live here (server side).
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const env = (k: string) => Deno.env.get(k) || "";

/** Supports both the new (SUPABASE_*_KEYS JSON) and legacy key variables. */
function key(modernName: string, legacyName: string): string {
  const modern = env(modernName);
  if (modern) {
    try {
      const parsed = JSON.parse(modern);
      if (parsed?.default) return parsed.default;
    } catch { /* fall through */ }
  }
  return env(legacyName);
}

export function supabaseConfig() {
  const url = env("SUPABASE_URL");
  const anon = key("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY");
  const service = key("SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) throw new Error("Missing Supabase environment configuration");
  return { url, anon, service };
}

export function adminClient(): SupabaseClient {
  const { url, service } = supabaseConfig();
  return createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
}

export function anonClient(authHeader?: string): SupabaseClient {
  const { url, anon } = supabaseConfig();
  return createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false },
    ...(authHeader ? { global: { headers: { Authorization: authHeader } } } : {}),
  });
}

export function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export function safeAppUrl(raw: unknown): string {
  try {
    const u = new URL(String(raw || ""));
    if (u.protocol === "https:" || u.protocol === "http:") {
      u.hash = "";
      return u.href;
    }
  } catch { /* ignore */ }
  return env("APP_URL");
}

/* ------------------------------ e-mail ------------------------------ */
const RESEND = () => (env("RESEND_API_URL") || "https://api.resend.com").replace(/\/$/, "");

export function mailConfig() {
  return { key: env("RESEND_API_KEY"), from: env("MAIL_FROM"), to: env("ALERT_EMAIL") };
}

export type MailResult =
  | { ok: true; id: string; to: string }
  | { ok: false; to: string; error: string; configured: boolean };

export async function sendMail(subject: string, text: string, html: string): Promise<MailResult> {
  const { key, from, to } = mailConfig();
  if (!key || !from || !to) {
    const missing = [!key && "RESEND_API_KEY", !from && "MAIL_FROM", !to && "ALERT_EMAIL"].filter(Boolean).join(", ");
    console.error("E-mail not configured. Missing secrets:", missing);
    return { ok: false, to, configured: false, error: `E-mail is not configured (missing ${missing}).` };
  }
  try {
    const res = await fetch(`${RESEND()}/emails`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject, text, html }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body?.id) {
      console.error("Resend rejected e-mail:", res.status, JSON.stringify(body).slice(0, 1000));
      return { ok: false, to, configured: true, error: body?.message || `Mail provider rejected the e-mail (HTTP ${res.status}).` };
    }
    return { ok: true, id: body.id, to };
  } catch (e) {
    console.error("Mail provider unreachable:", e);
    return { ok: false, to, configured: true, error: "Mail provider could not be reached." };
  }
}

/** Resend delivery status: queued | sent | delivered | bounced | failed | ... */
export async function mailStatus(id: string): Promise<string | null> {
  const { key } = mailConfig();
  if (!key || !id) return null;
  try {
    const res = await fetch(`${RESEND()}/emails/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${key}` } });
    if (!res.ok) return null;
    const body = await res.json();
    return typeof body?.last_event === "string" ? body.last_event : null;
  } catch {
    return null;
  }
}

export const DELIVERED = new Set(["delivered", "opened", "clicked"]);
export const FAILED = new Set(["bounced", "failed", "canceled", "complained"]);

export function emailLayout(title: string, lines: [string, string][], appUrl: string, intro: string) {
  const rows = lines.map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#5f6368">${escapeHtml(k)}</td><td style="padding:4px 0;color:#1f1f1f"><b>${escapeHtml(v)}</b></td></tr>`).join("");
  const html = `<div style="font-family:Roboto,Arial,sans-serif;background:#f0f4f9;padding:24px"><div style="max-width:520px;margin:auto;background:#fff;border-radius:20px;padding:28px">
<h2 style="margin:0 0 8px;font-weight:500;color:#1f1f1f">${escapeHtml(title)}</h2><p style="color:#444746;margin:0 0 16px">${escapeHtml(intro)}</p>
<table style="font-size:14px;border-collapse:collapse">${rows}</table>
${appUrl ? `<p style="margin-top:24px"><a href="${escapeHtml(appUrl)}" style="display:inline-block;padding:12px 22px;background:#0b57d0;color:#fff;text-decoration:none;border-radius:100px;font-weight:500">Open CHATS</a></p><p style="font-size:12px;color:#5f6368">${escapeHtml(appUrl)}</p>` : ""}
</div></div>`;
  const text = `${title}\n\n${intro}\n\n${lines.map(([k, v]) => `${k}: ${v}`).join("\n")}${appUrl ? `\n\nOpen CHATS: ${appUrl}` : ""}`;
  return { html, text };
}

export const nowIndia = () => new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
