// CHATS e-mail notifications (emergency alerts). Requires a signed-in caller.
// Secrets: RESEND_API_KEY, MAIL_FROM, ALERT_EMAIL. Optional: APP_URL.
// The function only reports "delivered" when the mail provider confirms it.
import { adminClient, anonClient, cors, DELIVERED, emailLayout, FAILED, json, mailStatus, nowIndia, safeAppUrl, sendMail } from "../_shared/common.ts";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const auth = req.headers.get("Authorization") || "";
    const { data: { user }, error } = await anonClient(auth).auth.getUser(auth.replace(/^Bearer\s+/i, ""));
    if (error || !user) return json({ ok: false, error: "Unauthorized" }, 401);

    const admin = adminClient();
    const { data: member } = await admin.from("app_accounts").select("username").eq("user_id", user.id).maybeSingle();
    if (!member) return json({ ok: false, error: "Not an authorised CHATS account" }, 403);

    const payload = await req.json().catch(() => ({}));
    const event = String(payload.event || "");
    const alertId = Number(payload.alert_id);

    if (event === "emergency") {
      if (!Number.isFinite(alertId)) return json({ ok: false, error: "alert_id is required" }, 400);
      const { data: alert } = await admin.from("user_alerts").select("*").eq("id", alertId).maybeSingle();
      if (!alert || alert.actor_id !== user.id) return json({ ok: false, error: "Alert not found" }, 404);
      if (alert.email_id) return json(await refresh(admin, alert));

      const { data: profile } = await admin.from("profiles").select("display_name").eq("id", user.id).maybeSingle();
      const name = profile?.display_name || member.username;
      const { html, text } = emailLayout("CHATS — emergency alert", [
        ["From", `${name} (@${member.username})`],
        ["Time", nowIndia()],
        ["Message", alert.message || "Emergency alert"],
      ], safeAppUrl(payload.app_url), `${name} pressed the emergency alert button in CHATS. Please check in now.`);

      const sent = await sendMail(`CHATS — emergency alert from ${name}`, text, html);
      if (!sent.ok) {
        await admin.from("user_alerts").update({ email_status: sent.configured ? "failed" : "not_configured", email_error: sent.error, email_to: sent.to || null, email_checked_at: new Date().toISOString() }).eq("id", alertId);
        return json({ ok: false, status: sent.configured ? "failed" : "not_configured", error: sent.error }, 502);
      }
      await admin.from("user_alerts").update({ email_status: "accepted", email_id: sent.id, email_to: sent.to, email_checked_at: new Date().toISOString() }).eq("id", alertId);

      // Wait briefly for the provider to confirm delivery.
      let status: string | null = null;
      for (let i = 0; i < 4; i++) {
        await sleep(1500);
        status = await mailStatus(sent.id);
        if (status && (DELIVERED.has(status) || FAILED.has(status))) break;
      }
      return json(await save(admin, alertId, sent.to, status || "accepted"));
    }

    if (event === "email_status") {
      if (!Number.isFinite(alertId)) return json({ ok: false, error: "alert_id is required" }, 400);
      const { data: alert } = await admin.from("user_alerts").select("*").eq("id", alertId).maybeSingle();
      if (!alert) return json({ ok: false, error: "Alert not found" }, 404);
      return json(await refresh(admin, alert));
    }

    return json({ ok: false, error: "Unsupported event" }, 400);
  } catch (error) {
    console.error("chats-notify error:", error);
    return json({ ok: false, error: "Notification function failed" }, 500);
  }
});

async function refresh(admin: ReturnType<typeof adminClient>, alert: Record<string, any>) {
  if (!alert.email_id) {
    return { ok: false, status: alert.email_status || "pending", to: alert.email_to, error: alert.email_error };
  }
  const status = (await mailStatus(alert.email_id)) || alert.email_status || "accepted";
  return save(admin, alert.id, alert.email_to, status);
}

async function save(admin: ReturnType<typeof adminClient>, id: number, to: string, status: string) {
  await admin.from("user_alerts").update({ email_status: status, email_checked_at: new Date().toISOString(),
    email_error: FAILED.has(status) ? `Mail provider reported: ${status}` : null }).eq("id", id);
  return { ok: !FAILED.has(status), delivered: DELIVERED.has(status), status, to };
}
