// Admin API: email OTP -> short-lived token -> list accounts / rename / change password.
// Secrets: ADMIN_SECRET (long random text), RESEND_API_KEY, MAIL_FROM, optional ADMIN_EMAIL.
// Deploy with JWT verification OFF (the caller is not logged in). The OTP is the protection.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const DOMAIN = "your-private-login.local", env = (k: string) => Deno.env.get(k) || "";
const enc = new TextEncoder(), hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
const sha = async (s: string) => hex(await crypto.subtle.digest("SHA-256", enc.encode(env("ADMIN_SECRET") + s)));
const hmac = async (s: string) => hex(await crypto.subtle.sign("HMAC", await crypto.subtle.importKey("raw", enc.encode(env("ADMIN_SECRET")), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]), enc.encode(s)));
const same = (a: string, b: string) => a.length === b.length && a.split("").reduce((d, c, i) => d | (c.charCodeAt(0) ^ b.charCodeAt(i)), 0) === 0;
const reply = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Use POST for admin actions" }, 405);

  const missing = ["ADMIN_SECRET", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]
    .filter((key) => !env(key));
  if (env("ADMIN_SECRET").length < 24 || missing.length) {
    console.error("chats-admin configuration missing/invalid:", missing.join(", ") || "ADMIN_SECRET must be at least 24 characters");
    return reply({ error: "Server configuration is incomplete. Check chats-admin function logs." }, 500);
  }
  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));
  let body: any; try { body = await req.json(); } catch { return reply({ error: "Request body must be valid JSON" }, 400); }

  if (body.action === "request_otp") {
    const since = (m: number) => new Date(Date.now() - m * 60000).toISOString();
    const recent = await db.from("admin_otps").select("id", { count: "exact", head: true }).gte("created_at", since(1));
    const hour = await db.from("admin_otps").select("id", { count: "exact", head: true }).gte("created_at", since(60));
    if ((recent.count || 0) > 0 || (hour.count || 0) >= 5) return reply({ error: "Please wait before asking for another code" }, 429);
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, "0");
    if (!env("RESEND_API_KEY") || !env("MAIL_FROM")) {
      console.error("chats-admin email configuration missing:", [!env("RESEND_API_KEY") && "RESEND_API_KEY", !env("MAIL_FROM") && "MAIL_FROM"].filter(Boolean).join(", "));
      return reply({ error: "Email service is not configured. Check chats-admin function logs." }, 500);
    }
    const recipient = env("ADMIN_EMAIL") || env("ALERT_EMAIL") || "athifahammed2008@gmail.com";
    const sent = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${env("RESEND_API_KEY")}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: env("MAIL_FROM"), to: recipient, subject: "Your admin code", text: `Your admin code is ${code}. It works for 10 minutes. If this wasn't you, ignore this email.` }) });
    const providerBody = await sent.text();
    if (!sent.ok) {
      // Keep provider diagnostics in server logs; never expose API keys or OTPs to the browser.
      console.error("Resend rejected chats-admin OTP email:", sent.status, providerBody.slice(0, 1500));
      return reply({ error: `Email provider rejected the request (HTTP ${sent.status}). Check chats-admin logs for the exact reason.` }, 502);
    }
    const { error: insertError } = await db.from("admin_otps").insert({ code_hash: await sha(code), expires_at: new Date(Date.now() + 600000).toISOString() });
    if (insertError) {
      console.error("Could not save admin OTP:", insertError.message);
      return reply({ error: "Email was sent, but the one-time code could not be saved. Check the admin_otps table and function logs." }, 500);
    }
    return reply({ ok: true });
  }

  if (body.action === "verify_otp") {
    const { data: row } = await db.from("admin_otps").select("*").eq("used", false).gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (!row || row.attempts >= 5) return reply({ error: "Code expired. Ask for a new one." }, 401);
    if (!same(row.code_hash, await sha(String(body.code || "").trim()))) { await db.from("admin_otps").update({ attempts: row.attempts + 1 }).eq("id", row.id); return reply({ error: "Wrong code" }, 401); }
    await db.from("admin_otps").update({ used: true }).eq("id", row.id);
    const exp = String(Date.now() + 15 * 60000);
    return reply({ token: `${exp}.${await hmac(exp)}` });
  }

  const [exp, sig] = String(body.token || "").split(".");
  if (!exp || Number(exp) < Date.now() || !same(sig || "", await hmac(exp))) return reply({ error: "Session expired. Unlock again." }, 401);

  if (body.action === "list_users") {
    const { data } = await db.auth.admin.listUsers({ perPage: 20 });
    const { data: profiles } = await db.from("profiles").select("id,display_name");
    return reply({ users: (data?.users || []).map(u => ({ id: u.id, email: u.email, name: profiles?.find(p => p.id === u.id)?.display_name || "" })) });
  }

  if (body.action === "update_user") {
    const { data: current } = await db.auth.admin.getUserById(String(body.id));
    if (!current?.user) return reply({ error: "Account not found" }, 404);
    const patch: Record<string, unknown> = {}, raw = String(body.username || "").trim().toLowerCase();
    if (raw) {
      const email = raw.includes("@") ? raw : `${raw}@${DOMAIN}`;
      if (!/^[a-z0-9._+-]{3,40}(@[a-z0-9.-]+\.[a-z]{2,})?$/.test(raw)) return reply({ error: "Username: 3 to 40 letters, numbers, . _ -" }, 400);
      patch.email = email; patch.email_confirm = true;
    }
    if (body.password) {
      const password = String(body.password);
      if (password.length < 6) return reply({ error: "Password needs 6 or more characters" }, 400);
      if (password.length > 72) return reply({ error: "Password must not exceed 72 characters" }, 400);
      patch.password = password;
    }
    if (!Object.keys(patch).length) return reply({ error: "Nothing to change" }, 400);
    const { error } = await db.auth.admin.updateUserById(current.user.id, patch);
    if (error) return reply({ error: error.message }, 400);
    if (patch.password) await db.auth.admin.signOut(current.user.id, "global").catch(() => {});
    if (raw && !raw.includes("@")) {
      // Keep the CHATS login username in step with the renamed account.
      const { error: mapError } = await db.from("app_accounts").update({ username: raw }).eq("user_id", current.user.id);
      if (mapError) console.error("app_accounts username sync failed:", mapError.message);
    }
    if (raw && body.rename_display) await db.from("profiles").update({ display_name: raw.split("@")[0] }).eq("id", current.user.id);
    return reply({ ok: true });
  }
  return reply({ error: "Unknown action" }, 400);
});
