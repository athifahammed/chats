import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function getKey(newName: string, oldName: string) {
  const modern = Deno.env.get(newName);
  const legacy = Deno.env.get(oldName);
  if (modern) return JSON.parse(modern).default;
  return legacy;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405, headers: cors });

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const anon = getKey("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY");
    const service = getKey("SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anon || !service) throw new Error("Missing Supabase environment configuration");

    const auth = req.headers.get("Authorization") || "";
    const userClient = createClient(url, anon, {
      global: { headers: { Authorization: auth } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error } = await userClient.auth.getUser();
    if (error || !user) return Response.json({ error: "Unauthorized" }, { status: 401, headers: cors });

    const payload = await req.json();
    const event = String(payload.event || "");
    if (!["login", "emergency"].includes(event)) return Response.json({ error: "Unsupported event" }, { status: 400, headers: cors });

    const to = Deno.env.get("ALERT_EMAIL") || "athifahammed2008@gmail.com";
    const from = Deno.env.get("MAIL_FROM");
    const key = Deno.env.get("RESEND_API_KEY");
    if (!from || !key) return Response.json({ ok: false, email_configured: false, message: "MAIL_FROM or RESEND_API_KEY is missing" }, { status: 202, headers: cors });

    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: profile } = await admin.from("profiles").select("display_name").eq("id", user.id).maybeSingle();
    const label = profile?.display_name || user.email || "Private account";
    const when = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
    const rawAppUrl = String(payload.app_url || "");
    let appUrl = "";
    try {
      const parsed = new URL(rawAppUrl);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") appUrl = parsed.href;
    } catch { /* Do not put an invalid URL into an email. */ }

    const subject = event === "login" ? "CHATS — New login detected" : "CHATS — Emergency alert";
    const details = event === "login"
      ? `A successful login was detected.\nAccount: ${label}\nTime: ${when}\nBrowser/device: ${String(payload.user_agent || "Not available").slice(0, 350)}`
      : `A user triggered the CHATS emergency alert.\nAccount: ${label}\nTime: ${when}\nPlease open CHATS to review the alert.`;
    const text = `${details}${appUrl ? `\n\nOpen CHATS: ${appUrl}` : ""}`;
    const html = `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#202124"><h2>${event === "login" ? "CHATS — New login detected" : "CHATS — Emergency alert"}</h2><p>${event === "login" ? "A successful login was detected." : "A user triggered the CHATS emergency alert."}</p><p><b>Account:</b> ${escapeHtml(String(label))}<br><b>Time:</b> ${escapeHtml(when)}</p>${appUrl ? `<p><a href="${escapeHtml(appUrl)}" style="display:inline-block;padding:12px 18px;background:#0095f6;color:#fff;text-decoration:none;border-radius:8px;font-weight:bold">Open CHATS</a></p>` : ""}</div>`;

    const sent = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject, text, html }),
    });
    const result = await sent.json();
    if (!sent.ok) {
      console.error("Resend delivery failed:", result);
      return Response.json({ ok: false, provider: result }, { status: 502, headers: cors });
    }
    return Response.json({ ok: true, id: result.id, to }, { headers: cors });
  } catch (error) {
    console.error("CHATS notification function error:", error);
    return Response.json({ error: "Notification function failed" }, { status: 500, headers: cors });
  }
});

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}
