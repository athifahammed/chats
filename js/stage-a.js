/* Stage A: icons, chat themes, typing dots, media viewer, logout status. */
Object.assign(ICON, { back: "M15 5l-7 7 7 7", edit: "M4 20l4-1L20 7l-3-3L5 16Z", alert: "M12 4 2 20h20ZM12 10v4M12 17v.5", clip: "M8 12l6-6a3 3 0 0 1 4 4l-8 8a5 5 0 0 1-7-7l8-8", more: "M12 5v.5M12 12v.5M12 19v.5", down: "M12 4v12M7 11l5 5 5-5M5 20h14", x: "M6 6l12 12M18 6 6 18" });
[["#back-button", "back"], ["#nickname-button", "edit"], ["#emergency-alert-button", "alert"], ["#profile-button", "more"]].forEach(([s, k]) => $(s).innerHTML = icon(k));

const passwordVisibility = $("#password-visibility");
if (passwordVisibility) {
  passwordVisibility.addEventListener("click", () => {
    const field = $("#login-password");
    const visible = field.type === "password";
    field.type = visible ? "text" : "password";
    passwordVisibility.textContent = visible ? "Hide" : "Show";
    passwordVisibility.setAttribute("aria-label", visible ? "Hide password" : "Show password");
    passwordVisibility.setAttribute("aria-pressed", String(visible));
    field.focus();
  });
}

const globalBack = $("#global-back-button");
function syncGlobalBackVisibility() {
  if (!globalBack) return;
  const secondary = (Boolean(state.selectedUser) && window.innerWidth > 700) ||
    !settingsPanel.classList.contains("hidden") ||
    Boolean(notificationsPanel && !notificationsPanel.classList.contains("hidden"));
  globalBack.classList.toggle("hidden", !secondary);
}
if (globalBack) {
  globalBack.innerHTML = icon("back");
  const originalOpenChat = openChat;
  openChat = async (...args) => { const result = await originalOpenChat(...args); syncGlobalBackVisibility(); return result; };
  const originalCloseMobileChat = closeMobileChat;
  closeMobileChat = (...args) => { const result = originalCloseMobileChat(...args); syncGlobalBackVisibility(); return result; };
  const originalOpenSettings = openSettings;
  openSettings = (...args) => { const result = originalOpenSettings(...args); syncGlobalBackVisibility(); return result; };
  const originalCloseSettings = closeSettings;
  closeSettings = (...args) => { const result = originalCloseSettings(...args); syncGlobalBackVisibility(); return result; };
  const originalShowMainSection = showMainSection;
  showMainSection = (...args) => { const result = originalShowMainSection(...args); syncGlobalBackVisibility(); return result; };
  backButton.addEventListener("click", () => setTimeout(syncGlobalBackVisibility, 0));
  globalBack.addEventListener("click", () => {
    const viewer = $(".a-view"); if (viewer) { viewer.remove(); return; }
    const sheet = $(".x-back"); if (sheet) { sheet.remove(); return; }
    if (!settingsPanel.classList.contains("hidden")) { closeSettings(); showMainSection("messages"); return; }
    if (notificationsPanel && !notificationsPanel.classList.contains("hidden")) { showMainSection("messages"); return; }
    if (window.innerWidth <= 700 && state.selectedUser) { backButton.click(); return; }
    if (state.selectedUser) { backButton.click(); return; }
    toast("You're already on the Chats home screen.");
    syncGlobalBackVisibility();
  });
  syncGlobalBackVisibility();
  window.addEventListener("resize", syncGlobalBackVisibility, { passive: true });
}
[["#nav-messages","chat","Chats"],["#nav-notifications","bell","Activity"],["#nav-profile","user","Profile"]].forEach(([id,k,label]) => { const b=$(id); if(b){b.innerHTML=icon(k);b.setAttribute("aria-label",label);b.title=label;} });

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

