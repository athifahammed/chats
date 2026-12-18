/* Extra features. Loads after app.js and reuses its db, state and helpers. */
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
const btn = (text, fn, cls = "x-btn") => { const b = el("button", cls, text); b.type = "button"; b.onclick = fn; return b; };
const check = ({ error }) => { if (error) toast(error.message || "Something went wrong"); return !error; };
const deviceName = () => `${/Android|iPhone|iPad|Windows|Mac|Linux/.exec(navigator.userAgent)?.[0] || "Device"}, ${/Edg|Firefox|Chrome|Safari/.exec(navigator.userAgent)?.[0] || "browser"}`;
const clientDeviceId = (() => {
  let id = localStorage.getItem("chats_device_id");
  if (!id) { id = crypto.randomUUID ? crypto.randomUUID() : `d-${Date.now()}-${Math.random().toString(36).slice(2)}`; localStorage.setItem("chats_device_id", id); }
  return id;
})();
let replyTo = null, editing = null, typingChannel, typingTimer, lastTyping = 0, startedFor = null;

/* Reply / edit bar and typing line */
const bar = el("div", "x-bar hidden"), typing = el("div", "x-typing hidden");
messageForm.before(typing, bar);
function setMode(reply, edit) {
  replyTo = reply; editing = edit;
  const m = reply || edit;
  bar.classList.toggle("hidden", !m);
  if (!m) return;
  bar.replaceChildren(el("span", "", `${edit ? "Editing" : "Replying to"}: ${m.content || m.message_type}`), btn("✕", () => { setMode(); messageInput.value = ""; }));
  if (edit) messageInput.value = edit.content;
  messageInput.focus();
}
document.addEventListener("submit", async (e) => {
  if (e.target !== messageForm || (!replyTo && !editing)) return;
  e.preventDefault(); e.stopPropagation();
  const content = messageInput.value.trim();
  if (!content || !state.selectedUser) return;
  const res = editing
    ? await db.rpc("edit_message", { mid: editing.id, body: content })
    : await db.from("messages").insert({ sender_id: state.user.id, receiver_id: state.selectedUser.id, content, message_type: "text", reply_to: replyTo.id });
  if (check(res)) { messageInput.value = ""; setMode(); loadMessages(); }
}, true);

/* Typing indicator */
messageInput.addEventListener("input", () => {
  if (!typingChannel || Date.now() - lastTyping < 1500 || localStorage.getItem("chats-typing") === "off") return;
  lastTyping = Date.now();
  typingChannel.send({ type: "broadcast", event: "typing", payload: { from: state.user.id } });
});

/* Alerts: banner, acknowledge, history, unread badge */
const banner = el("div", "x-banner hidden"), history = el("div"), badge = $("#nav-notifications");
document.body.append(banner);
notificationsList.after(history);
async function refreshAlerts() {
  const { data } = await db.from("user_alerts").select("*").order("created_at", { ascending: false }).limit(30);
  const open = data?.find(a => a.status === "open" && a.actor_id !== state.user.id);
  banner.classList.toggle("hidden", !open);
  if (open) banner.replaceChildren(el("strong", "", "⚠ Emergency alert. Please check in."), btn("Acknowledge", async () => {
    if (check(await db.from("user_alerts").update({ status: "acknowledged", acknowledged_at: new Date().toISOString() }).eq("id", open.id))) refreshAlerts();
  }));
  history.replaceChildren(el("h3", "", "Alert history"), ...(data || []).map(a => el("p", "x-row", `${a.actor_id === state.user.id ? "Sent" : "Received"}, ${new Date(a.created_at).toLocaleString()}: ${a.status}`)));
  const { count } = await db.from("app_notifications").select("id", { count: "exact", head: true }).eq("user_id", state.user.id).is("read_at", null);
  badge.dataset.count = count || "";
}
badge.addEventListener("click", () => { loadActivityNotifications(); refreshAlerts(); setTimeout(refreshAlerts, 1500); });

/* Profile: bio, devices, privacy, security */
const card = el("div", "x-card"), bio = el("textarea"), devices = el("div"), pass = el("input"), typingBox = el("input");
bio.placeholder = "Bio"; bio.maxLength = 150; pass.type = "password"; pass.placeholder = "New password (6+ characters)";
typingBox.type = "checkbox"; typingBox.checked = localStorage.getItem("chats-typing") !== "off";
typingBox.onchange = () => localStorage.setItem("chats-typing", typingBox.checked ? "on" : "off");
const privacy = el("label", "", "Show when I’m typing "); privacy.append(typingBox);
card.append(el("h3", "", "Privacy"), privacy, el("h3", "", "Devices"), devices,
  btn("Log out other devices", async () => {
    if (!state.user) return;
    const confirmed = await ask("Sign out every other device? This device will stay connected.");
    if (!confirmed) return;
    try {
      const { data: next, error: revokeMarkerError } = await db.rpc("revoke_other_devices", { current_client_id: clientDeviceId });
      if (revokeMarkerError) throw revokeMarkerError;
      localStorage.setItem(`chats_logout_token_${state.user.id}`, String(next));
      // Supabase revokes refresh sessions independently of the browser-side
      // generation check. Keep the two outcomes distinct and never overclaim.
      const { error: revokeError } = await db.auth.signOut({ scope: "others" });
      await refreshDeviceList();
      if (revokeError) {
        toast("Other devices were marked for sign-out. Supabase could not confirm refresh-token revocation; open devices will exit on their next security check.");
        console.warn("Supabase other-session revocation was not confirmed:", revokeError.message);
        return;
      }
      toast("Other sessions were revoked. This device stays connected; open devices will sign out on their next security check.");
    } catch (e) {
      toast(`Could not sign out other devices: ${e.message || e}. Check the device migration.`);
    }
  }, "x-primary"));
