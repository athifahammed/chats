/* CHATS — activity feed, in-app notifications, emergency alerts (e-mail via Edge Function). */
import { db, state, $, h, icon, on, emit, fmtAgo, fmtDay, fmtTime, displayName, friendlyError } from "./core.js?v=20261221b";
import { modal, banner, toast, busy } from "./ui.js?v=20261221b";
import { avatarNode } from "./media.js?v=20261221b";

const A = { items: [], alerts: [], loaded: false, alertBanner: null };
const els = {};

const KIND = {
  message: ["chat", "accent"], nickname: ["tag", "violet"], login: ["laptop", "blue"], device: ["device", "blue"],
  emergency: ["shield", "danger"], security: ["lock", "blue"], system: ["info", "muted"],
};

export function initActivity() {
  ["activity-list", "alert-history", "btn-mark-read", "btn-emergency-big", "open-alert-banner"].forEach((id) => { els[id] = document.getElementById(id); });
  els["btn-mark-read"].addEventListener("click", markAllRead);
  els["btn-emergency-big"].addEventListener("click", sendEmergency);
  on("emergency", sendEmergency);
  on("notification", onNotification);
  on("alert-change", () => loadAlerts());
  on("incoming-message", onIncomingMessage);
  on("page", (p) => { if (p === "activity") { render(); setTimeout(markAllRead, 1200); } });
}

export async function startActivity() {
  await Promise.all([loadNotifications(), loadAlerts()]);
}
export function stopActivity() {
  A.items = []; A.alerts = []; A.loaded = false;
  A.alertBanner?.remove(); A.alertBanner = null;
}

async function loadNotifications() {
  const { data, error } = await db.from("app_notifications").select("*").eq("user_id", state.me.id)
    .order("created_at", { ascending: false }).limit(80);
  if (error) { els["activity-list"].replaceChildren(h("p.form-error", friendlyError(error))); return; }
  A.items = data || [];
  A.loaded = true;
  updateBadge();
  render();
}

async function loadAlerts() {
  const { data } = await db.from("user_alerts").select("*").order("created_at", { ascending: false }).limit(20);
  A.alerts = data || [];
  renderAlerts();
  renderOpenAlert();
}

function updateBadge() {
  state.unreadActivity = A.items.filter((n) => !n.read_at).length;
  emit("badges");
}

async function markAllRead() {
  if (!A.items.some((n) => !n.read_at)) return;
  const { error } = await db.rpc("mark_notifications_read");
  if (error) return;
  const now = new Date().toISOString();
  A.items.forEach((n) => { n.read_at ||= now; });
  updateBadge();
  setTimeout(render, 600);
}

function render() {
  const list = els["activity-list"];
  if (!A.loaded) return;
  if (!A.items.length) {
    list.replaceChildren(h("div.empty-state", h("div", { html: bellArt }), h("h3", "You're all caught up"), h("p", "Sign-ins, nickname changes, device activity and alerts appear here.")));
    return;
  }
  const unread = A.items.filter((n) => !n.read_at), earlier = A.items.filter((n) => n.read_at);
  const group = (title, items) => items.length ? [h("h3.list-title", title), h("div.card-list", ...items.map(row))] : [];
  list.replaceChildren(...group("New", unread), ...group("Earlier", earlier));
}

function row(n) {
  const [ic, tone] = KIND[n.kind] || KIND.system;
  return h(`article.activity-row${n.read_at ? "" : ".unread"}`,
    h(`span.activity-icon.tone-${tone}`, icon(ic)),
    h("div.activity-copy", h("strong", n.title), n.body ? h("p", n.body) : null, h("time", { datetime: n.created_at, title: new Date(n.created_at).toLocaleString() }, fmtAgo(n.created_at))),
    n.read_at ? null : h("span.unread-dot", { "aria-label": "Unread" }));
}

