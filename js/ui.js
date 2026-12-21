/* CHATS — in-page UI primitives: toasts, banners, modals, sheets, viewer.
   No browser alert/confirm/prompt is ever used. */
import { h, icon, $, reducedMotion } from "./core.js?v=20261221b";

const root = () => $("#overlay-root");

/* ------------------------------------------------------------ back stack */
// Lets the phone/browser Back button close the top-most layer.
const backStack = [];
// The browser history mirrors the stack of open layers (conversation, menus,
// popups) so the hardware/browser Back button closes the top one. History
// moves are asynchronous, so instead of pairing every push with a back() we
// reconcile the history depth with the stack, one navigation at a time.
// (Pairing them raced when a menu closed and a dialog opened in the same tick
// and could send the page back past the app.)
let navPending = false;
const depth = () => (history.state && history.state.chats) || 0;
if (depth()) history.replaceState({ chats: 0 }, "");
function syncHistory() {
  if (navPending) return;
  const want = backStack.length;
  let cur = depth();
  while (cur < want) { cur += 1; history.pushState({ chats: cur }, ""); }
  if (cur > want) { navPending = true; history.go(want - cur); }
}
export function pushBack(onBack) {
  const entry = { onBack };
  backStack.push(entry);
  syncHistory();
  return () => {
    const i = backStack.indexOf(entry);
    if (i === -1) return;
    backStack.splice(i, 1);
    syncHistory();
  };
}
window.addEventListener("popstate", () => {
  if (navPending) { navPending = false; syncHistory(); return; }
  // The user pressed Back: close every layer above the new history depth.
  const cur = depth();
  while (backStack.length > cur) {
    const entry = backStack.pop();
    try { entry.onBack(); } catch (err) { console.error(err); }
  }
  syncHistory();
});

/* ---------------------------------------------------------------- toasts */
export function toast(text, { kind = "info", action, timeout = 3200 } = {}) {
  let host = $(".toast-host");
  if (!host) { host = h("div.toast-host", { role: "status", "aria-live": "polite" }); document.body.append(host); }
  const ico = { success: "check", error: "info", info: "info" }[kind] || "info";
  const node = h(`div.toast.toast-${kind}`, icon(ico), h("span.toast-text", text));
  if (action) node.append(h("button.toast-action", { type: "button", on: { click: () => { action.onClick(); close(); } } }, action.label));
  host.append(node);
  requestAnimationFrame(() => node.classList.add("in"));
  const close = () => { node.classList.remove("in"); node.classList.add("out"); setTimeout(() => node.remove(), 260); };
  setTimeout(close, timeout);
  return close;
}

/* ----------------------------------------------- iOS-style top banners */
export function banner({ title, body, iconName = "bell", avatar, onClick, timeout = 4500, tone = "" }) {
  let host = $(".banner-host");
  if (!host) { host = h("div.banner-host", { "aria-live": "polite" }); document.body.append(host); }
  while (host.children.length >= 3) host.firstElementChild.remove();
  const node = h(`button.banner${tone ? "." + tone : ""}`, { type: "button" },
    avatar || h("span.banner-icon", icon(iconName)),
    h("span.banner-copy", h("strong", title), body ? h("span", body) : null));
  const close = () => { node.classList.add("out"); setTimeout(() => node.remove(), 280); };
  node.addEventListener("click", () => { close(); onClick?.(); });
  let startY = null;
  node.addEventListener("pointerdown", (e) => { startY = e.clientY; });
  node.addEventListener("pointermove", (e) => { if (startY !== null && e.clientY - startY < -20) { startY = null; close(); } });
  host.append(node);
  requestAnimationFrame(() => node.classList.add("in"));
  if (timeout) setTimeout(close, timeout);
  return close;
}

/* ---------------------------------------------------------------- modals */
let currentModal = null;
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

/**
 * modal({ title, body, actions:[{label, kind, onClick, close:true}], size, dismissible, sheet, onClose, className })
 * Only one modal is shown at a time — opening a new one closes the previous one.
 */
