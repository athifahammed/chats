/* CHATS — chat themes (a shared look for the conversation: background art + bubbles).
   The choice is saved in the chooser's profile (notify_prefs.chat_theme = { id, at });
   the most recent choice of either person wins, so both people see the same theme. */
import { db, state, h, emit } from "./core.js?v=20261221b";
import { modal, toast } from "./ui.js?v=20261221b";

const svg = (body, size = 120) =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${size}' height='${size}' viewBox='0 0 ${size} ${size}'>${body}</svg>`)}")`;

const heart = (x, y, s, c, o) =>
  `<path transform='translate(${x} ${y}) scale(${s})' fill='${c}' fill-opacity='${o}' d='M10 17s-7-4.4-7-9.2A3.8 3.8 0 0 1 10 5a3.8 3.8 0 0 1 7 2.8C17 12.6 10 17 10 17z'/>`;
const star = (x, y, r, o) => `<circle cx='${x}' cy='${y}' r='${r}' fill='#fff' fill-opacity='${o}'/>`;

export const THEMES = [
  { id: "default", name: "Classic", dark: null },
  {
    id: "love", name: "Love", dark: true,
    bg: `${svg(heart(8, 10, 1.1, "#ff8fb1", 0.35) + heart(70, 40, 0.8, "#ffb3c9", 0.3) + heart(30, 80, 0.9, "#ff6f9a", 0.3) + heart(90, 95, 0.6, "#ffc2d4", 0.35))}, linear-gradient(160deg, #3a0d22 0%, #6b1238 55%, #a3214f 100%)`,
    me: "linear-gradient(135deg, #ff4f8b 0%, #ff7a59 100%)", meSolid: "#ff5a7d",
    them: "rgba(255, 255, 255, 0.14)", themText: "#fff4f7", accent: "#ff8fb1",
  },
  {
    id: "galaxy", name: "Galaxy", dark: true,
    bg: `${svg(star(12, 18, 1.2, 0.9) + star(60, 8, 0.8, 0.7) + star(95, 40, 1.4, 0.8) + star(30, 70, 0.7, 0.6) + star(80, 85, 1, 0.9) + star(50, 110, 0.6, 0.5) + star(110, 105, 0.9, 0.7))}, radial-gradient(circle at 20% 15%, rgba(140, 80, 255, 0.45), transparent 45%), radial-gradient(circle at 85% 75%, rgba(40, 140, 255, 0.35), transparent 50%), linear-gradient(180deg, #070718 0%, #140b33 100%)`,
    me: "linear-gradient(135deg, #6a5cff 0%, #c04dff 100%)", meSolid: "#8a5cff",
    them: "rgba(255, 255, 255, 0.12)", themText: "#eeeaff", accent: "#b9a6ff",
  },
  {
    id: "ocean", name: "Ocean", dark: true,
    bg: `${svg("<path d='M0 30 Q15 20 30 30 T60 30 T90 30 T120 30' stroke='#9fe7ff' stroke-opacity='.18' fill='none' stroke-width='2'/><path d='M0 90 Q15 80 30 90 T60 90 T90 90 T120 90' stroke='#9fe7ff' stroke-opacity='.12' fill='none' stroke-width='2'/>")}, linear-gradient(180deg, #03324a 0%, #04587a 50%, #0a7f9e 100%)`,
    me: "linear-gradient(135deg, #00b4d8 0%, #0077b6 100%)", meSolid: "#0096c7",
    them: "rgba(255, 255, 255, 0.15)", themText: "#ecfbff", accent: "#7fdcff",
  },
  {
    id: "sunset", name: "Sunset", dark: true,
    bg: `radial-gradient(circle at 50% 110%, rgba(255, 196, 92, 0.55), transparent 55%), linear-gradient(180deg, #2b1055 0%, #7a2a7a 45%, #d8566d 80%, #f79d5c 100%)`,
    me: "linear-gradient(135deg, #ff8a3d 0%, #ff4e6a 100%)", meSolid: "#ff6a4f",
    them: "rgba(255, 255, 255, 0.16)", themText: "#fff5ee", accent: "#ffc08a",
  },
  {
    id: "forest", name: "Forest", dark: true,
    bg: `${svg("<path d='M20 40 l10 -22 l10 22z' fill='#b8f0c2' fill-opacity='.10'/><path d='M80 100 l12 -26 l12 26z' fill='#b8f0c2' fill-opacity='.08'/><circle cx='95' cy='25' r='3' fill='#d9ffd9' fill-opacity='.12'/>")}, linear-gradient(170deg, #0c2a1c 0%, #134a30 55%, #1f6b43 100%)`,
    me: "linear-gradient(135deg, #2fbf71 0%, #128c5a 100%)", meSolid: "#22a866",
    them: "rgba(255, 255, 255, 0.13)", themText: "#effff4", accent: "#8ff0b5",
  },
  {
    id: "lofi", name: "Lo-fi", dark: false,
    bg: `${svg("<circle cx='20' cy='20' r='2' fill='#b07d56' fill-opacity='.18'/><circle cx='80' cy='60' r='2' fill='#b07d56' fill-opacity='.14'/><circle cx='40' cy='100' r='2' fill='#b07d56' fill-opacity='.16'/>")}, linear-gradient(180deg, #f6e7d3 0%, #efd6bd 100%)`,
    me: "linear-gradient(135deg, #c8875b 0%, #a3623c 100%)", meSolid: "#b5714a",
    them: "#fffaf3", themText: "#3b2a1e", accent: "#a3623c",
  },
  {
    id: "neon", name: "Neon", dark: true,
    bg: `${svg("<path d='M0 60 H120 M60 0 V120' stroke='#39ffcf' stroke-opacity='.08' stroke-width='1'/>", 40)}, radial-gradient(circle at 10% 10%, rgba(255, 0, 170, 0.28), transparent 40%), radial-gradient(circle at 90% 90%, rgba(0, 255, 200, 0.22), transparent 45%), #07070d`,
    me: "linear-gradient(135deg, #ff2fb3 0%, #7a2cff 100%)", meSolid: "#c02cff",
    them: "rgba(57, 255, 207, 0.12)", themText: "#e8fff9", accent: "#39ffcf",
  },
  {
    id: "midnight", name: "Midnight", dark: true,
    bg: `${svg("<path transform='translate(88 14)' d='M10 0a10 10 0 1 0 10 13A8 8 0 0 1 10 0z' fill='#fff3c4' fill-opacity='.35'/>" + star(20, 30, 0.9, 0.6) + star(50, 90, 0.7, 0.5) + star(100, 80, 0.8, 0.6))}, linear-gradient(180deg, #05070f 0%, #0e1630 100%)`,
    me: "linear-gradient(135deg, #3a6df0 0%, #1e3fa8 100%)", meSolid: "#2f5ad6",
    them: "rgba(255, 255, 255, 0.10)", themText: "#e9eeff", accent: "#9fb6ff",
  },
  {
    id: "candy", name: "Candy", dark: false,
    bg: `${svg("<circle cx='15' cy='15' r='6' fill='#ffd1e8'/><circle cx='75' cy='45' r='5' fill='#c9f0ff'/><circle cx='40' cy='95' r='6' fill='#fff1b8'/><circle cx='105' cy='100' r='4' fill='#d9ccff'/>")}, linear-gradient(180deg, #fff5fb 0%, #f3f0ff 100%)`,
    me: "linear-gradient(135deg, #ff7ac6 0%, #a57bff 100%)", meSolid: "#d47aea",
    them: "#ffffff", themText: "#2d2440", accent: "#d05bb0",
  },
];

