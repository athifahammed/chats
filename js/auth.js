/* CHATS — Google-style one-screen sign-in: username, password, Sign in.
   Uses the existing private Supabase username/password accounts. No OAuth. */
import { db, SUPABASE_URL, SUPABASE_KEY, h, icon, deviceInfo, friendlyError } from "./core.js?v=20261221b";

const els = {};
let onSignedIn = null;

const BLOCKED_ALIASES = new Set(["pathu", "pathuu"]);
const PRIVATE_DOMAIN = "@your-private-login.local";

export function initAuth({ signedIn }) {
  onSignedIn = signedIn;
  ["g-card", "g-notice", "g-form", "g-username", "g-user-field", "g-user-error", "g-password", "g-pass-field", "g-pass-error", "g-submit"]
    .forEach((id) => { els[id] = document.getElementById(id); });
  els["g-form"].addEventListener("submit", (e) => { e.preventDefault(); submit(); });
  els["g-username"].addEventListener("input", () => setError("user", ""));
  els["g-password"].addEventListener("input", () => setError("pass", ""));
}

export function showAuth(notice = "") {
  els["g-password"].value = "";
  setError("user", ""); setError("pass", "");
  setNotice(notice);
  setTimeout(() => (els["g-username"].value ? els["g-password"] : els["g-username"]).focus(), 50);
}

function setNotice(text) {
  els["g-notice"].hidden = !text;
  els["g-notice"].replaceChildren(text ? icon("info") : "", text ? h("span", text) : "");
}

function setLoading(on) {
  els["g-card"].classList.toggle("is-loading", on);
  els["g-submit"].disabled = on;
  els["g-card"].setAttribute("aria-busy", on ? "true" : "false");
}

function setError(which, text) {
  const field = which === "user" ? els["g-user-field"] : els["g-pass-field"];
  const box = which === "user" ? els["g-user-error"] : els["g-pass-error"];
  field.classList.toggle("has-error", !!text);
  box.replaceChildren(...(text ? [icon("error"), h("span", text)] : []));
  const input = which === "user" ? els["g-username"] : els["g-password"];
  input.setAttribute("aria-invalid", text ? "true" : "false");
  if (text) input.focus();
}

const NOT_FOUND = "Couldn't find your CHATS account";
const WRONG_PASSWORD = "Wrong password. Try again.";

async function callAuth(body) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/chats-auth`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` },
    body: JSON.stringify(body),
  });
  authFnReachable = true;
  let data = {};
  try { data = await res.json(); } catch { /* not JSON */ }
  return { status: res.status, data };
}

let authFnReachable = false;
// Our function always answers with an `error` code. Anything else at these
// statuses comes from the gateway: the function isn't deployed or is down.
const functionMissing = (r) => [404, 502, 503, 504].includes(r.status) && !r.data?.error;

function normalise(value) {
  return String(value || "").trim().toLowerCase();
}

async function submit() {
  const username = normalise(els["g-username"].value);
  const password = els["g-password"].value;
  setNotice("");
  setError("user", ""); setError("pass", "");
  if (!username) return setError("user", "Enter your username");
  if (!/^[a-z0-9._@+-]{2,120}$/.test(username)) return setError("user", "Enter a valid username");
  if (BLOCKED_ALIASES.has(username) || username.endsWith(PRIVATE_DOMAIN)) return setError("user", NOT_FOUND);
  if (!password) return setError("pass", "Enter a password");
  setLoading(true);
  const info = deviceInfo();
  try {
    let r;
    try {
      r = await callAuth({ action: "sign_in", username, password, device: info.label, user_agent: navigator.userAgent, app_url: location.origin + location.pathname });
    } catch (netErr) {
      // A function that isn't deployed answers without CORS headers, so the
      // browser reports a network error. If online, use the direct sign-in
      // path, which still only admits the two CHATS accounts.
      if (!navigator.onLine) return setError("pass", "You're offline. Check your connection.");
      return await fallbackSignIn(username, password);
    }
    if (r.status === 200 && r.data?.session) {
      const { error } = await db.auth.setSession(r.data.session);
      if (error) throw error;
      els["g-password"].value = "";
      await onSignedIn({ isLogin: true });
      return;
    }
    if (functionMissing(r)) return await fallbackSignIn(username, password);
    if (r.data?.error === "not_found") return setError("user", NOT_FOUND);
    if (r.data?.error === "wrong_password") return setError("pass", WRONG_PASSWORD);
    if (r.status === 429) return setError("pass", r.data.message || "Too many attempts. Try again later.");
    setError("pass", r.data?.message || "Sign-in failed. Try again.");
  } catch (e) {
    setError("pass", friendlyError(e, "Sign-in failed. Try again."));
  } finally {
    setLoading(false);
  }
}

async function fallbackSignIn(username, password) {
  if (username.includes("@")) return setError("user", "Use your username, not an e-mail address.");
  // paathu's auth e-mail may still be the legacy pathuu@ address.
  const candidates = [`${username}${PRIVATE_DOMAIN}`];
  if (username === "paathu") candidates.push(`pathuu${PRIVATE_DOMAIN}`);
  let wrongPassword = false;
  for (const email of candidates) {
    const { error } = await db.auth.signInWithPassword({ email, password });
    if (error) {
      if (/invalid login credentials/i.test(error.message)) { wrongPassword = true; continue; }
      return setError("pass", friendlyError(error));
    }
    const { data } = await db.rpc("my_account");
    if (data && data.username === username) {
      els["g-password"].value = "";
      await onSignedIn({ isLogin: true });
      return;
    }
    await db.auth.signOut(); // not an authorised account: end that session everywhere
  }
  if (wrongPassword) return setError("pass", WRONG_PASSWORD);
  setError("user", NOT_FOUND);
}