export function modal({ title, subtitle, body, actions = [], dismissible = true, sheet = false, onClose, className = "", iconName, tone } = {}) {
  if (currentModal) currentModal.close("replaced");
  const prevFocus = document.activeElement;
  const titleId = `m-${Math.random().toString(36).slice(2)}`;
  const card = h(`div.modal-card${sheet ? ".is-sheet" : ""}${className ? "." + className.split(" ").join(".") : ""}`,
    { role: "dialog", "aria-modal": "true", "aria-labelledby": title ? titleId : null, tabindex: "-1" });
  if (sheet) card.append(h("div.sheet-grip"));
  if (iconName) card.append(h(`div.modal-icon${tone ? "." + tone : ""}`, icon(iconName)));
  if (title) card.append(h("h2.modal-title", { id: titleId }, title));
  if (subtitle) card.append(h("p.modal-subtitle", subtitle));
  const content = h("div.modal-body");
  if (body) content.append(...[].concat(body));
  card.append(content);
  const actionRow = h("div.modal-actions");
  card.append(actionRow);

  const backdrop = h("div.modal-backdrop");
  const layer = h(`div.modal-layer${sheet ? ".sheet-layer" : ""}`, backdrop, card);
  root().append(layer);
  document.body.classList.add("has-modal");

  let closed = false;
  let releaseBack = null;
  const api = {
    el: card, body: content,
    close(reason = "close") {
      if (closed) return;
      closed = true;
      if (currentModal === api) currentModal = null;
      layer.classList.remove("in");
      layer.classList.add("out");
      document.removeEventListener("keydown", onKey, true);
      setTimeout(() => { layer.remove(); if (!currentModal) document.body.classList.remove("has-modal"); }, reducedMotion() ? 0 : 220);
      if (releaseBack && reason !== "back") releaseBack();
      if (prevFocus && prevFocus.focus && reason !== "replaced") setTimeout(() => prevFocus.focus({ preventScroll: true }), 0);
      onClose?.(reason);
    },
    setActions(list) { renderActions(list); },
    setBusy(busy, label) {
      card.classList.toggle("is-busy", !!busy);
      actionRow.querySelectorAll("button").forEach((b) => { b.disabled = !!busy; });
      const primary = actionRow.querySelector(".btn-primary, .btn-danger");
      if (primary && label) {
        primary.dataset.label = primary.dataset.label || primary.textContent;
        primary.textContent = busy ? label : primary.dataset.label;
      }
    },
    set dismissible(v) { dismissible = v; },
  };

  function renderActions(list) {
    actionRow.replaceChildren(...list.map((a) => {
      const b = h(`button.btn.btn-${a.kind || "ghost"}`, { type: "button", disabled: a.disabled }, a.label);
      b.addEventListener("click", async () => {
        if (a.onClick) {
          const r = await a.onClick(api, b);
          if (r === false) return;
        }
        if (a.close !== false) api.close("action");
      });
      return b;
    }));
    actionRow.hidden = list.length === 0;
  }
  renderActions(actions);

  function onKey(e) {
    if (e.key === "Escape" && dismissible) { e.stopPropagation(); api.close("escape"); }
    if (e.key === "Tab") {
      const items = [...card.querySelectorAll(FOCUSABLE)].filter((n) => n.offsetParent !== null);
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }
  document.addEventListener("keydown", onKey, true);
  backdrop.addEventListener("click", () => dismissible && api.close("backdrop"));
  if (sheet) enableSheetDrag(card, () => dismissible && api.close("swipe"));

  releaseBack = pushBack(() => { if (dismissible) api.close("back"); else releaseBack = pushBack(() => {}); });
  currentModal = api;
  requestAnimationFrame(() => {
    layer.classList.add("in");
    const auto = card.querySelector("[autofocus]") || card.querySelector("input, textarea") || card.querySelector(".btn-primary") || card;
    auto.focus({ preventScroll: true });
  });
  return api;
}

function enableSheetDrag(card, onDismiss) {
  let y0 = null, dy = 0;
  const grip = card.querySelector(".sheet-grip");
  const start = (e) => { y0 = e.clientY; dy = 0; card.style.transition = "none"; grip.setPointerCapture?.(e.pointerId); };
  const move = (e) => { if (y0 === null) return; dy = Math.max(0, e.clientY - y0); card.style.transform = `translateY(${dy}px)`; };
  const end = () => {
    if (y0 === null) return;
    y0 = null; card.style.transition = ""; card.style.transform = "";
    if (dy > 90) onDismiss();
  };
  grip?.addEventListener("pointerdown", start);
  grip?.addEventListener("pointermove", move);
  grip?.addEventListener("pointerup", end);
  grip?.addEventListener("pointercancel", end);
}

export const closeModal = () => currentModal?.close("programmatic");
export const hasModal = () => !!currentModal;

export function confirmDialog({ title, message, confirmLabel = "Confirm", cancelLabel = "Cancel", danger = false, iconName, tone }) {
  return new Promise((resolve) => {
    let done = false;
    modal({
      title, iconName, tone,
      body: message ? h("p.modal-text", message) : null,
      actions: [
        { label: cancelLabel, kind: "ghost", onClick: () => { done = true; resolve(false); } },
        { label: confirmLabel, kind: danger ? "danger" : "primary", onClick: () => { done = true; resolve(true); } },
      ],
      onClose: () => { if (!done) resolve(false); },
    });
  });
}

export function promptDialog({ title, message, label, value = "", placeholder = "", maxLength = 100, confirmLabel = "Save", allowEmpty = true, validate }) {
  return new Promise((resolve) => {
    let done = false;
    const input = h("input.field-input", { value, placeholder: placeholder || " ", maxLength, autocomplete: "off", autofocus: true, id: "prompt-input" });
    const counter = h("span.field-counter", `${value.length}/${maxLength}`);
    const err = h("p.field-error", { role: "alert" });
    input.addEventListener("input", () => { counter.textContent = `${input.value.length}/${maxLength}`; err.textContent = ""; input.parentElement.classList.remove("has-error"); });
    const submit = () => {
      const v = input.value.trim();
      const problem = (!allowEmpty && !v) ? "This can't be empty." : validate?.(v);
      if (problem) { err.textContent = problem; input.parentElement.classList.add("has-error"); return false; }
      done = true; resolve(v); return true;
    };
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); if (submit()) m.close("action"); } });
    const m = modal({
      title,
      body: [message ? h("p.modal-text", message) : null,
        h("label.field", { for: "prompt-input" }, input, h("span.field-label", label || title), counter), err],
      actions: [
        { label: "Cancel", kind: "ghost", onClick: () => { done = true; resolve(null); } },
        { label: confirmLabel, kind: "primary", onClick: () => submit() },
      ],
      onClose: () => { if (!done) resolve(null); },
    });
  });
}

