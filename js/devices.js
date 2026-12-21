/* CHATS — device registry, heartbeat and server-side session revocation. */
import { db, state, h, icon, emit, clientId, deviceInfo, fmtAgo, friendlyError } from "./core.js?v=20261221b";
import { modal, confirmDialog, toast, busy } from "./ui.js?v=20261221b";

let heartbeatTimer = null;
let accountChannel = null;
let onRevoked = null;

export function initDevices({ revoked }) {
  onRevoked = revoked;
}

/** Register (or refresh) this browser as a device of the signed-in account. */
export async function registerDevice(isLogin) {
  const info = deviceInfo();
  const { data, error } = await db.rpc("register_device", {
    p_client_id: clientId, p_device: info.label, p_browser: info.browser, p_os: info.os, p_is_login: !!isLogin,
  });
  if (error) throw error;
  if (data?.status === "revoked") {
    onRevoked?.("This device was signed out from another device.");
    return false;
  }
  if (data?.new_login) broadcast("device-login", { client_id: clientId, label: info.label });
  return true;
}

export async function checkSession() {
  if (!state.me) return;
  const { data, error } = await db.rpc("device_heartbeat", { p_client_id: clientId });
  if (error) {
    // A deleted session makes every request fail with an auth error.
    if (/jwt|session|not_authorised|401/i.test(`${error.message} ${error.code}`)) {
      const { data: s } = await db.auth.getSession();
      if (!s.session) onRevoked?.("Your session has ended. Please sign in again.");
    }
    return;
  }
  if (data === "revoked") onRevoked?.("This device was signed out from another device.");
  if (data === "unknown") await registerDevice(false).catch(() => {});
}

export function startDeviceWatch() {
  stopDeviceWatch();
  heartbeatTimer = setInterval(checkSession, 20000);
  accountChannel = db.channel(`account:${state.me.id}`, { config: { broadcast: { self: false } } })
    .on("broadcast", { event: "device-revoked" }, ({ payload }) => {
      // Never trust the broadcast alone: confirm with the server.
      if (payload?.client_id === clientId || payload?.all_except && payload.all_except !== clientId) checkSession();
      else emit("devices-changed");
    })
    .on("broadcast", { event: "device-login" }, () => emit("devices-changed"))
    .subscribe();
}

export function stopDeviceWatch() {
  clearInterval(heartbeatTimer);
  heartbeatTimer = null;
  if (accountChannel) { db.removeChannel(accountChannel); accountChannel = null; }
}

function broadcast(event, payload) {
  accountChannel?.send({ type: "broadcast", event, payload }).catch(() => {});
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && state.me) checkSession();
});

/* --------------------------------------------------------------- UI */
function deviceIcon(d) {
  return /iPhone|Android phone|Phone/i.test(d.device || "") ? "device" : "laptop";
}

export async function openDevices() {
  const list = h("div.device-list", h("div.skeleton-list", h("div.skel-row"), h("div.skel-row")));
  const err = h("p.form-error", { role: "alert" });
  const othersBtn = h("button.btn.btn-danger-soft.btn-block", { type: "button" }, icon("logout"), "Sign out all other devices");
  const m = modal({
    title: "Your devices",
    subtitle: "Devices currently signed in to your account.",
    className: "devices-modal",
    body: [list, err, othersBtn],
    actions: [{ label: "Done", kind: "primary" }],
  });

  async function load() {
    const { data, error } = await db.rpc("list_devices");
    if (error) { err.textContent = friendlyError(error); list.replaceChildren(); return; }
    const rows = data || [];
    othersBtn.hidden = !rows.some((d) => !d.is_current);
    list.replaceChildren(...rows.map((d) => {
      const active = Date.now() - new Date(d.last_seen).getTime() < 75000;
      const row = h(`div.device-row${d.is_current ? ".current" : ""}`,
        h("span.device-icon", icon(deviceIcon(d))),
        h("div.device-copy",
          h("strong", d.device || "Unknown device"),
          h("small", [d.browser, d.os].filter(Boolean).join(" · ")),
          h("small.device-seen", d.is_current ? "This device" : active ? "Active now" : `Last active ${fmtAgo(d.last_seen)}`)),
        d.is_current ? h("span.pill.pill-accent", "This device") : null);
      if (!d.is_current) {
        const b = h("button.btn.btn-small.btn-ghost-danger", { type: "button" }, "Sign out");
        b.addEventListener("click", async () => {
          busy(b, true);
          const { error } = await db.rpc("revoke_device", { p_client_id: d.client_id });
          if (error) { busy(b, false); err.textContent = friendlyError(error); return; }
          broadcast("device-revoked", { client_id: d.client_id });
          row.classList.add("removing");
          setTimeout(load, 220);
          toast(`${d.device || "Device"} was signed out`, { kind: "success" });
        });
        row.append(b);
      }
      return row;
    }));
    if (!rows.length) list.replaceChildren(h("p.muted", "No active devices."));
  }

  othersBtn.addEventListener("click", async () => {
    m.close("replaced");
    const ok = await confirmDialog({
      title: "Sign out all other devices?",
      message: "Every other phone or browser signed in to your account will be signed out. This device stays signed in.",
      confirmLabel: "Sign out others", danger: true, iconName: "logout",
    });
    if (!ok) return openDevices();
    const { data, error } = await db.rpc("revoke_other_devices");
    if (error) { toast(friendlyError(error), { kind: "error" }); return openDevices(); }
    broadcast("device-revoked", { all_except: clientId });
    toast(data ? `${data} other ${data === 1 ? "device was" : "devices were"} signed out` : "No other devices were signed in", { kind: "success" });
    openDevices();
  });

  load();
}

/** Normal logout of THIS device only. */
export async function endThisDevice() {
  try { await db.rpc("end_device_session", { p_client_id: clientId }); } catch { /* offline: session is still revoked by signOut */ }
}