const bellArt = `<svg viewBox="0 0 160 120" class="empty-art" aria-hidden="true"><circle cx="80" cy="60" r="52" fill="var(--accent-soft)"/>
<path d="M56 76V58a24 24 0 0 1 48 0v18l6 7H50l6-7Z" fill="var(--surface)" stroke="var(--accent)" stroke-width="3" stroke-linejoin="round"/>
<path d="M72 88a8 8 0 0 0 16 0" fill="none" stroke="var(--accent)" stroke-width="3" stroke-linecap="round"/>
<circle cx="104" cy="40" r="9" fill="var(--accent-2)"/><path d="M100.5 40l2.5 2.5 4.5-5" stroke="#fff" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

function onNotification(n) {
  if (!n || A.items.some((x) => x.id === n.id)) return;
  A.items.unshift(n);
  updateBadge();
  render();
  if (state.page === "activity" && document.visibilityState === "visible") setTimeout(markAllRead, 1500);
  const [ic, tone] = KIND[n.kind] || KIND.system;
  if (n.kind === "emergency") loadAlerts();
  banner({ title: n.title, body: n.body, iconName: ic, tone: tone === "danger" ? "danger" : "", onClick: () => emit("navigate", "activity"), timeout: n.kind === "emergency" ? 9000 : 5000 });
  if (n.kind === "emergency") playChime(true);
  if (n.kind === "nickname") emit("nickname-received");
  if (document.visibilityState !== "visible") systemNotify(n.title, n.body, `chats-${n.kind}`);
}

function onIncomingMessage(m) {
  const prefs = state.profile?.notify_prefs || {};
  if (prefs.messages === false) return;
  const o = state.other;
  const body = m.message_type === "image" ? "📷 Photo" : m.message_type === "video" ? "🎥 Video" : m.message_type === "audio" ? "🎤 Voice message" : m.content;
  if (document.visibilityState === "visible") {
    banner({ title: displayName(o), body, avatar: avatarNode(o, "sm"), onClick: () => emit("open-conversation") });
  } else systemNotify(displayName(o), body, "chats-message");
  if (prefs.sound !== false) playChime(false);
}

function systemNotify(title, body, tag) {
  const prefs = state.profile?.notify_prefs || {};
  if (!prefs.browser || !("Notification" in window) || Notification.permission !== "granted") return;
  try {
    const n = new Notification(title, { body, tag, icon: "assets/icon-192.png", badge: "assets/icon-192.png" });
    n.onclick = () => { window.focus(); emit("open-conversation"); n.close(); };
  } catch { /* some mobile browsers only allow service-worker notifications */ }
}

let audioCtx = null;
function playChime(urgent) {
  const prefs = state.profile?.notify_prefs || {};
  if (prefs.sound === false && !urgent) return;
  try {
    audioCtx ||= new (window.AudioContext || window.webkitAudioContext)();
    const t = audioCtx.currentTime;
    const notes = urgent ? [880, 660, 880, 660] : [740, 990];
    notes.forEach((f, i) => {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = "sine"; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t + i * 0.12);
      g.gain.exponentialRampToValueAtTime(urgent ? 0.25 : 0.12, t + i * 0.12 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.12 + 0.18);
      o.connect(g).connect(audioCtx.destination);
      o.start(t + i * 0.12); o.stop(t + i * 0.12 + 0.2);
    });
  } catch { /* audio unavailable */ }
}

/* ------------------------------------------------------------- alerts */
function renderOpenAlert() {
  const open = A.alerts.find((a) => a.status === "open" && a.actor_id !== state.me.id);
  const host = els["open-alert-banner"];
  if (!open) { host.hidden = true; host.replaceChildren(); document.body.classList.remove("has-open-alert"); return; }
  const who = state.other && open.actor_id === state.other.id ? displayName(state.other) : "Your partner";
  const ack = h("button.btn.btn-small.btn-light", { type: "button" }, "I'm checking in");
  ack.addEventListener("click", async () => {
    busy(ack, true);
    const { error } = await db.rpc("acknowledge_alert", { p_id: open.id });
    busy(ack, false);
    if (error) return toast(friendlyError(error), { kind: "error" });
    toast(`${who} will see that you acknowledged the alert.`, { kind: "success" });
    loadAlerts();
  });
  host.replaceChildren(h("span.alert-pulse", icon("shield")),
    h("div.alert-copy", h("strong", `${who} sent an emergency alert`), h("small", `${fmtAgo(open.created_at)} · please check in`)), ack);
  host.hidden = false;
  document.body.classList.add("has-open-alert");
}

function emailLine(a) {
  if (a.actor_id !== state.me.id) return null;
  const s = a.email_status;
  if (["delivered", "opened", "clicked"].includes(s)) return h("small.ok", icon("check"), `E-mail delivered to ${a.email_to}`);
  if (["accepted", "sent", "queued", "delivery_delayed", "scheduled"].includes(s)) {
    const b = h("button.link-btn", { type: "button" }, "Check again");
    b.addEventListener("click", async () => { busy(b, true); await checkEmail(a.id); busy(b, false); });
    return h("small.warn", icon("clock"), `E-mail sent to ${a.email_to}; delivery not confirmed yet. `, b);
  }
  if (s === "not_configured") return h("small.bad", icon("info"), "E-mail isn't set up (Edge Function secrets missing).");
  if (["failed", "bounced", "canceled", "complained"].includes(s)) return h("small.bad", icon("info"), `E-mail failed: ${a.email_error || s}`);
  return h("small.muted", "E-mail pending");
}

function renderAlerts() {
  const box = els["alert-history"];
  if (!A.alerts.length) { box.replaceChildren(h("p.muted.small-pad", "No alerts yet.")); return; }
  box.replaceChildren(...A.alerts.slice(0, 8).map((a) => {
    const mine = a.actor_id === state.me.id;
    return h("div.alert-row",
      h(`span.activity-icon.tone-${a.status === "open" ? "danger" : "muted"}`, icon("shield")),
      h("div.activity-copy",
        h("strong", mine ? "You sent an alert" : `${displayName(state.other)} sent an alert`),
        h("p", a.status === "acknowledged" ? `Acknowledged ${fmtAgo(a.acknowledged_at)}` : "Not acknowledged yet"),
        emailLine(a),
        h("time", { datetime: a.created_at }, `${fmtDay(a.created_at)}, ${fmtTime(a.created_at)}`)));
  }));
}

async function checkEmail(alertId) {
  const { data, error } = await db.functions.invoke("chats-notify", { body: { event: "email_status", alert_id: alertId } });
  if (error) { toast("Couldn't check e-mail status.", { kind: "error" }); return null; }
  await loadAlerts();
  return data;
}

export async function sendEmergency() {
  if (!state.me) return;
  const who = state.other ? displayName(state.other) : "your partner";
  const status = h("div.alert-status");
  const m = modal({
    title: "Send emergency alert?",
    iconName: "shield", tone: "danger", className: "emergency-modal",
    body: [h("p.modal-text", `${who} gets an urgent alert in CHATS right away, and an e-mail is sent to the alert address with a link to open CHATS.`), status],
    actions: [
      { label: "Cancel", kind: "ghost" },
      { label: "Send alert", kind: "danger", onClick: () => { run(); return false; } },
    ],
  });

  async function run() {
    m.dismissible = false;
    m.setBusy(true, "Sending…");
    status.replaceChildren(h("div.alert-step", h("span.spinner"), "Alerting in CHATS…"));
    const { data: alert, error } = await db.from("user_alerts").insert({ actor_id: state.me.id, message: "Emergency alert from CHATS." }).select().single();
    if (error) {
      m.dismissible = true; m.setBusy(false);
      status.replaceChildren(h("p.form-error", friendlyError(error)));
      return;
    }
    status.replaceChildren(
      h("div.alert-step.done", icon("check"), `${who} was alerted in CHATS`),
      h("div.alert-step", h("span.spinner"), "Sending e-mail and waiting for delivery confirmation…"));
    let result = null, fnError = null;
    try {
      const r = await db.functions.invoke("chats-notify", { body: { event: "emergency", alert_id: alert.id, app_url: location.origin + location.pathname } });
      result = r.data;
      if (r.error) {
        fnError = r.error;
        try { result = await r.error.context?.json?.(); } catch { /* not JSON */ }
      }
    } catch (e) { fnError = e; }
    loadAlerts();
    const first = h("div.alert-step.done", icon("check"), `${who} was alerted in CHATS`);
    let second;
    if (result?.delivered) {
      second = h("div.alert-step.done", icon("mail"), h("span", "E-mail delivered to ", h("strong", result.to)));
      m.el.querySelector(".modal-title").textContent = "Alert sent";
    } else if (result?.ok) {
      second = h("div.alert-step.warn", icon("clock"), h("span", "E-mail accepted by the mail service for ", h("strong", result.to), ". Delivery isn't confirmed yet — check Activity for updates."));
      m.el.querySelector(".modal-title").textContent = "Alert sent";
    } else {
      const reason = result?.error || (fnError ? "The notification service couldn't be reached." : "Unknown error");
      second = h("div.alert-step.bad", icon("info"), h("span", "E-mail was not sent: ", reason));
      m.el.querySelector(".modal-title").textContent = "Alert sent in CHATS only";
    }
    status.replaceChildren(first, second);
    m.setBusy(false);
    m.dismissible = true;
    m.setActions([{ label: "Done", kind: "primary" }]);
  }
}