/* --------------------------------------------- floating context menus */
let currentMenu = null;
export function closeMenu() { currentMenu?.close(); }
/**
 * popMenu({ anchor | point:{x,y}, items:[{label, icon, danger, onClick, hidden}], header: Node })
 */
export function popMenu({ anchor, point, items, header, className = "" }) {
  closeMenu();
  const menu = h(`div.pop-menu${className ? "." + className : ""}`, { role: "menu" });
  if (header) menu.append(header);
  const list = items.filter((i) => i && !i.hidden);
  list.forEach((item) => {
    if (item.separator) { menu.append(h("div.pop-sep")); return; }
    const b = h(`button.pop-item${item.danger ? ".danger" : ""}`, { type: "button", role: "menuitem" },
      h("span", item.label), item.icon ? icon(item.icon) : null);
    b.addEventListener("click", () => { close(); item.onClick?.(); });
    menu.append(b);
  });
  const shade = h("div.pop-shade");
  const layer = h("div.pop-layer", shade, menu);
  root().append(layer);
  const rect = anchor ? anchor.getBoundingClientRect() : { left: point.x, right: point.x, top: point.y, bottom: point.y };
  const mw = menu.offsetWidth, mh = menu.offsetHeight, vw = innerWidth, vh = innerHeight;
  let left = Math.min(Math.max(8, (anchor ? rect.right - mw : rect.left)), vw - mw - 8);
  let top = rect.bottom + 6;
  if (top + mh > vh - 8) top = Math.max(8, rect.top - mh - 6);
  menu.style.left = `${left}px`; menu.style.top = `${top}px`;
  menu.style.transformOrigin = `${rect.left + 10 - left}px ${top > rect.top ? 0 : mh}px`;
  const onKey = (e) => {
    if (e.key === "Escape") { e.stopPropagation(); close(); }
    const btns = [...menu.querySelectorAll(".pop-item")];
    const i = btns.indexOf(document.activeElement);
    if (e.key === "ArrowDown") { e.preventDefault(); btns[(i + 1) % btns.length]?.focus(); }
    if (e.key === "ArrowUp") { e.preventDefault(); btns[(i - 1 + btns.length) % btns.length]?.focus(); }
  };
  document.addEventListener("keydown", onKey, true);
  shade.addEventListener("pointerdown", (e) => { e.preventDefault(); close(); });
  let closed = false;
  const release = pushBack(() => close(true));
  function close(fromBack) {
    if (closed) return; closed = true;
    document.removeEventListener("keydown", onKey, true);
    layer.classList.add("out");
    setTimeout(() => layer.remove(), 160);
    if (!fromBack) release();
    if (currentMenu?.layer === layer) currentMenu = null;
  }
  currentMenu = { close: () => close(), layer };
  requestAnimationFrame(() => { layer.classList.add("in"); menu.querySelector(".pop-item")?.focus({ preventScroll: true }); });
  return currentMenu;
}