const byId = (id) => THEMES.find((t) => t.id === id) || THEMES[0];
const pick = (p) => (p?.notify_prefs && typeof p.notify_prefs.chat_theme === "object" ? p.notify_prefs.chat_theme : null);

/** The theme both people see: the latest choice made by either of them. */
export function currentChoice() {
  const a = pick(state.profile), b = pick(state.other);
  const mine = a ? { ...a, by: state.me?.id } : null, theirs = b ? { ...b, by: state.other?.id } : null;
  if (!mine) return theirs;
  if (!theirs) return mine;
  return new Date(mine.at) >= new Date(theirs.at) ? mine : theirs;
}

export function themeName(id) { return byId(id).name; }

/** Apply the effective theme to the conversation pane. */
export function applyChatTheme() {
  const pane = document.getElementById("conversation");
  if (!pane) return;
  const t = byId(currentChoice()?.id);
  if (t.id === "default") {
    delete pane.dataset.chatTheme;
    pane.removeAttribute("style");
    return;
  }
  pane.dataset.chatTheme = t.id;
  pane.dataset.chatTone = t.dark ? "dark" : "light";
  const s = pane.style;
  s.setProperty("--chat-bg", t.bg);
  s.setProperty("--bubble-me", t.me);
  s.setProperty("--bubble-me-solid", t.meSolid);
  s.setProperty("--bubble-them", t.them);
  s.setProperty("--bubble-them-text", t.themText);
  s.setProperty("--chat-accent", t.accent);
}

function preview(t) {
  const style = t.id === "default" ? {} : { background: t.bg.replace(/background-size[^;]*/g, "") };
  return h(`div.theme-preview${t.id === "default" ? ".is-default" : ""}`, { style },
    h("span.tp-them", { style: t.id === "default" ? {} : { background: t.them, color: t.themText } }, "Hey!"),
    h("span.tp-me", { style: t.id === "default" ? {} : { background: t.me } }, "Hi 👋"));
}

/** Theme picker sheet. */
export function openThemePicker() {
  if (!state.other) return;
  const current = currentChoice()?.id || "default";
  let chosen = current;
  const grid = h("div.theme-grid", { role: "radiogroup", "aria-label": "Chat themes" },
    ...THEMES.map((t) => {
      const b = h(`button.theme-tile${t.id === current ? ".on" : ""}`, { type: "button", role: "radio", "aria-checked": String(t.id === current), dataset: { id: t.id } },
        preview(t), h("span.theme-name", t.name));
      b.addEventListener("click", () => {
        chosen = t.id;
        [...grid.children].forEach((x) => { const on = x === b; x.classList.toggle("on", on); x.setAttribute("aria-checked", String(on)); });
      });
      return b;
    }));
  modal({
    title: "Chat theme",
    subtitle: "Both of you will see the theme you pick.",
    className: "theme-sheet",
    body: [grid],
    actions: [
      { label: "Cancel", kind: "ghost" },
      { label: "Apply", kind: "primary", onClick: () => { if (chosen !== current) saveTheme(chosen); } },
    ],
  });
}

async function saveTheme(id) {
  const prefs = { ...(state.profile?.notify_prefs || {}), chat_theme: { id, at: new Date().toISOString() } };
  const { error } = await db.from("profiles").update({ notify_prefs: prefs }).eq("id", state.me.id);
  if (error) return toast("Couldn't change the theme. Try again.", { kind: "error" });
  state.profile.notify_prefs = prefs;
  applyChatTheme();
  emit("chat-theme-changed");
  toast(`Theme changed to ${themeName(id)}`, { kind: "success", timeout: 1600 });
}