/* Coordinated chat palettes: surfaces, bubbles, voice notes, media frames and metadata. */
const THEMES = {
  Green:  { light:{bg:"#f3faf6",panel:"#ffffff",soft:"#e8f4ed",text:"#18382b",muted:"#648071",border:"#d7e9de",mine:"#c9f2d9",other:"#ffffff",accent:"#16845f",meta:"#587765",frame:"#9bcfb0"}, dark:{bg:"#0d1c17",panel:"#142820",soft:"#1c382b",text:"#e7f7ed",muted:"#9ab9a5",border:"#294b39",mine:"#075c43",other:"#1b3328",accent:"#35b77d",meta:"#a9d7bb",frame:"#3d9b70"} },
  Blue:   { light:{bg:"#f1f7ff",panel:"#ffffff",soft:"#e6f0ff",text:"#193653",muted:"#68829d",border:"#d3e3f7",mine:"#c9e2ff",other:"#ffffff",accent:"#2878c7",meta:"#58799c",frame:"#8bb9eb"}, dark:{bg:"#101b2b",panel:"#17283c",soft:"#203a56",text:"#e8f2ff",muted:"#9db5d0",border:"#2d4867",mine:"#174e80",other:"#203247",accent:"#64a9f4",meta:"#b6d4f5",frame:"#4b8bc9"} },
  Purple: { light:{bg:"#f8f4ff",panel:"#ffffff",soft:"#f0eaff",text:"#382653",muted:"#8875a5",border:"#e2d7f4",mine:"#e2d4ff",other:"#ffffff",accent:"#8053c7",meta:"#786296",frame:"#b49add"}, dark:{bg:"#1b1428",panel:"#281d39",soft:"#39294f",text:"#f3eaff",muted:"#b7a4d2",border:"#4b3765",mine:"#563a83",other:"#30243f",accent:"#b18af2",meta:"#d3bdf2",frame:"#9169ca"} },
  Pink:   { light:{bg:"#fff5f8",panel:"#ffffff",soft:"#ffedf3",text:"#4b2435",muted:"#a07889",border:"#f3d8e3",mine:"#ffd8e7",other:"#ffffff",accent:"#c34e7c",meta:"#956176",frame:"#e5a1bd"}, dark:{bg:"#24151d",panel:"#34202b",soft:"#482a39",text:"#ffedf4",muted:"#c9a1b2",border:"#5a3447",mine:"#77334f",other:"#3a2631",accent:"#f080ad",meta:"#f3b9d0",frame:"#c45c88"} },
  Orange: { light:{bg:"#fff8f1",panel:"#ffffff",soft:"#fff0df",text:"#4a2d18",muted:"#9a795d",border:"#f0dfcc",mine:"#ffdfbd",other:"#ffffff",accent:"#bd6728",meta:"#92623b",frame:"#e5ad78"}, dark:{bg:"#24190f",panel:"#352518",soft:"#4a321f",text:"#fff1df",muted:"#c9a98a",border:"#5b412a",mine:"#75401c",other:"#3d2b1b",accent:"#f0a35c",meta:"#f2c99f",frame:"#c87c3c"} }
};
function paletteFor(name, mode) {
  const p = THEMES[name] || THEMES.Green;
  return mode === "light" ? p.light : p.dark;
}
function applyGlobalPalette(value) {
  const [name = "Green", mode = "light"] = String(value || "Green-light").split("-");
  const c = paletteFor(name, mode);
  document.body.classList.toggle("theme-light", mode === "light");
  document.body.classList.toggle("theme-blue", false);
  document.body.classList.toggle("theme-purple", false);
  const vars = {
    "--bg":c.bg,"--bg-soft":c.soft,"--panel":c.panel,"--panel-2":c.soft,"--panel-3":c.border,
    "--text":c.text,"--text-soft":c.muted,"--text-muted":c.muted,"--border":c.border,
    "--primary":c.accent,"--primary-hover":c.accent,"--primary-soft":c.soft,
    "--app-bg":c.bg,"--app-panel":c.panel,"--app-soft":c.soft,"--app-text":c.text,
    "--app-muted":c.muted,"--app-border":c.border,"--message-me":c.mine,
    "--message-other":c.other,"--tick":c.accent,"--meta":c.meta,
    "--mine-text":c.text,"--media-frame":c.frame
  };
  Object.entries(vars).forEach(([k,v]) => document.documentElement.style.setProperty(k,v));
  const themeColor = document.querySelector('meta[name="theme-color"]');
  if (themeColor) themeColor.setAttribute("content", c.bg);
}
applyTheme = function(theme) {
  const value = THEMES[theme] ? `${theme}-light` : theme;
  localStorage.setItem("chats_global_theme", value);
  applyGlobalPalette(value);
};
paint = function () {
  const id = state.selectedUser?.id;
  const globalValue = localStorage.getItem("chats_global_theme") || "Green-light";
  const [globalName, globalMode] = globalValue.split("-");
  const themeName = store("theme:" + id) || globalName || "Green";
  const c = paletteFor(themeName, globalMode || "light");
  const vars = {"--app-bg":c.bg,"--app-panel":c.panel,"--app-soft":c.soft,"--app-text":c.text,"--app-muted":c.muted,"--app-border":c.border,"--message-me":c.mine,"--message-other":c.other,"--primary":c.accent,"--tick":c.accent,"--meta":c.meta,"--mine-text":c.text,"--media-frame":c.frame};
  Object.entries(vars).forEach(([k,v]) => document.documentElement.style.setProperty(k,v));
  chatPanel.dataset.wall = store("wall:" + id) || "dots";
};
function picker(id) {
  const box = el("div", "a-picker"), colors = el("div", "x-swatches"), walls = el("div", "x-swatches");
  const choose = (key, value, b, row) => { store(key + ":" + id, value); paint(); [...row.children].forEach(c => c.classList.toggle("on", c === b)); };
  Object.entries(THEMES).forEach(([name, t]) => { const b = btn("", () => choose("theme", name, b, colors), (store("theme:" + id) || "Green") === name ? "on" : ""); b.style.background = t.light.accent; b.ariaLabel = `${name} theme`; colors.append(b); });
  ["dots", "plain", "lines", "grid"].forEach(w => { const b = btn("", () => choose("wall", w, b, walls), (store("wall:" + id) || "dots") === w ? "on" : ""); b.dataset.wall = w; b.ariaLabel = `${w} wallpaper`; walls.append(b); });
  box.append(colors, walls); return box;
}
themeSelect.addEventListener("change", () => {
  const value = themeSelect.value;
  localStorage.setItem("chats_global_theme", value);
  applyGlobalPalette(value);
  setTimeout(paint, 0);
});
new MutationObserver(() => paint()).observe(document.body, { attributes:true, attributeFilter:["class"] });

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