/* ------------------------------------------------- full-screen viewer */
/**
 * openViewer({ type: 'image'|'video', src, caption, badge, allowDownload, onDownload, onClose })
 */
export function openViewer({ type, src, caption, badge, allowDownload, onDownload, onClose }) {
  closeMenu();
  const stage = h("div.viewer-stage");
  let media;
  if (type === "video") {
    media = h("video.viewer-media", { src, controls: true, autoplay: true, playsInline: true });
    media.setAttribute("controlsList", allowDownload ? "" : "nodownload");
  } else {
    media = h("img.viewer-media", { src, alt: caption || "Photo", draggable: false });
  }
  media.addEventListener("contextmenu", (e) => { if (!allowDownload) e.preventDefault(); });
  stage.append(media);

  const zoomLabel = h("span.viewer-zoom-label", "100%");
  const top = h("div.viewer-top",
    h("button.viewer-btn", { type: "button", "aria-label": "Close", on: { click: () => close() } }, icon("close")),
    h("div.viewer-caption", caption ? h("strong", caption) : null, badge ? h("span.viewer-badge", badge) : null),
    h("div.viewer-tools",
      type === "image" ? h("button.viewer-btn", { type: "button", "aria-label": "Zoom out", on: { click: () => zoomBy(1 / 1.5) } }, icon("zoomOut")) : null,
      type === "image" ? zoomLabel : null,
      type === "image" ? h("button.viewer-btn", { type: "button", "aria-label": "Zoom in", on: { click: () => zoomBy(1.5) } }, icon("zoomIn")) : null,
      allowDownload ? h("button.viewer-btn", { type: "button", "aria-label": "Download", on: { click: () => onDownload?.() } }, icon("download")) : null));
  const layer = h("div.viewer", { role: "dialog", "aria-modal": "true", "aria-label": "Media viewer", tabindex: "-1" }, top, stage);
  root().append(layer);
  document.body.classList.add("has-viewer");

  // zoom / pan
  let scale = 1, tx = 0, ty = 0;
  const pointers = new Map();
  let pinchStart = null, panStart = null, lastTap = 0, swipeY = 0, downOnBackdrop = true;
  const apply = () => {
    media.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
    zoomLabel.textContent = `${Math.round(scale * 100)}%`;
    layer.classList.toggle("zoomed", scale > 1.01);
  };
  const clamp = () => {
    scale = Math.min(6, Math.max(1, scale));
    if (scale === 1) { tx = 0; ty = 0; }
    const r = media.getBoundingClientRect();
    const maxX = Math.max(0, (r.width - stage.clientWidth) / 2 + 40), maxY = Math.max(0, (r.height - stage.clientHeight) / 2 + 40);
    tx = Math.min(maxX, Math.max(-maxX, tx)); ty = Math.min(maxY, Math.max(-maxY, ty));
  };
  function zoomBy(f) { scale *= f; clamp(); apply(); }

  if (type === "image") {
    stage.addEventListener("wheel", (e) => { e.preventDefault(); zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15); }, { passive: false });
    stage.addEventListener("pointerdown", (e) => {
      downOnBackdrop = e.target === stage;
      stage.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinchStart = { d: Math.hypot(a.x - b.x, a.y - b.y), scale };
      } else {
        panStart = { x: e.clientX, y: e.clientY, tx, ty };
        const now = Date.now();
        if (now - lastTap < 280) { scale = scale > 1 ? 1 : 2.5; clamp(); media.style.transition = "transform .22s ease"; apply(); setTimeout(() => (media.style.transition = ""), 240); }
        lastTap = now;
      }
    });
    stage.addEventListener("pointermove", (e) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2 && pinchStart) {
        const [a, b] = [...pointers.values()];
        scale = pinchStart.scale * (Math.hypot(a.x - b.x, a.y - b.y) / pinchStart.d);
        clamp(); apply();
      } else if (panStart) {
        if (scale > 1) { tx = panStart.tx + (e.clientX - panStart.x); ty = panStart.ty + (e.clientY - panStart.y); clamp(); apply(); }
        else { swipeY = e.clientY - panStart.y; media.style.transform = `translateY(${Math.max(0, swipeY)}px)`; layer.style.setProperty("--fade", String(Math.max(0.3, 1 - Math.max(0, swipeY) / 400))); }
      }
    });
    const up = (e) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinchStart = null;
      if (pointers.size === 0) {
        if (scale === 1 && swipeY > 120) { close(); return; }
        swipeY = 0; layer.style.removeProperty("--fade"); panStart = null; apply();
      }
    };
    stage.addEventListener("pointerup", up);
    stage.addEventListener("pointercancel", up);
  }
  // Pointer capture retargets the click to the stage, so remember where the
  // press started: only a tap on the empty backdrop closes the viewer.
  stage.addEventListener("click", (e) => { if (e.target === stage && downOnBackdrop && scale === 1) close(); });

  const onKey = (e) => {
    if (e.key === "Escape") { e.stopPropagation(); close(); }
    if (type === "image" && (e.key === "+" || e.key === "=")) zoomBy(1.25);
    if (type === "image" && e.key === "-") zoomBy(0.8);
  };
  document.addEventListener("keydown", onKey, true);
  const release = pushBack(() => close(true));
  let closed = false;
  function close(fromBack) {
    if (closed) return; closed = true;
    document.removeEventListener("keydown", onKey, true);
    if (media.tagName === "VIDEO") media.pause();
    layer.classList.add("out");
    setTimeout(() => { layer.remove(); document.body.classList.remove("has-viewer"); }, 200);
    if (!fromBack) release();
    onClose?.();
  }
  requestAnimationFrame(() => { layer.classList.add("in"); layer.focus({ preventScroll: true }); });
  return { close };
}

