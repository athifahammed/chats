/* Stage A: icons, chat themes, typing dots, media viewer, logout status. */
Object.assign(ICON, { back: "M15 5l-7 7 7 7", edit: "M4 20l4-1L20 7l-3-3L5 16Z", alert: "M12 4 2 20h20ZM12 10v4M12 17v.5", clip: "M8 12l6-6a3 3 0 0 1 4 4l-8 8a5 5 0 0 1-7-7l8-8", more: "M12 5v.5M12 12v.5M12 19v.5", down: "M12 4v12M7 11l5 5 5-5M5 20h14", x: "M6 6l12 12M18 6 6 18" });
[["#back-button", "back"], ["#nickname-button", "edit"], ["#emergency-alert-button", "alert"], ["#profile-button", "more"]].forEach(([s, k]) => $(s).innerHTML = icon(k));
$(".attachment-button span")?.remove(); $(".attachment-button").insertAdjacentHTML("afterbegin", icon("clip"));

/* No notifications, no online status. last_logout_at is empty while logged in. */
sendBrowserNotification = async () => {}; showLogoutChatAlert = () => {};
setOwnOnlineStatus = async () => {}; startHeartbeat = () => {}; isUserOnline = () => false;
function lastOut(u) { return u?.last_logout_at ? `Logged out · ${new Date(u.last_logout_at).toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}` : ""; }
getUserStatusText = lastOut;
let markedIn = null;
setInterval(async () => {
  if (!state.user) { markedIn = null; return; }
  if (markedIn === state.user.id) return;
  markedIn = state.user.id;
  const { error } = await db.from("profiles").update({ last_logout_at: null }).eq("id", markedIn);
  if (error) markedIn = null;
}, 1000);

/* Each theme: [light sent, light received, dark sent, dark received, button, dark tick] */
const THEMES = {
  Green: ["#d9fdd3", "#ffffff", "#005c4b", "#202c33", "#00755e", "#53d6b5"],
  Blue: ["#cce4ff", "#eef6ff", "#0f4c81", "#1a2b3c", "#1565c0", "#8cc8ff"],
  Purple: ["#e4d8ff", "#f5f1ff", "#4b2e83", "#29223d", "#6a3fc8", "#c5adff"],
  Pink: ["#ffd6e7", "#fff0f6", "#7d1f48", "#3a1f2c", "#b0245c", "#ffa6c9"],
  Orange: ["#ffe0c2", "#fff4e9", "#7a3300", "#35271c", "#a84300", "#ffbd80"]
};
paint = function () {
  const id = state.selectedUser?.id, t = THEMES[store("theme:" + id)] || THEMES.Green, dark = !document.body.classList.contains("theme-light");
  const vars = { "--message-me": t[dark ? 2 : 0], "--message-other": t[dark ? 3 : 1], "--mine-text": dark ? "#f4f7f8" : "#111b21", "--primary": t[4], "--tick": dark ? t[5] : t[4] };
  Object.entries(vars).forEach(([k, v]) => chatPanel.style.setProperty(k, v));
  chatPanel.dataset.wall = store("wall:" + id) || "dots";
};
function picker(id) {
  const box = el("div", "a-picker"), colors = el("div", "x-swatches"), walls = el("div", "x-swatches");
  const choose = (key, value, b, row) => { store(key + ":" + id, value); paint(); [...row.children].forEach(c => c.classList.toggle("on", c === b)); };
  Object.entries(THEMES).forEach(([name, t]) => { const b = btn("", () => choose("theme", name, b, colors), (store("theme:" + id) || "Green") === name ? "on" : ""); b.style.background = t[4]; b.ariaLabel = `${name} theme`; colors.append(b); });
  ["dots", "plain", "lines", "grid"].forEach(w => { const b = btn("", () => choose("wall", w, b, walls), (store("wall:" + id) || "dots") === w ? "on" : ""); b.dataset.wall = w; b.ariaLabel = `${w} wallpaper`; walls.append(b); });
  box.append(colors, walls); return box;
}
themeSelect.addEventListener("change", () => setTimeout(paint));

/* Typing dots */
const dots = $(".x-typing"); dots.append(el("i"), el("i"), el("i")); dots.ariaLabel = "Typing";

/* Photo and video viewer: tap to open, hold to save */
async function saveFile(m) {
  try {
    const a = el("a"); a.href = URL.createObjectURL(await (await fetch(m.file_url)).blob());
    a.download = m.file_name || `chat-${m.id}.${m.file_url.split(".").pop()}`; a.click(); toast("Saved");
  } catch { toast("Couldn't save the file"); }
}
function openMedia(m) {
  const box = el("div", "a-view"), media = el(m.message_type === "video" ? "video" : "img");
  media.src = m.file_url; media.draggable = false; media.controls = true; media.autoplay = true;
  const close = btn("", () => box.remove()), save = btn("", () => saveFile(m));
  close.innerHTML = icon("x"); save.innerHTML = icon("down"); close.ariaLabel = "Close"; save.ariaLabel = "Save";
  const top = el("div"); top.append(close, save); box.append(top, media); document.body.append(box);
  gestures(media, { hold: () => saveFile(m) });
}
const renderA = renderMessages;
renderMessages = function () {
  renderA();
  messagesContainer.querySelectorAll(":scope > .message").forEach((node, i) => {
    node.querySelectorAll("img,video").forEach(x => {
      x.controls = false; x.draggable = false;
      x.addEventListener("click", e => { e.preventDefault(); e.stopImmediatePropagation(); if (!$(".x-back")) openMedia(state.messages[i]); }, true);
    });
  });
};