logoutButton.before(card);


async function refreshDeviceList() {
  if (!state.user) return;
  const { data, error } = await db.from("user_devices").select("*").eq("user_id", state.user.id).order("last_seen", { ascending: false });
  if (error) { devices.replaceChildren(el("p", "x-row", "Device history unavailable. Run device-session-logout-migration.sql in Supabase.")); return; }
  const now = Date.now();
  const rows = (data || []).map(d => {
    const active = !d.signed_out_at && now - new Date(d.last_seen || d.last_login).getTime() < 90000;
    const current = d.client_id === clientDeviceId;
    const label = el("div", "x-device-row"), info = el("div", "x-device-info");
    info.append(el("strong", "", d.device || "Unknown device"),
      el("small", "", current ? "This device" : active ? "Active now" : d.signed_out_at ? `Signed out · ${new Date(d.signed_out_at).toLocaleString()}` : `Last active · ${new Date(d.last_seen || d.last_login).toLocaleString()}`));
    label.append(info, el("span", `x-device-status ${active ? "is-active" : "is-idle"}`, active ? "Active" : "Offline"));
    return label;
  });
  devices.replaceChildren(...(rows.length ? rows : [el("p", "x-row", "No devices recorded yet.")]));
}

async function registerThisDevice() {
  if (!state.user?.id) return;
  const now = new Date().toISOString();
  const { data: profile, error: profileError } = await db.from("profiles").select("logout_token").eq("id", state.user.id).single();
  if (profileError) throw profileError;
  localStorage.setItem(`chats_logout_token_${state.user.id}`, String(profile?.logout_token || 0));
  const { error } = await db.from("user_devices").upsert({
    user_id: state.user.id, client_id: clientDeviceId, device: deviceName(),
    last_login: now, last_seen: now, signed_out_at: null
  }, { onConflict: "user_id,client_id" });
  if (error) throw error;
  await refreshDeviceList();
}

async function startExtras() {
  if (!state.user || !state.profile || startedFor === state.user.id) return;
  const me = startedFor = state.user.id;
  let timer;
  db.channel("x-db")
    .on("postgres_changes", { event: "*", schema: "public", table: "messages" }, () => { clearTimeout(timer); timer = setTimeout(() => state.selectedUser && loadMessages(), 400); })
    .on("postgres_changes", { event: "*", schema: "public", table: "user_alerts" }, refreshAlerts)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "app_notifications", filter: `user_id=eq.${me}` }, ({ new: n }) => {
            loadActivityNotifications().then(refreshAlerts);
    }).subscribe();
  typingChannel = db.channel("x-typing").on("broadcast", { event: "typing" }, ({ payload }) => {
    if (payload.from !== state.selectedUser?.id) return;
    typing.classList.remove("hidden"); clearTimeout(typingTimer); typingTimer = setTimeout(() => typing.classList.add("hidden"), 2500);
  }).subscribe();
    try { await registerThisDevice(); }
    catch (e) { console.warn("Device registry unavailable; run device-session-logout-migration.sql:", e); }
  if (!window.__chatsLogoutWatch) {
    let checkingLogout = false;
    window.__chatsLogoutWatch = setInterval(async () => {
      if (!state.user?.id || checkingLogout) return;
      checkingLogout = true;
      try {
      const key = `chats_logout_token_${state.user.id}`;
      const { data, error } = await db.from("profiles").select("logout_token").eq("id", state.user.id).single();
      if (error || !data) return;
      const serverToken = String(data.logout_token || 0), localToken = localStorage.getItem(key);
      if (localToken !== null && serverToken !== localToken) {
        localStorage.setItem(key, serverToken);
        await db.from("user_devices").update({ signed_out_at: new Date().toISOString() })
          .eq("user_id", state.user.id).eq("client_id", clientDeviceId);
        toast("This device was signed out remotely.");
        await db.auth.signOut({ scope: "local" });
      }
      } catch (e) { console.warn("Remote sign-out check failed:", e); }
      finally { checkingLogout = false; }
    }, 2500);
  }
  if (!window.__chatsDeviceHeartbeat) {
    window.__chatsDeviceHeartbeat = setInterval(async () => {
      if (!state.user?.id) return;
      await db.from("user_devices").update({ last_seen: new Date().toISOString() })
        .eq("user_id", state.user.id).eq("client_id", clientDeviceId).is("signed_out_at", null);
      if (!devices.classList.contains("hidden")) refreshDeviceList();
    }, 30000);
  }
  refreshAlerts();
}
setInterval(startExtras, 1000);

db.auth.onAuthStateChange((event) => {
  if (event === "SIGNED_OUT") {
    startedFor = null;
    clearTimeout(typingTimer);
    typing?.classList.add("hidden");
    setTimeout(() => location.replace(location.pathname), 800);
  }
});
/* Record real password logins only, not page refreshes */
loginForm.addEventListener("submit", () => {
  let tries = 0;
  const wait = setInterval(async () => {
    if (++tries > 20) return clearInterval(wait);
    if (!state.user) return;
    clearInterval(wait);
    try {
      await registerThisDevice();
      await db.rpc("log_login", { device: deviceName() });
    } catch (e) { console.warn("Could not register this device:", e); }
  }, 500);
});
