/* Extra features. Loads after app.js and reuses its db, state and helpers. */
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
const btn = (text, fn, cls = "x-btn") => { const b = el("button", cls, text); b.type = "button"; b.onclick = fn; return b; };
const check = ({ error }) => { if (error) alert(error.message); return !error; };
const deviceName = () => `${/Android|iPhone|iPad|Windows|Mac|Linux/.exec(navigator.userAgent)?.[0] || "Device"}, ${/Edg|Firefox|Chrome|Safari/.exec(navigator.userAgent)?.[0] || "browser"}`;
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
bio.placeholder = "Bio"; bio.maxLength = 150; pass.type = "password"; pass.placeholder = "New password (8+ characters)";
typingBox.type = "checkbox"; typingBox.checked = localStorage.getItem("chats-typing") !== "off";
typingBox.onchange = () => localStorage.setItem("chats-typing", typingBox.checked ? "on" : "off");
const privacy = el("label", "", "Show when I’m typing "); privacy.append(typingBox);
card.append(el("h3", "", "Privacy"), privacy, el("h3", "", "Devices"), devices,
  btn("Log out other devices", async () => check(await db.auth.signOut({ scope: "others" })) && alert("Other devices will be logged out")));
logoutButton.before(card);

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
    const list = await db.from("user_devices").select("*").order("last_login", { ascending: false });
  devices.replaceChildren(...(list.data || []).map(d => el("p", "x-row", `${d.device}, ${new Date(d.last_login).toLocaleString()}`)));
  refreshAlerts();
}
setInterval(startExtras, 1000);

db.auth.onAuthStateChange((event) => {
  if (event === "SIGNED_OUT") setTimeout(() => location.replace(location.pathname), 800);
});
/* Record real password logins only, not page refreshes */
loginForm.addEventListener("submit", () => {
  let tries = 0;
  const wait = setInterval(async () => {
    if (++tries > 20) return clearInterval(wait);
    if (!state.user) return;
    clearInterval(wait);
    await db.from("user_devices").upsert({ user_id: state.user.id, device: deviceName(), last_login: new Date().toISOString() });
    await db.rpc("log_login", { device: deviceName() });
  }, 500);
});
