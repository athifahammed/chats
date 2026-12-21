// CHATS sign-in. Maps a private username to its Supabase Auth account on the
// server, so login e-mails never reach the browser and only the two accounts
// listed in public.app_accounts can sign in. Deploy with --no-verify-jwt
// (the caller is not signed in yet).
import { adminClient, anonClient, cors, emailLayout, json, nowIndia, safeAppUrl, sendMail } from "../_shared/common.ts";

const PRIVATE_DOMAIN = "@your-private-login.local";
const WINDOW_MIN = 15;
const MAX_FAILURES = 8;

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "bad_request", message: "Invalid request." }, 400); }

  const action = String(body.action || "");
  const raw = String(body.username || "").trim().toLowerCase();
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || null;
  if (!raw || raw.length > 120) return json({ error: "username_required", message: "Enter your username." }, 400);

  try {
    const admin = adminClient();

    // Rate limit failed attempts per username.
    const since = new Date(Date.now() - WINDOW_MIN * 60000).toISOString();
    const { count: failures } = await admin.from("auth_login_attempts")
      .select("id", { count: "exact", head: true })
      .eq("username", raw).eq("ok", false).gte("created_at", since);
    if ((failures || 0) >= MAX_FAILURES) {
      return json({ error: "rate_limited", message: "Too many attempts. Try again in 15 minutes." }, 429);
    }

    const account = await resolveAccount(admin, raw);
    if (!account) {
      await admin.from("auth_login_attempts").insert({ username: raw, ip, ok: false });
      return json({ ok: false, error: "not_found", message: "Couldn't find your CHATS account" });
    }

    if (action === "lookup") {
      return json({ ok: true, username: account.username });
    }

    if (action !== "sign_in") return json({ error: "bad_request", message: "Unknown action." }, 400);

    const password = String(body.password || "");
    if (!password) return json({ error: "password_required", message: "Enter a password" }, 400);
    if (password.length > 72) return json({ ok: false, error: "wrong_password", message: "Wrong password. Try again." });

    const { data, error } = await anonClient().auth.signInWithPassword({ email: account.email, password });
    if (error || !data.session) {
      await admin.from("auth_login_attempts").insert({ username: raw, ip, ok: false });
      const msg = (error?.message || "").toLowerCase();
      if (msg.includes("invalid login credentials")) {
        return json({ ok: false, error: "wrong_password", message: "Wrong password. Try again or ask for a reset." });
      }
      console.error("Sign-in failed:", error?.message);
      return json({ error: "auth_failed", message: error?.message || "Sign-in failed." }, 400);
    }
    await admin.from("auth_login_attempts").insert({ username: raw, ip, ok: true });

    // Login e-mail (best effort; never blocks or fails the sign-in).
    const ua = String(body.user_agent || req.headers.get("user-agent") || "").slice(0, 300);
    const device = String(body.device || "").slice(0, 120);
    const mail = (async () => {
      const { data: profile } = await admin.from("profiles").select("display_name").eq("id", account.user_id).maybeSingle();
      const { html, text } = emailLayout("CHATS — new sign-in", [
        ["Account", `${profile?.display_name || account.username} (@${account.username})`],
        ["Time", nowIndia()],
        ["Device", device || "Unknown"],
        ["Browser", ua || "Unknown"],
      ], safeAppUrl(body.app_url), "A successful sign-in to CHATS was detected.");
      const r = await sendMail("CHATS — new sign-in", text, html);
      if (!r.ok) console.warn("Login e-mail not sent:", r.error);
    })().catch((e) => console.error("Login e-mail error:", e));
    if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(mail);

    return json({
      ok: true,
      username: account.username,
      session: {
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
      },
    });
  } catch (e) {
    console.error("chats-auth error:", e);
    return json({ error: "server_error", message: "Sign-in service error. Try again." }, 500);
  }
});

async function resolveAccount(admin: ReturnType<typeof adminClient>, raw: string) {
  let row: { username: string; user_id: string } | null = null;
  if (raw.includes("@")) {
    // Only a real e-mail address of an authorised account; the internal
    // @your-private-login.local aliases are never accepted directly.
    if (raw.endsWith(PRIVATE_DOMAIN)) return null;
    const { data: accounts } = await admin.from("app_accounts").select("username,user_id");
    for (const a of accounts || []) {
      const { data } = await admin.auth.admin.getUserById(a.user_id);
      if (data?.user?.email?.toLowerCase() === raw) { row = a; break; }
    }
  } else {
    if (!/^[a-z0-9._-]{2,40}$/.test(raw)) return null;
    const { data } = await admin.from("app_accounts").select("username,user_id").eq("username", raw).maybeSingle();
    row = data;
  }
  if (!row) return null;
  const { data: u } = await admin.auth.admin.getUserById(row.user_id);
  if (!u?.user?.email) return null;
  return { ...row, email: u.user.email };
}