/* Login: plain usernames map to the hidden email domain. A renamed pathuu (now paathu) works before and after the rename. */
const LOGIN_DOMAIN = "@your-private-login.local", signIn = db.auth.signInWithPassword.bind(db.auth);
db.auth.signInWithPassword = async creds => {
  let e = String(creds.email || "").trim().toLowerCase(); if (!e.includes("@")) e += LOGIN_DOMAIN;
  let res;
  for (const x of e === "pathuu" + LOGIN_DOMAIN ? ["paathu" + LOGIN_DOMAIN, e] : [e]) { res = await signIn({ ...creds, email: x }); if (!res.error) break; }
  return res;
};

/* Global coordinated theme selector: every screen and every message surface. */
(() => {
  const saved = localStorage.getItem("chats_global_theme") || "Green-light";
  const choices = [
    ["Green-light","Sage · Light"],["Green-dark","Sage · Dark"],
    ["Blue-light","Ocean · Light"],["Blue-dark","Ocean · Dark"],
    ["Purple-light","Lavender · Light"],["Purple-dark","Lavender · Dark"],
    ["Pink-light","Rose · Light"],["Pink-dark","Rose · Dark"],
    ["Orange-light","Sand · Light"],["Orange-dark","Sand · Dark"]
  ];
  themeSelect.replaceChildren(...choices.map(([v,label]) => new Option(label,v)));
  themeSelect.value = choices.some(([v]) => v === saved) ? saved : "Green-light";
  localStorage.setItem("chats_global_theme", themeSelect.value);
  applyGlobalPalette(themeSelect.value);
  paint();
  themeSelect.addEventListener("change", () => {
    localStorage.setItem("chats_global_theme", themeSelect.value);
    applyGlobalPalette(themeSelect.value);
    paint();
  });
})();

/* Consistent escape/back behavior for every overlay and in-app page. */
document.addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  const viewer = $(".a-view"), modal = $(".x-back");
  if (viewer) viewer.remove();
  else if (modal) modal.remove();
  else if (!settingsPanel.classList.contains("hidden")) { closeSettings(); showMainSection("messages"); }
  else if (notificationsPanel && !notificationsPanel.classList.contains("hidden")) showMainSection("messages");
  else if (state.selectedUser) backButton.click();
});