/* ------------------------------------------------- button busy state */
export function busy(button, isBusy, label) {
  if (!button) return;
  if (isBusy) {
    button.dataset.label = button.dataset.label || button.innerHTML;
    button.disabled = true;
    button.classList.add("is-busy");
    button.innerHTML = `<span class="spinner" aria-hidden="true"></span>${label ? `<span>${label}</span>` : ""}`;
  } else {
    button.disabled = false;
    button.classList.remove("is-busy");
    if (button.dataset.label) button.innerHTML = button.dataset.label;
    delete button.dataset.label;
  }
}

/* Small helpers for list settings rows */
export function toggleRow({ label, hint, checked, onChange, iconName, id }) {
  const input = h("input.switch-input", { type: "checkbox", checked: !!checked, id, role: "switch" });
  input.addEventListener("change", () => onChange(input.checked, input));
  return h("label.set-row", { for: id },
    iconName ? h("span.set-icon", icon(iconName)) : null,
    h("span.set-copy", h("strong", label), hint ? h("small", hint) : null),
    h("span.switch", input, h("span.switch-track", h("span.switch-thumb"))));
}
export function linkRow({ label, hint, value, onClick, iconName, danger }) {
  return h(`button.set-row.is-link${danger ? ".danger" : ""}`, { type: "button", on: { click: onClick } },
    iconName ? h("span.set-icon", icon(iconName)) : null,
    h("span.set-copy", h("strong", label), hint ? h("small", hint) : null),
    value ? h("span.set-value", value) : null,
    danger ? null : icon("chevron", "set-chevron"));
}
