// Command Center dashboard. All content is inserted as text (never innerHTML) because
// mail subjects/bodies and web page values are untrusted.

const $ = (sel) => document.querySelector(sel);

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (k === "class") node.className = v;
    else node.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) {
    if (c !== null && c !== undefined && c !== false) node.append(c instanceof Node ? c : String(c));
  }
  return node;
}

// The side window (a second window for another screen, desktop.open_side) runs this page at /?view=side: only the tabs
// pinned to it, no native views, no window buttons. Its requests say so (X-CC-View), and the server's window routes
// answer it as if there were no desktop window (security._from_side).
const SIDE = new URLSearchParams(location.search).get("view") === "side";
if (SIDE) document.documentElement.classList.add("cc-side");

async function api(path, body) {
  const opts = body === undefined ? {} : {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-CommandCenter": "1" },
    body: JSON.stringify(body),
  };
  if (SIDE) opts.headers = { ...(opts.headers || {}), "X-CC-View": "side" };
  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || data.detail || res.statusText);
  return data;
}

function when(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
                 : d.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function fill(list, items, emptyText) {
  list.replaceChildren(...(items.length ? items : [el("li", { class: "empty" }, emptyText)]));
}

async function guarded(fn) {
  try { await fn(); } catch (e) { showMessage("Error", e.message); }
}

// Like guarded(), but shows the error inside the open dialog (keeps what the user typed).
async function guardedIn(errBox, fn) {
  errBox.textContent = "";
  try { await fn(); } catch (e) { errBox.textContent = e.message; }
}

const pad2 = (n) => String(n).padStart(2, "0");
// Local time as "YYYY-MM-DDTHH:MM:SS" (what the backend expects: no timezone suffix).
const localIso = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:00`;
const localInput = (d) => localIso(d).slice(0, 16);  // value for <input type="datetime-local">
const roundUp = (d, minutes) => { const ms = minutes * 60000; return new Date(Math.ceil(d.getTime() / ms) * ms); };
const dayTime = (d) => d.toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const duration = (mins) => mins >= 60 ? `${Math.floor(mins / 60)}h${mins % 60 ? " " + (mins % 60) + "m" : ""}` : `${mins}m`;

// Opens a web / Teams link through Windows (one tab stop, works the same in the desktop window and a browser).
function linkButton(url, label, cls = "small") {
  return el("button", { type: "button", class: cls, onclick: () => openExternal(url) }, label);
}

// Join on a Teams meeting (every Join button): with "Join meetings in CC" on (Tools ▾, or the switch on the Meeting
// tab; siteview.calls_on), the meeting opens in the Meeting tab (meeting.js, desktop.MeetingView: camera, microphone
// and screen sharing); from the side window, in the main window's. Otherwise, or if that fails, the Teams app.
const teamsCalls = { available: false, on: false };
async function loadTeamsCalls() {
  try { Object.assign(teamsCalls, await api("/api/teams/calls")); } catch { /* serve mode, server restarting */ }
}
async function setTeamsCalls(on) {
  await guarded(async () => {
    Object.assign(teamsCalls, await api("/api/teams/calls", { on }));
    toast(on ? "Join meetings in CC: on. Join opens the meeting in the Meeting tab, with your camera and microphone."
      : "Join meetings in CC: off. Join opens the Teams app (the Meeting tab's own Join still works).");
  });
}
async function joinMeeting(url) {
  if (teamsCalls.on && (SIDE ? CC.sideDesktop : CC.meetingTab?.available)) {
    try {
      if (SIDE) await api("/api/window/side/chat", { link: url, kind: "meeting" });  // the main window's Meeting tab
      else await CC.meetingTab.join(url);
      return;
    } catch (e) { toast(`Opening it in the Teams app (${e.message})`); }
  }
  openExternal(url);
}
const joinButton = (url, cls = "small primary") => el("button", { type: "button", class: cls, title: "Join the Teams meeting", onclick: () => joinMeeting(url) }, "Join");

// Short, non-blocking confirmation in the corner.
function toast(text) {
  let box = $("#toast");
  if (!box) { box = el("div", { id: "toast", role: "status", "aria-live": "polite" }); document.body.append(box); }
  box.textContent = text;
  box.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => box.classList.remove("show"), 3500);
}

// ---- Undo for quick actions (dismiss, snooze, done, unflag, mark read) ------------------
// A note with Undo for UNDO_MS; Ctrl+Z does the same while it shows (not in a text field, which has its own undo,
// nor behind a dialog). Only the latest action can be undone.
const UNDO_MS = 8000;
let undoPending = null;
function undoable(text, undo) {
  let box = $("#undo-toast");
  if (!box) { box = el("div", { id: "undo-toast", role: "status", "aria-live": "polite" }); document.body.append(box); }
  const me = { undo };
  me.hide = () => { if (undoPending === me) { undoPending = null; box.classList.remove("show"); } };
  undoPending = me;
  box.replaceChildren(el("span", { class: "undo-text" }, text),
    el("button", { type: "button", class: "small alt", title: "Undo (Ctrl+Z)", onclick: () => runUndo(me) }, "Undo"),
    el("button", { type: "button", class: "small subtle", "aria-label": "Dismiss", onclick: me.hide }, "✕"));
  box.classList.add("show");
  clearTimeout(undoable.timer);
  undoable.timer = setTimeout(me.hide, UNDO_MS);
}
async function runUndo(me) {
  if (!me || undoPending !== me) return;
  me.hide();
  await guarded(async () => { await me.undo(); toast("Undone"); loaders.today(); });
}
document.addEventListener("keydown", (e) => {
  if (!undoPending || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "z" || e.repeat) return;
  const a = document.activeElement;
  if (a && a.matches("input, textarea, select, [contenteditable], [contenteditable] *")) return;
  if (modalOpen() || $("#palette").classList.contains("open")) return;
  e.preventDefault();
  runUndo(undoPending);
});

// ---- dialog ------------------------------------------------------------------

function showDialog(...content) {
  $("#dialog").classList.remove("rp-dialog");  // the reply look (replyLook) is set again by the reply dialogs
  $("#dialog").classList.remove("lo-dialog");  // Layout…'s width, set again by layoutDialog
  $("#dialog-body").replaceChildren(...content.flat().filter((c) => c !== null && c !== undefined && c !== false && c !== ""));
  if (!$("#dialog").open) $("#dialog").showModal();
}

// Enter in a dialog text field runs the dialog's main (primary) action. It never "submits" the
// <form method="dialog">: that would press the first button (often Cancel) and lose what was typed.
const NO_ENTER_ACTION = new Set(["checkbox", "radio", "range", "color", "file", "button", "submit", "reset", "image"]);
function primaryFor(node, root) {
  // The closest primary button wins (e.g. the Snooze button next to the custom time), else the dialog's last one.
  for (let n = node.parentElement; n && root.contains(n); n = n.parentElement) {
    const found = [...n.querySelectorAll("button.primary")].filter((b) => !b.disabled && b.offsetParent !== null);
    if (found.length) return found[found.length - 1];
    if (n === root) break;
  }
  return null;
}
$("#dialog").addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || e.isComposing || e.defaultPrevented || e.target.tagName !== "INPUT") return;
  e.preventDefault();
  if (!NO_ENTER_ACTION.has(e.target.type)) primaryFor(e.target, $("#dialog"))?.click();
});

// Something modal is up (a dialog, the restart overlay, the launch splash): global shortcuts stay quiet.
const modalOpen = () => !!document.querySelector("dialog[open], .restart-overlay, .sp-overlay, [aria-modal='true']");

function showMessage(title, text) {
  showDialog(el("h3", {}, title), el("p", {}, text), el("div", { class: "row" }, el("button", {}, "OK")));
}

function confirmDialog(title, text, okLabel = "OK") {
  return new Promise((resolve) => {
    const d = $("#dialog");
    showDialog(el("h3", {}, title), el("p", {}, text),
      el("div", { class: "row" }, el("button", { value: "no" }, "Cancel"),
        el("button", { value: "yes", class: "primary" }, okLabel)));
    d.addEventListener("close", () => resolve(d.returnValue === "yes"), { once: true });
  });
}

// ---- tabs --------------------------------------------------------------------

// Two panes: COMMS (left: messaging and alerts) and WORK (right: Claude, VS Code, tools). Each pane has its
// own active tab and its own nav group in the header. Below SPLIT_MIN_WIDTH (or when Joe picks "Single")
// only one pane is shown at a time and the app behaves like a single tabbed page.

const loaders = {};

// The side window keeps its own layout (tabs, split, splitter) under cc.side.*: both windows share this storage.
const storeKey = (k) => (SIDE && k.startsWith("cc.layout.") ? `cc.side.${k.slice(3)}` : k);
const store = {
  get(k) { try { return localStorage.getItem(storeKey(k)); } catch { return null; } },
  set(k, v) { try { v === null ? localStorage.removeItem(storeKey(k)) : localStorage.setItem(storeKey(k), v); } catch { /* storage blocked */ } },
};
// Side window: the pinned tabs (GET /api/window/side). The main window shows every tab.
const side = { tabs: new Set(), ready: !SIDE };
const tabAllowed = (id) => !SIDE || side.tabs.has(id);

const SPLIT_MIN_WIDTH = 1600;
// The side window splits from a narrower width: Teams | Outlook on a second screen at 150% (1280 px) still fits.
// Laptop fit (shell.css; Joe's call 2026-12-04: "for laptop do only one tab at a time for space, no side by side of comms
// and work"): in a laptop-sized main window (up to 2000 x 1120 CSS px) one pane at a time, as below 1600 px: no Split,
// and Work | Work takes turns. The same media query as shell.css's.
const LAPTOP_FIT = "(max-width: 2000px) and (max-height: 1120px)";
const laptopFit = () => !SIDE && matchMedia(LAPTOP_FIT).matches;
// Panes (Layout…, Joe's call 2026-12-04): Auto (one at a time in Laptop fit, two from 1600 px), One at a time, or Side by
// side (two from 900 px, the laptop too). localStorage cc.layout.panes; the old Split / Single key (cc.layout.mode)
// still means One at a time when it says "single".
const PANE_MODES = {
  auto: ["Auto", "One at a time on a laptop-sized window, side by side on a bigger one"],
  single: ["One at a time", "One tab fills the window; the menu switches between them"],
  split: ["Side by side", "The two sections side by side, the laptop too (from 900 px wide)"],
};
const SPLIT_FORCE_MIN = 900;
const paneMode = () => {
  const m = store.get("cc.layout.panes");
  if (PANE_MODES[m]) return m;
  return store.get("cc.layout.mode") === "single" ? "single" : "auto";
};
const splitMin = () => (SIDE ? 1100 : paneMode() === "split" ? SPLIT_FORCE_MIN : laptopFit() ? Infinity : SPLIT_MIN_WIDTH);
const SPLIT_DEFAULT = 0.44;
const PANE_OF = {
  today: "comms", alerts: "comms", mail: "comms", calendar: "comms", teams: "comms", "pulse-feedback": "comms", personal: "comms", donta: "comms",
  vscode: "work", toolkit: "work", sql: "work", pulse: "comms", websites: "work", screenconnect: "work", meeting: "work", voice: "work",
};
// Pulse (the site) is in COMMS, after Pulse Feedback (Joe's call 2026-12-04: "why is pulse website not on the comms
// side"); Layout… moves any tab.
const TAB_ORDER = { comms: ["today", "alerts", "mail", "calendar", "teams", "pulse-feedback", "pulse", "personal", "donta"], work: ["vscode", "toolkit", "sql", "websites", "screenconnect", "meeting", "voice"] };
const TAB_ID = /^[a-z0-9_-]{1,40}$/i;
// Layout… (Joe's call 2026-12-04: "allow user to select single or split screen, then select which tab section is on
// each, comms and work, or two of each. make it as customizable as possible"): which section (pane) each tab is in, the
// tabs' order, tabs hidden from the menu (Ctrl+K still opens them) and the two sections' names. Main window only (the
// side window has its own LEFT | RIGHT placing); per viewer, localStorage cc.layout.custom.
const DEFAULT_NAMES = { comms: "COMMS", work: "WORK" };
const custom = (() => {
  let c = {};
  try { c = JSON.parse(localStorage.getItem("cc.layout.custom") || "{}") || {}; } catch { /* storage blocked or bad */ }
  const panes = {}, names = {};
  if (c.panes && typeof c.panes === "object") for (const [id, v] of Object.entries(c.panes)) if (TAB_ID.test(id) && (v === "comms" || v === "work")) panes[id] = v;
  if (c.names && typeof c.names === "object") for (const k of ["comms", "work"]) if (typeof c.names[k] === "string" && c.names[k].trim()) names[k] = c.names[k].trim().slice(0, 16);
  const list = (a) => (Array.isArray(a) ? a.filter((id) => typeof id === "string" && TAB_ID.test(id)).slice(0, 100) : []);
  return { panes, order: list(c.order), hidden: list(c.hidden), names };
})();
const saveCustom = () => {
  const empty = !Object.keys(custom.panes).length && !custom.order.length && !custom.hidden.length && !Object.keys(custom.names).length;
  try { empty ? localStorage.removeItem("cc.layout.custom") : localStorage.setItem("cc.layout.custom", JSON.stringify(custom)); } catch { /* storage blocked */ }
};
const sectionName = (pane) => (!SIDE && custom.names[pane]) || DEFAULT_NAMES[pane];
// The rail's tab icons (shell.css; Joe's call 2026-11-30, Pulse's rail): simple 24 px line drawings, built as SVG
// elements (never markup). A tab without one gets a plain square.
const NAV_ICONS = {
  today: ["M3 3h7v9H3z", "M14 3h7v5h-7z", "M14 12h7v9h-7z", "M3 16h7v5H3z"],
  alerts: ["M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9", "M10.3 21a1.94 1.94 0 0 0 3.4 0"],
  mail: ["M3 5h18v14H3z", "m3 7 9 6 9-6"],
  outlook: ["M3 5h18v14H3z", "m3 7 9 6 9-6"],
  calendar: ["M3 5h18v16H3z", "M16 3v4", "M8 3v4", "M3 11h18"],
  teams: ["M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"],
  "pulse-feedback": ["M22 12h-6l-2 3h-4l-2-3H2", "M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"],
  // an alarm clock (Joe's call 2026-12-05: the person outline read as the Profile avatar; Alerts already has the bell)
  personal: ["M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16z", "M12 9v4l2 2", "M5 3 2 6", "m22 6-3-3", "M6.38 18.7 4 21", "M17.64 18.67 20 21"],
  donta: ["M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z", "M19 17l.7 1.8 1.8.7-1.8.7L19 22l-.7-1.8-1.8-.7 1.8-.7z"],
  vscode: ["m16 18 6-6-6-6", "m8 6-6 6 6 6"],
  toolkit: ["M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"],
  sql: ["M12 8c4.97 0 9-1.34 9-3s-4.03-3-9-3-9 1.34-9 3 4.03 3 9 3z", "M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5", "M3 12c0 1.66 4 3 9 3s9-1.34 9-3"],
  pulse: ["M22 12h-4l-3 9L9 3l-3 9H2"],
  websites: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z", "M2 12h20", "M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"],
  screenconnect: ["M2 4h20v13H2z", "M8 21h8", "M12 17v4"],
  meeting: ["m22 8-6 4 6 4V8z", "M2 6h14v12H2z"],
  voice: ["M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z", "M19 10v2a7 7 0 0 1-14 0v-2", "M12 19v3"],
};
// A tab button in the rail: its icon first and its words in .nav-text (hidden when the rail keeps only icons, so the
// label goes in the tooltip). Badges and anything modules add stay as they are.
function railIcon(btn) {
  if (btn.querySelector(":scope > .nav-ico")) return;
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", "nav-ico");
  svg.setAttribute("aria-hidden", "true");
  for (const d of NAV_ICONS[btn.dataset.tab] || ["M5 5h14v14H5z"]) {
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  for (const n of [...btn.childNodes]) {
    if (n.nodeType === Node.TEXT_NODE && n.textContent.trim()) n.replaceWith(el("span", { class: "nav-text" }, n.textContent.trim()));
  }
  btn.prepend(svg);
  if (!btn.title && btn.dataset.label) btn.title = btn.dataset.label;
}
// The work apps' own icons (appicons.py; Joe's call 2026-12-03, "their own icons"): each is loaded once, and only if it
// loads does CSS (shell.css "app icons") put it in place of the rail's line icon and at the start of its dock bar
// ([data-app]). One not there yet (ScreenConnect's comes from its first docked session) is tried again every 10 min.
const APP_ICONS = ["vscode", "ssms", "outlook", "screenconnect", "teams", "pulse"];
function loadAppIcons() {
  const root = document.documentElement;
  for (const name of APP_ICONS) {
    if (root.classList.contains(`has-app-${name}`)) continue;
    const url = window.CC_APPICONS?.[name] || `/api/appicons/${name}.png`;
    const img = new Image();
    img.onload = () => { root.style.setProperty(`--app-${name}`, `url("${url}")`); root.classList.add(`has-app-${name}`); };
    img.src = url;
  }
}
loadAppIcons();
setInterval(loadAppIcons, 600000);

// "projects" was the terminal Claude tab; Claude now lives in the VS Code tab.
const pickTab = (v, d) => (v === "projects" ? "vscode" : typeof v === "string" && TAB_ID.test(v) ? v : d);

// Work | Work layout (was "focus layout", Pulse | VS Code only; any two WORK tabs since 2026-11-06, Joe's call): two
// WORK tabs side by side, Pulse | VS Code by default; the header (nav, badges, status, clock) stays as it is. While
// it's on, the left tab (`moved`) and its nav button move to COMMS, so the other tabs still work: COMMS tabs replace
// it on the left, WORK tabs replace the right one. VS Code never moves (moving its iframe would reload it in serve
// mode): with VS Code picked for the left, the other tab moves and the panes swap places on screen (`swap`, CSS
// order only). ⇄ Swap sides does the same for any pair. It needs two panes; in a narrow window it falls back to one
// pane at a time, the moved tab under COMMS. Stored in localStorage cc.layout.focus {on, prev, moved, swap}.
const FOCUS_LEFT = "websites", FOCUS_RIGHT = "vscode", PINNED_TAB = "vscode";  // Pulse is in COMMS since 2026-12-04
const FOCUS_SPLIT_DEFAULT = 0.5;

const layout = (() => {
  let saved = {}, focus = null;
  try { saved = JSON.parse(store.get("cc.layout.tabs") || "{}") || {}; } catch { saved = {}; }
  try { focus = JSON.parse(store.get("cc.layout.focus") || "null"); } catch { focus = null; }
  const prev = focus && focus.on === true && focus.prev && typeof focus.prev === "object" ? focus.prev : null;
  let pair = {};
  try { pair = JSON.parse(store.get("cc.layout.pair") || "{}") || {}; } catch { pair = {}; }
  return {
    split: false,
    active: { comms: pickTab(saved.comms, "today"), work: pickTab(saved.work, "vscode") },
    shown: saved.shown === "work" ? "work" : "comms",   // the pane shown in single mode
    // {prev: {comms, work, shown}, moved, swap}: on, with the tabs to go back to when it's turned off
    focus: focus && focus.on === true ? {
      prev: { comms: pickTab(prev?.comms, "today"), work: pickTab(prev?.work, "vscode"), shown: prev?.shown === "work" ? "work" : "comms" },
      moved: pickTab(focus.moved, FOCUS_LEFT), swap: focus.swap === true } : null,
    // the last pair picked, for the next time it's turned on: {left, right}
    pair: { left: pickTab(pair.left, FOCUS_LEFT), right: pickTab(pair.right, FOCUS_RIGHT) },
    visible: new Set(),
    ready: false,
  };
})();

// WORK full screen (Joe's call 2026-12-03: "allow a work section to take up an entire screen where comms can be on the
// secondary screen"): the main window shows only WORK (one pane, or Work | Work), and the COMMS tabs are pinned to the
// side window on the other screen (Teams and Outlook whole). The side window's pins from before are put back when it's
// turned off. It applies only while the side window is on show: with one screen left (it closes, still wanted) the main
// window is as before until the second screen is back. Closing the side window yourself turns it off. Opening a COMMS
// tab here (Ctrl+K, a link) still shows it, until a WORK tab is picked. localStorage cc.layout.workScreen {on, prev}.
const WS_SIDE_TABS = ["today", "alerts", "outlook", "calendar", "teams", "pulse-feedback", "pulse", "personal"];
const ws = {
  cur: (() => { try { const v = JSON.parse(store.get("cc.layout.workScreen") || "null"); return v && v.on === true ? v : null; } catch { return null; } })(),
  sideShown: false,  // the side window is open now (loadSide)
  peek: false,       // a COMMS tab opened here while it's on
};
const workScreenOn = () => !SIDE && !!ws.cur && ws.sideShown;
const saveWorkScreen = () => store.set("cc.layout.workScreen", ws.cur ? JSON.stringify(ws.cur) : null);

const navButton = (id) => document.querySelector(`.nav-group button[data-tab="${CSS.escape(id)}"]`);
const paneOf = (id) => navButton(id)?.closest(".nav-group")?.dataset.pane || PANE_OF[id] || null;
const tabsIn = (pane) => [...document.querySelectorAll(`#pane-${pane} .pane-body > section.tab`)].map((s) => s.id.slice(4)).filter(tabAllowed);

function saveLayoutTabs() {
  store.set("cc.layout.tabs", JSON.stringify({ comms: layout.active.comms, work: layout.active.work, shown: layout.shown }));
}

// A tab's own group (where it goes back to): known ids by PANE_OF, module tabs by what they registered with.
const homeOf = (id) => (!SIDE && custom.panes[id]) || PANE_OF[id] || $(`#tab-${id}`)?.dataset.home || "work";
const labelOf = (id) => navButton(id)?.dataset.label || id;
// Every WORK tab there is, in WORK order (the moved one included, wherever it is now).
function workTabs() {
  const ids = [...document.querySelectorAll("#workspace .pane-body > section.tab")].map((s) => s.id.slice(4))
    .filter((id) => homeOf(id) === "work" && navButton(id) && tabAllowed(id));
  const rank = (id) => { const i = TAB_ORDER.work.indexOf(id); return i < 0 ? 99 : i; };
  return ids.sort((a, b) => rank(a) - rank(b));
}
// Work | Work is there once two WORK tabs are registered; the moved tab must still exist.
const focusReady = () => !SIDE && workTabs().length >= 2;
const focusOn = () => !!layout.focus && focusReady() && workTabs().includes(layout.focus.moved);
// The tab shown on the left / right just now, as Joe sees them (COMMS pane is the left one unless swapped).
function focusSides() {
  const swap = !!layout.focus?.swap;
  return swap ? { left: layout.active.work, right: layout.active.comms } : { left: layout.active.comms, right: layout.active.work };
}

// Split / Single: not in a narrow window, nor in the focus layout (always two panes), nor in a side window pinned to
// one group only.
const bothPanes = () => !!(tabsIn("comms").length && tabsIn("work").length);
const splitToggleHidden = () => window.innerWidth < (SIDE ? splitMin() : SPLIT_FORCE_MIN) || focusOn() || workScreenOn() || !bothPanes();
function wantSplit() {
  if (!bothPanes()) return false;  // every tab in one section (Layout…, or the side window's pins): one pane
  if (workScreenOn() && !focusOn()) return false;  // WORK full screen: one pane (Work | Work keeps its two)
  return window.innerWidth >= splitMin() && (focusOn() || paneMode() !== "single");
}

// Puts every tab (section + nav button) in its section, in order (Layout…: custom.panes / custom.order, else COMMS
// then WORK as built), with Work | Work's moved tab in the left one; hides the tabs Layout… hides (the open one still
// shows) and names the sections. A section is only moved when it changes place, so nothing reloads for nothing (web
// VS Code's frame reloads when its tab changes section). (Not in the side window: placeSideTabs places its tabs.)
const DEFAULT_ORDER = [...TAB_ORDER.comms, ...TAB_ORDER.work];
const tabOrderRank = (id) => {
  const i = custom.order.indexOf(id);
  if (i >= 0) return i;
  const d = DEFAULT_ORDER.indexOf(id);
  return 1000 + (d < 0 ? 500 : d);
};
const allTabIds = () => [...document.querySelectorAll("#workspace .pane-body > section.tab")].map((sec) => sec.id.slice(4)).filter((id) => navButton(id));
function placeTabs() {
  if (SIDE) return;
  const moved = focusOn() ? layout.focus.moved : null;
  const ids = allTabIds().sort((a, b) => tabOrderRank(a) - tabOrderRank(b));
  for (const pane of ["comms", "work"]) {
    const want = ids.filter((id) => (id === moved ? "comms" : homeOf(id)) === pane);
    const body = $(`#pane-${pane}-body`), nav = $(`#nav-${pane}`);
    for (const id of want) { const sec = $(`#tab-${id}`); if (sec.parentElement !== body) body.append(sec); }
    const have = [...nav.querySelectorAll(":scope > button[data-tab]")].map((b) => b.dataset.tab);
    if (have.join() !== want.join()) for (const id of want) nav.append(navButton(id));
    const label = nav.querySelector(".nav-label");
    if (label && label.textContent !== sectionName(pane)) label.textContent = sectionName(pane);
  }
  for (const b of document.querySelectorAll(".nav-group button[data-tab]")) {
    b.classList.toggle("user-off", custom.hidden.includes(b.dataset.tab) && !b.classList.contains("active"));
  }
}

const saveFocus = () => store.set("cc.layout.focus", layout.focus
  ? JSON.stringify({ on: true, prev: layout.focus.prev, moved: layout.focus.moved, swap: !!layout.focus.swap }) : null);
function savePair(left, right) {
  layout.pair = { left, right };
  store.set("cc.layout.pair", JSON.stringify(layout.pair));
}

// On with a pair ({left, right}: WORK tab ids; the last pair by default), or off. While on, a new pair just
// re-arranges the two sides.
function setFocusLayout(on, pair = layout.pair) {
  if (on && !focusReady()) return;
  if (!on && !layout.focus) return;
  if (on) {
    const tabs = workTabs();
    let { left, right } = pair || {};
    if (!tabs.includes(left)) left = tabs.includes(FOCUS_LEFT) ? FOCUS_LEFT : tabs[0];
    if (!tabs.includes(right) || right === left) right = tabs.includes(FOCUS_RIGHT) && left !== FOCUS_RIGHT ? FOCUS_RIGHT : tabs.find((t) => t !== left);
    const swap = left === PINNED_TAB;  // VS Code stays in WORK: the other tab moves, and the panes swap places
    const moved = swap ? right : left;
    if (!layout.focus) layout.focus = { prev: { comms: layout.active.comms, work: layout.active.work, shown: layout.shown } };
    Object.assign(layout.focus, { moved, swap });
    Object.assign(layout.active, { comms: moved, work: swap ? left : right });
    layout.shown = "comms";
    savePair(left, right);
  } else {
    const prev = layout.focus.prev;
    layout.focus = null;
    // The left goes back to the COMMS tab it had before (a WORK tab there goes home); the right keeps what it shows.
    if (homeOf(layout.active.comms) !== "comms") layout.active.comms = homeOf(prev.comms) === "comms" ? prev.comms : "today";
    layout.shown = prev.shown;
  }
  saveFocus();
  saveLayoutTabs();
  splitFrac = savedSplit();
  runLoaders(applyLayout());
}

// ⇄ Swap sides: the two panes change places on screen (CSS order only: nothing reloads).
function swapSides() {
  if (!focusOn()) return;
  layout.focus.swap = !layout.focus.swap;
  saveFocus();
  splitFrac = 1 - splitFrac;  // each tab keeps its width
  store.set(splitKey(), splitFrac.toFixed(4));
  runLoaders(applyLayout());
}

// Pick the two tabs (Tools ▾, Ctrl+K).
function workPairDialog() {
  const tabs = workTabs();
  if (tabs.length < 2) return;
  const cur = focusOn() ? focusSides() : layout.pair;
  const pick = (v, label) => el("select", { "aria-label": label },
    tabs.map((id) => el("option", { value: id, selected: id === v }, labelOf(id))));
  const left = pick(tabs.includes(cur.left) ? cur.left : tabs[0], "Left tab");
  const right = pick(tabs.includes(cur.right) && cur.right !== left.value ? cur.right : tabs.find((t) => t !== left.value), "Right tab");
  const err = el("div", { class: "err", role: "alert" });
  const narrow = window.innerWidth < splitMin();
  const go = () => {
    if (left.value === right.value) { err.textContent = "Pick two different tabs."; return; }
    $("#dialog").close();
    setFocusLayout(true, { left: left.value, right: right.value });
  };
  showDialog(el("h3", {}, "Work | Work"),
    el("p", { class: "muted" }, "Two WORK tabs side by side. The header stays as it is: a COMMS tab you open shows on the left, in place of the left tab, and another WORK tab replaces the right one."),
    narrow ? el("p", { class: "muted" }, laptopFit() ? "On a laptop-sized window they take turns, one at a time." : "This window is too narrow for both: they take turns until it's wider.") : null,
    el("div", { class: "ww-pick" },
      el("label", {}, el("span", { class: "field-label" }, "Left"), left),
      el("button", { type: "button", class: "small subtle", title: "Swap left and right", "aria-label": "Swap left and right",
        onclick: () => { const l = left.value; left.value = right.value; right.value = l; } }, "⇄"),
      el("label", {}, el("span", { class: "field-label" }, "Right"), right)),
    err,
    el("div", { class: "row" },
      focusOn() ? el("button", { type: "button", class: "subtle", onclick: () => { $("#dialog").close(); setFocusLayout(false); } }, "Leave Work | Work") : null,
      el("span", { class: "spacer" }),
      el("button", { value: "cancel", class: "subtle" }, "Cancel"),
      el("button", { type: "button", class: "primary", onclick: go }, "Show side by side")));
  left.focus();
}

function renderFocusButton() {
  const b = $("#focus-layout");
  if (!b) return;
  const on = focusOn(), narrow = window.innerWidth < splitMin();
  const s = on ? focusSides() : layout.pair;
  b.hidden = !focusReady();
  b.setAttribute("aria-pressed", String(on));
  b.textContent = "⧉ Work | Work";
  b.title = on ? `Work | Work: ${labelOf(s.left)} left, ${labelOf(s.right)} right${narrow ? (laptopFit() ? " (laptop-sized window: one pane at a time)" : " (window too narrow for both: one pane at a time)") : ""}. Click to go back.`
    : `Work | Work: ${labelOf(s.left)} and ${labelOf(s.right)} side by side; the header and alerts stay`;
}

// Side window, split in two (Joe's call 2026-11-04): its two panes are LEFT and RIGHT, and any pinned tab can sit in
// either, whatever its group in the main window. By default Outlook, Mail and Calendar are on the right and the rest
// (Teams first) on the left, so Teams | Outlook (or Teams | Mail) side by side as soon as both are pinned; ⇄ Flip swaps
// every tab to the other side. Since 2026-12-10 (Joe: "allow from the tools set to set the side screen up how ever the
// user wants. comms and work or comms and comms") the sides are kept on the server (kv window:side panes, set by Tools >
// Side screen… or Flip, from either window); a side chosen before only in this viewer (localStorage
// cc.side.layout.sidePanes) still counts until then.
const SIDE_RIGHT = new Set(["outlook", "mail", "calendar"]);
const sidePanes = (() => { try { return JSON.parse(store.get("cc.layout.sidePanes") || "{}") || {}; } catch { return {}; } })();
let sideServerPanes = {};  // {tab: "left" | "right"} from /api/window/side
const sideSideOf = (id) => sideServerPanes[id] || (sidePanes[id] === "work" ? "right" : sidePanes[id] === "comms" ? "left" : SIDE_RIGHT.has(id) ? "right" : "left");
const sidePaneOf = (id) => (sideSideOf(id) === "right" ? "work" : "comms");
function placeSideTabs() {
  for (const sec of document.querySelectorAll("#workspace .pane-body > section.tab")) {
    const id = sec.id.slice(4), pane = sidePaneOf(id), btn = navButton(id);
    const body = $(`#pane-${pane}-body`), nav = $(`#nav-${pane}`);
    if (sec.parentElement !== body) body.append(sec);
    if (btn && btn.parentElement !== nav) nav.append(btn);
  }
}
function flipSides() {
  const panes = {};
  for (const sec of document.querySelectorAll("#workspace .pane-body > section.tab")) {
    const id = sec.id.slice(4);
    if (sideInfo?.pinnable?.includes(id)) panes[id] = sideSideOf(id) === "left" ? "right" : "left";
  }
  sideServerPanes = panes;
  store.set("cc.layout.sidePanes", null);
  api("/api/window/side", { panes }).catch(() => {});
  Object.assign(layout.active, { comms: layout.active.work, work: layout.active.comms });
  layout.shown = layout.shown === "comms" ? "work" : "comms";
  saveLayoutTabs();
  runLoaders(applyLayout());
}

// Puts the classes in line with the layout state. Returns the tabs that just became visible.
function applyLayout() {
  if (SIDE) placeSideTabs();
  placeTabs();
  const wsOn = workScreenOn();
  if (!wsOn) ws.peek = false;
  if (wsOn && !focusOn() && !ws.peek) layout.shown = "work";
  layout.split = wantSplit();
  const main = $("#workspace");
  main.classList.toggle("ws-split", layout.split);
  main.classList.toggle("ws-single", !layout.split);
  main.classList.toggle("ws-focus", focusOn());
  main.classList.toggle("ws-swap", focusOn() && !!layout.focus.swap);
  document.body.classList.toggle("split-view", layout.split);
  const nowVisible = new Set();
  {  // side window: only the pinned tabs' buttons; either window: a section with no tabs (Layout…) never shows
    if (SIDE) document.querySelectorAll(".nav-group button[data-tab]").forEach((b) => b.classList.toggle("side-off", !tabAllowed(b.dataset.tab)));
    document.querySelectorAll(".nav-group").forEach((g) => g.classList.toggle("side-off", !tabsIn(g.dataset.pane).length));
    if (!tabsIn(layout.shown).length && tabsIn(layout.shown === "comms" ? "work" : "comms").length) layout.shown = layout.shown === "comms" ? "work" : "comms";
  }
  for (const pane of ["comms", "work"]) {
    const ids = tabsIn(pane);
    if (!ids.includes(layout.active[pane])) layout.active[pane] = ids[0] || layout.active[pane];
    const show = (layout.split || layout.shown === pane) && ids.length > 0;
    $(`#pane-${pane}`).classList.toggle("shown", show);
    const every = [...document.querySelectorAll(`#pane-${pane} .pane-body > section.tab`)].map((s) => s.id.slice(4));
    for (const id of every) {  // every tab, so one not pinned to the side window never stays active
      const on = show && id === layout.active[pane] && ids.includes(id);
      $(`#tab-${id}`).classList.toggle("active", on);
      navButton(id)?.classList.toggle("active", on);
      navButton(id)?.setAttribute("aria-current", on ? "page" : "false");
      if (on) nowVisible.add(id);
    }
  }
  if (!SIDE) for (const b of document.querySelectorAll(".nav-group button[data-tab]")) b.classList.toggle("user-off", custom.hidden.includes(b.dataset.tab) && !b.classList.contains("active"));
  const fresh = [...nowVisible].filter((id) => !layout.visible.has(id));
  layout.visible = nowVisible;
  renderWorkScreenRail(wsOn);
  const toggle = $("#layout-toggle");
  toggle.hidden = splitToggleHidden();
  toggle.textContent = layout.split ? "◧ Split" : "▭ Single";
  toggle.setAttribute("aria-pressed", String(layout.split));
  toggle.title = layout.split ? `Two panes: ${sectionName("comms")} left, ${sectionName("work")} right. Click for one at a time.` : `One pane at a time. Click to show ${sectionName("comms")} and ${sectionName("work")} side by side.`;
  renderFocusButton();
  if (focusOn()) {  // remembered for the next time: the two WORK tabs on show now
    const s = focusSides();
    if (homeOf(s.left) === "work" && homeOf(s.right) === "work" && s.left !== s.right
        && (s.left !== layout.pair.left || s.right !== layout.pair.right)) savePair(s.left, s.right);
  }
  if (layout.split) applySplit();
  navPill();
  document.dispatchEvent(new CustomEvent("cc:layout", { detail: { split: layout.split, focus: focusOn() } }));
  return fresh;
}

// The active tab's pill (style.css .nav-group::before) slides under the active button of each nav group.
function navPill() {
  const collapsed = document.querySelector("header").classList.contains("nav-collapsed");
  document.querySelectorAll(".nav-group").forEach((g) => {
    const b = collapsed ? null : g.querySelector("button[data-tab].active");
    const was = g.classList.contains("pill-on");
    g.classList.toggle("pill-on", !!b);
    if (!b) { g.classList.remove("pill-anim"); return; }
    g.style.setProperty("--pill-x", `${b.offsetLeft}px`);
    g.style.setProperty("--pill-w", `${b.offsetWidth}px`);
    if (was) g.classList.add("pill-anim");  // the first placement doesn't slide in from the edge
  });
  navDrops();
}

// In a header too tight for the tab strips (fitHeader: .nav-collapsed) each group is one dropdown: its open tab and
// its badges on the button, the tabs in the menu. The strip's buttons stay in the page, hidden (style.css): they're
// still what everything else moves, counts and marks active.
const tabBadges = (b) => [...b.querySelectorAll(".badge:not([hidden])")].map((n) => {
  const c = n.cloneNode(true);
  c.removeAttribute("id");
  return c;
});
const navDropItems = (group) => [...group.querySelectorAll("button[data-tab]")].filter((b) => tabAllowed(b.dataset.tab) && !b.classList.contains("user-off")).map((b) => el("button", {
  type: "button", role: "menuitemradio", "aria-checked": String(b.classList.contains("active")), onclick: () => openTab(b.dataset.tab),
}, b.dataset.label || b.textContent.trim(), tabBadges(b)));
const navDropButtons = ["comms", "work"].map((pane) => {
  const group = $(`#nav-${pane}`);
  const btn = menuButton("", `${pane.toUpperCase()} tabs`, () => navDropItems(group), "nav-drop", "left");
  group.querySelector(".nav-label").after(btn);
  return { pane, group, btn };
});
document.querySelectorAll(".nav-group button[data-tab]").forEach(railIcon);

// ---- Where the menu goes (Joe's calls 2026-12-01: "split the menu left and right, left being comms and right being
// work, but give ability to combine them on either the left or right", then "Left, Right, Center, Split left and
// Right"): Left or Right, one rail (COMMS over WORK) at that edge; Center, that rail down the middle between the COMMS
// and WORK panes (it's a column of the split workspace, beside the splitter; with one pane on show it's on the left);
// Split (the default), COMMS in the rail on the left and WORK in a second rail on the right. The ⇆ button at the foot
// of a rail, Tools ▾ and Ctrl+K pick it; kept per viewer (localStorage cc.layout.rails). The side window keeps one
// rail on the left. #nav-work and #rail themselves move (not copies), so the buttons keep their listeners and badges.
const RAIL_MODES = {
  left: ["Left", "COMMS over WORK in one menu at the left edge"],
  right: ["Right", "COMMS over WORK in one menu at the right edge"],
  center: ["Center", "COMMS over WORK in one menu between the two panes (with one pane on show: at the left edge)"],
  split: ["Split: COMMS left · WORK right", "COMMS in a menu at the left edge, WORK in one at the right edge"],
};
const railMode = () => { const m = store.get("cc.layout.rails"); return SIDE ? "left" : RAIL_MODES[m] ? m : "split"; };
function applyRails() {
  const mode = railMode();
  const shown = mode === "center" ? (layout.split ? "center" : "left") : mode;  // Center needs two panes
  const split = shown === "split";
  const home = split ? $("#rail-2 .navs") : $("#rail .navs");
  if ($("#nav-work").parentElement !== home) home.append($("#nav-work"));
  $("#rail-2").hidden = !split;
  const rail = $("#rail");
  if (shown === "center") { if (rail.parentElement !== $("#workspace")) $("#splitter").after(rail); }
  else if (rail.parentElement !== document.body) $("body > header").before(rail);
  document.documentElement.dataset.rails = shown;
  // The menu folded to its icons and opening while the pointer is on it (Joe's call 2026-12-10), unless Layout… >
  // Menu labels says Always; not in Center (the menu is a column of the workspace there, not over it).
  const fold = railLabels() === "hover" && shown !== "center";
  if (!fold) document.querySelectorAll(".rail.rail-open").forEach((r) => r.classList.remove("rail-open"));
  document.documentElement.toggleAttribute("data-rail-hover", fold);
}
const RAIL_LABELS = { hover: ["On hover", "The menu shows its icons; it opens with the names while the pointer is on it"], always: ["Always", "The menu always shows the tabs' names"] };
const railLabels = () => (store.get("cc.layout.railLabels") === "always" ? "always" : "hover");
function setRailLabels(mode) {
  store.set("cc.layout.railLabels", mode === "always" ? "always" : null);
  applyRails();
  window.dispatchEvent(new Event("resize"));
}
// Opening and closing the folded menu: a short wait on the way in (the pointer passing over it on its way to a pane
// doesn't open it) and out; the keyboard opens it too (Tab into it). A tab picked closes it.
for (const rail of document.querySelectorAll(".rail")) {
  let timer = 0;
  const set = (open, wait) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (open && !document.documentElement.hasAttribute("data-rail-hover")) return;
      if (!open && (rail.matches(":hover") || rail.querySelector(":focus-visible") || rail.querySelector("[aria-expanded=true]"))) return;
      rail.classList.toggle("rail-open", open);
    }, wait);
  };
  rail.addEventListener("mouseenter", () => set(true, 140));
  rail.addEventListener("mouseleave", () => set(false, 260));
  rail.addEventListener("focusin", () => { if (rail.querySelector(":focus-visible")) set(true, 0); });
  rail.addEventListener("focusout", (e) => { if (!rail.contains(e.relatedTarget)) set(false, 0); });
  rail.addEventListener("click", (e) => {
    if (e.target.closest("button[data-tab], .ws-comms")) { clearTimeout(timer); rail.classList.remove("rail-open"); }
  });
}
document.addEventListener("cc:layout", () => { if (railMode() === "center") applyRails(); });  // one pane or two
function setRails(mode) {
  if (!RAIL_MODES[mode] || SIDE) return;
  store.set("cc.layout.rails", mode === "split" ? null : mode);
  applyRails();
  window.dispatchEvent(new Event("resize"));  // the panes changed width: the split, the splitter and native views follow
}
const railItems = (prefix = "") => Object.entries(RAIL_MODES).map(([mode, [label, hint]]) => el("button", {
  type: "button", role: "menuitemradio", "aria-checked": String(mode === railMode()), title: hint, onclick: () => setRails(mode) }, prefix + label));
applyRails();
if (!SIDE) {
  for (const foot of document.querySelectorAll(".rail .rail-foot")) {
    const b = menuButton("", "Layout: the menu's place, panes, which tabs go where", () => [...railItems(),
      el("button", { type: "button", role: "menuitem", onclick: () => layoutDialog() }, "▦ Customize layout…")], "rail-layout subtle", "left");
    const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("class", "nav-ico");
    svg.setAttribute("aria-hidden", "true");
    for (const d of ["M3 4.5h18v15H3z", "M8.5 4.5v15", "M15.5 4.5v15"]) {
      const path = document.createElementNS(NS, "path");
      path.setAttribute("d", d);
      svg.append(path);
    }
    b.append(svg);
    foot.append(b);
  }
}
function navDrops() {
  for (const { pane, group, btn } of navDropButtons) {
    const on = group.querySelector("button[data-tab].active");
    const tab = on || navButton(layout.active[pane]);  // a pane not on show: the tab it would open
    const label = tab?.dataset.label || "";
    const badges = [...group.querySelectorAll("button[data-tab]")].flatMap(tabBadges);
    btn.classList.toggle("active", !!on);
    const key = JSON.stringify([label, badges.map((b) => [b.className, b.textContent, b.title])]);
    if (btn.dataset.key === key) continue;
    btn.dataset.key = key;
    btn.setAttribute("aria-label", `${pane.toUpperCase()} tabs: ${label}`);
    btn.replaceChildren(label, ...badges, el("span", { class: "nav-drop-caret", "aria-hidden": "true" }, "▾"));
  }
}

// WORK full screen: COMMS's own tabs leave the rail (one opened here anyway stays while it shows), and one line in
// their place brings the side window forward.
function renderWorkScreenRail(on) {
  document.body.classList.toggle("work-screen", on);
  for (const b of document.querySelectorAll(".nav-group button[data-tab]")) {
    b.classList.toggle("ws-away", on && homeOf(b.dataset.tab) === "comms" && WS_SIDE_TABS.includes(b.dataset.tab === "mail" ? "outlook" : b.dataset.tab) && !b.classList.contains("active"));
  }
  let link = $("#ws-comms");
  if (!on) { if (link) link.hidden = true; return; }
  if (!link) {
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("class", "nav-ico");
    svg.setAttribute("aria-hidden", "true");
    for (const d of ["M14 3h7v7", "M10 14 21 3", "M19 14v6H4V5h6"]) {
      const path = document.createElementNS(NS, "path");
      path.setAttribute("d", d);
      svg.append(path);
    }
    link = el("button", { id: "ws-comms", type: "button", class: "ws-comms", title: "COMMS is on the side window: bring it forward",
      onclick: () => setSideOpen(true) }, svg, el("span", { class: "nav-text" }, "On the side screen"));
    $("#nav-comms .nav-label").after(link);
  }
  link.hidden = false;
}

function runLoaders(ids) { for (const id of ids) loaders[id]?.(); }

function openTab(name) {
  const pane = paneOf(name);
  if (!pane || !$(`#tab-${name}`)) return;
  if (!tabAllowed(name)) {  // side window: not pinned here
    toast(`${navButton(name)?.dataset.label || name} isn't pinned to this window: 📌 Pin adds it, or use the main window`);
    return;
  }
  layout.active[pane] = name;
  layout.shown = pane;
  if (!SIDE) ws.peek = workScreenOn() && pane === "comms" && !focusOn();
  saveLayoutTabs();
  const fresh = applyLayout();
  runLoaders(new Set([name, ...fresh]));  // the clicked tab always reloads, as before
}

for (const navs of document.querySelectorAll(".navs")) {  // the rail's and, with the menus split, the right one's
  navs.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-tab]");
    if (b) openTab(b.dataset.tab);
  });
}

$("#layout-toggle").addEventListener("click", () => {
  store.set("cc.layout.panes", layout.split ? "single" : "split");
  runLoaders(applyLayout());
});

// Focus layout button, next to Split/Single (its state is drawn by renderFocusButton).
$("#layout-toggle").after(el("button", {
  id: "focus-layout", class: "layout-toggle focus-layout small subtle", type: "button", hidden: true, "aria-pressed": "false",
  onclick: () => setFocusLayout(!focusOn()),
}, "⧉ Work | Work"));

window.addEventListener("resize", () => {
  if (!layout.ready) return;
  if (wantSplit() !== layout.split || $("#layout-toggle").hidden !== splitToggleHidden()) runLoaders(applyLayout());
  else if (layout.split) applySplit();
});

// The header is always one row (Joe's call 2026-11-04). Each step is tried until the tabs fit, and the last one is kept
// whatever happens. The tabs fold into the COMMS / WORK dropdowns last (Joe's call 2026-11-04: show the tabs whenever
// they fit): first the labels on the right go ("Search", "Snip"), then the logo's words, then the tabs sit closer
// (hdr-snug), then the next meeting shows only its time (hdr-min); only then the dropdowns, which give the room back to
// all of that and take it away again in the same order; last the next meeting hides (hdr-none), and past that the
// dropdowns scroll sideways.
const COLLAPSED = ["nav-collapsed", "hdr-tight", "hdr-compact"];
const HEADER_STEPS = [[], ["hdr-tight"], ["hdr-tight", "hdr-compact"], ["hdr-tight", "hdr-compact", "hdr-snug"],
  ["hdr-tight", "hdr-compact", "hdr-snug", "hdr-min"],
  ["nav-collapsed"], ["nav-collapsed", "hdr-tight"], COLLAPSED, [...COLLAPSED, "hdr-min"], [...COLLAPSED, "hdr-min", "hdr-none"]];
let headerFrame = 0;
function fitHeader() {
  cancelAnimationFrame(headerFrame);
  headerFrame = requestAnimationFrame(() => {
    const h = document.querySelector("header");
    // With the rail (shell.css) the tabs aren't in the header: the steps only make the strip itself fit.
    const n = document.querySelector(".rail") ? h : document.querySelector(".navs");
    for (const step of HEADER_STEPS) {
      if (n === h && step.includes("nav-collapsed")) continue;
      h.classList.remove("hdr-tight", "hdr-compact", "hdr-snug", "nav-collapsed", "hdr-min", "hdr-none");
      h.classList.add(...step);
      if (n.scrollWidth <= n.clientWidth + 4) break;  // sub-pixel rounding (85% text) read as overflow
    }
    navFade();
    navPill();
  });
}
// A narrow window scrolls the nav sideways: fade the edge that has more tabs behind it.
function navFade() {
  const n = document.querySelector(".navs");
  n.classList.toggle("fade-r", n.scrollLeft + n.clientWidth < n.scrollWidth - 2);
  n.classList.toggle("fade-l", n.scrollLeft > 2);
}
document.querySelector(".navs").addEventListener("scroll", navFade, { passive: true });
(() => {
  const ro = new ResizeObserver(fitHeader);
  ro.observe(document.querySelector("header"));
  ro.observe(document.querySelector(".header-right"));
  ro.observe($("#next-meeting"));
  document.querySelectorAll(".nav-group").forEach((n) => ro.observe(n));
})();

// ---- splitter between the panes ------------------------------------------------

// The focus layout keeps its own splitter position (cc.layout.focusSplit), so Pulse | VS Code and COMMS | WORK each stay put.
const splitKey = () => (focusOn() ? "cc.layout.focusSplit" : "cc.layout.split");
const splitDefault = () => (focusOn() ? FOCUS_SPLIT_DEFAULT : SPLIT_DEFAULT);
function savedSplit() { const v = parseFloat(store.get(splitKey())); return v >= 0.1 && v <= 0.9 ? v : splitDefault(); }
let splitFrac = SPLIT_DEFAULT;  // read in initLayout, once the module tabs (and so the focus layout) are known

function splitBounds() {
  const main = $("#workspace");
  const w = main.clientWidth;
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const sw = $("#splitter").offsetWidth || 8;
  const rail = document.documentElement.dataset.rails === "center" ? $("#rail").offsetWidth : 0;  // the menu between the panes
  const minL = Math.min(28 * rem, w * 0.4), minR = Math.min(34 * rem, w * 0.45);
  return { w, sw, minL, maxL: Math.max(minL, w - sw - rail - minR) };
}

function applySplit() {
  const { w, minL, maxL } = splitBounds();
  if (!w) return;
  const left = Math.round(Math.max(minL, Math.min(maxL, splitFrac * w)));
  $("#workspace").style.setProperty("--left", `${left}px`);
  const sp = $("#splitter");
  sp.setAttribute("aria-valuemin", String(Math.round((minL / w) * 100)));
  sp.setAttribute("aria-valuemax", String(Math.round((maxL / w) * 100)));
  sp.setAttribute("aria-valuenow", String(Math.round((left / w) * 100)));
  const [a, b] = focusOn() ? ["Left", "right"] : ["COMMS", "WORK"];
  sp.setAttribute("aria-valuetext", `${a} ${Math.round((left / w) * 100)}%, ${b} ${100 - Math.round((left / w) * 100)}%`);
}

function setSplit(frac, save = true) {
  const { w, minL, maxL } = splitBounds();
  if (!w) return;
  splitFrac = Math.max(minL, Math.min(maxL, frac * w)) / w;
  applySplit();
  if (save) store.set(splitKey(), splitFrac.toFixed(4));
}

(() => {
  const sp = $("#splitter");
  let drag = null, frame = 0;
  sp.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    sp.setPointerCapture(e.pointerId);
    const r = $("#workspace").getBoundingClientRect();
    drag = { id: e.pointerId, left: r.left, w: r.width, offset: e.clientX - sp.getBoundingClientRect().left };
    document.body.classList.add("resizing");
    sp.focus({ preventScroll: true });
  });
  sp.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const x = e.clientX;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => setSplit((x - drag.offset - drag.left) / drag.w, false));
  });
  const end = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    document.body.classList.remove("resizing");
    store.set(splitKey(), splitFrac.toFixed(4));
  };
  sp.addEventListener("pointerup", end);
  sp.addEventListener("pointercancel", end);
  sp.addEventListener("lostpointercapture", end);
  sp.addEventListener("dblclick", () => setSplit(splitDefault()));
  sp.addEventListener("keydown", (e) => {
    const step = e.shiftKey ? 0.1 : 0.02;
    const map = { ArrowLeft: splitFrac - step, ArrowRight: splitFrac + step, Home: 0, End: 1, Enter: splitDefault() };
    if (!(e.key in map)) return;
    e.preventDefault();
    setSplit(map[e.key]);
  });
  new ResizeObserver(() => { if (layout.split) applySplit(); }).observe($("#workspace"));
})();

// ---- "Working on" project (right pane) ----------------------------------------

const proj = { list: [], path: store.get("cc.activeProject") || "" };
const samePath = (a, b) => String(a || "").toLowerCase() === String(b || "").toLowerCase();
const baseName = (p) => String(p || "").split(/[\\/]/).filter(Boolean).pop() || String(p || "");

function activeProject() {
  if (!proj.path) return null;
  const p = proj.list.find((x) => samePath(x.path, proj.path));
  return { path: p ? p.path : proj.path, name: p ? p.name : baseName(proj.path) };
}

function renderProjectSelect() {
  const sel = $("#project-select");
  const opts = proj.list.map((p) => el("option", { value: p.path, title: p.path }, p.name));
  if (proj.path && !proj.list.some((p) => samePath(p.path, proj.path))) {
    opts.unshift(el("option", { value: proj.path, title: proj.path }, `${baseName(proj.path)} (not in list)`));
  }
  sel.replaceChildren(el("option", { value: "" }, proj.list.length ? "Choose a project…" : "No projects found"), ...opts);
  const cur = activeProject();
  sel.value = cur ? cur.path : "";
  $("#project-path").textContent = cur ? cur.path : "Pick the project Claude and VS Code work in";
  $("#project-path").title = cur ? cur.path : "";
}

function setActiveProject(path) {
  path = String(path || "");
  if (samePath(path, proj.path)) return;
  proj.path = path;
  store.set("cc.activeProject", path || null);
  renderProjectSelect();
  const cur = activeProject();
  document.dispatchEvent(new CustomEvent("cc:project", { detail: cur ? { path: cur.path, name: cur.name } : { path: "", name: "" } }));
}

async function loadProjectList() {
  try { proj.list = ((await api("/api/projects")).projects || []).filter((p) => p && p.path); } catch { /* keep the old list */ }
  renderProjectSelect();
}

$("#project-select").addEventListener("change", (e) => setActiveProject(e.target.value));
$("#project-refresh").addEventListener("click", loadProjectList);

// ---- alerts ------------------------------------------------------------------

// Feature modules handle their own alert action types (CC.registerAlertAction), e.g. "meeting-notes".
const alertActionTypes = {};
// ...and add buttons to meeting rows (Today agenda, prep card, Calendar tab): CC.addMeetingAction(fn(meeting, where)).
const meetingActionSources = [];
function meetingActions(m, where) {
  if (m?.lunch || m?.canceled) return [];  // a lunch block (outlook.py _is_lunch) or a cancelled meeting: no notes / prep actions
  return meetingActionSources.flatMap((fn) => { try { return [fn(m, where)].flat().filter(Boolean); } catch { return []; } });
}
// ...and to received emails (Mail list rows, the reader, a follow-up row's ⋯ menu): CC.addMailAction(fn(mail, where)),
// where = "row" | "reader" | "followup".
const mailActionSources = [];
function mailActions(m, where) {
  return mailActionSources.flatMap((fn) => { try { return [fn(m, where)].flat().filter(Boolean); } catch { return []; } });
}
function alertAction(a) {
  const act = a.action;
  if (!act) return null;
  if (Object.hasOwn(alertActionTypes, act.type)) {
    try { return alertActionTypes[act.type](act, a); } catch { return null; }
  }
  if (act.type === "today") return el("button", { class: "small", onclick: () => openTab("today") }, "Open Today");
  if (act.type === "mail") return el("button", { class: "small", onclick: () => { openTab("mail"); showMail(act.id); } }, "View mail");
  // A Hoxhunt phishing test: reporting is Hoxhunt's button in Outlook, so the alert opens the email there.
  if (act.type === "hoxhunt") return el("button", { class: "small primary", title: "Opens the email in Outlook: report it with the Hoxhunt button",
    onclick: () => guarded(() => api("/api/outlook/open", { id: act.id })) }, "Open in Outlook to report");
  if (act.type === "url") return linkButton(act.url, "Open site");
  if (act.type === "meeting") return [
    act.join_url && joinButton(act.join_url),
    act.prep && el("button", { class: "small alt", onclick: () => prepDialog(act.id) }, "Prep"),
    el("button", { class: "small", onclick: () => guarded(() => api("/api/outlook/open", { id: act.id })) }, "Open"),
  ];
  if (act.type === "order" && act.number) return el("button", { class: "small alt", onclick: () => orderDialog(String(act.number)) }, "Show order");
  return null;
}

// The Alerts tab: All | Unread and a filter by kind on top (both remembered per viewer: cc.alerts.filter,
// cc.alerts.kind), then the alerts grouped by day. A row is one line of facts: priority rail, time, source, title with
// the body under it (one line each; the full text on hover), and its actions (✓ Mark read on hover / focus).
const alertsState = { filter: store.get("cc.alerts.filter") === "unread" ? "unread" : "all", kind: store.get("cc.alerts.kind") || "", data: [] };
// The filter's kinds, from each alert's source tag (alertSource): Outlook and the reminders about mail are Mail.
const ALERT_KINDS = [["mail", "Mail", ["outlook", "sent"]], ["teams", "Teams", ["teams"]], ["calendar", "Calendar", ["calendar"]],
  ["pulse", "Pulse", ["pulse"]], ["other", "Other", []]];
const alertKind = (a) => (ALERT_KINDS.find(([, , tags]) => tags.includes(alertSource(a))) || ["other"])[0];

// Opening what an alert points at (View mail, Open Pulse, Join, Prep, Open chat...) marks it read: it's been seen.
function alertRow(a) {
  const markRead = () => {
    if (a.read) return;
    a.read = 1;
    row.classList.remove("unread");
    row.querySelector(".alert-done")?.remove();
    api("/api/alerts/read", { id: a.id }).then(refresh).catch(() => { a.read = 0; });
  };
  const actions = el("div", { class: "al-acts" }, alertAction(a),
    !a.read && el("button", { class: "small subtle alert-done", title: "Mark read", "aria-label": `Mark "${a.title}" read`,
      onclick: () => guarded(async () => { await api("/api/alerts/read", { id: a.id }); refresh(); loaders.alerts(); }) }, "✓"));
  actions.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b && !b.classList.contains("alert-done")) markRead(); });
  const kind = alertSource(a);
  const row = el("li", { class: `alert-row prio-${a.priority} ${a.read ? "" : "unread"}` },
    // In column order: the wide layout places them in the list's shared columns one after another
    el("span", { class: `prio ${a.priority}`, title: `${a.priority === "high" ? "High" : a.priority === "low" ? "Low" : "Normal"} priority` }),
    el("span", { class: "al-time", title: new Date(a.ts).toLocaleString() }, timeOf(a.ts)),
    el("span", { class: "al-src" }, el("span", { class: `src src-${kind}`, title: SOURCES[kind]?.[1] || "Sonance Console" }, a.source)),
    el("div", { class: "al-main" },
      el("div", { class: "al-title", title: a.title }, a.title),
      a.body && el("div", { class: "al-body", title: a.body }, a.body)),
    actions);
  return row;
}

// "Today", "Yesterday", the weekday this week, else the date.
function alertDay(d) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const days = Math.round((today - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return d.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" });
  return d.toLocaleDateString([], { month: "short", day: "numeric", year: d.getFullYear() === today.getFullYear() ? undefined : "numeric" });
}

function renderAlerts() {
  const all = alertsState.data, unread = all.filter((a) => !a.read).length;
  $("#alerts-f-all").setAttribute("aria-pressed", String(alertsState.filter !== "unread"));
  $("#alerts-f-unread").setAttribute("aria-pressed", String(alertsState.filter === "unread"));
  $("#alerts-unread-count").textContent = unread;
  $("#alerts-unread-count").hidden = !unread;
  $("#alerts-readall").disabled = !unread;
  // Kind filter: the kinds in the feed (unread count when showing Unread); a remembered kind no longer there shows all.
  const pool = all.filter((a) => alertsState.filter !== "unread" || !a.read);
  const counts = new Map();
  for (const a of all) counts.set(alertKind(a), 0);
  for (const a of pool) counts.set(alertKind(a), counts.get(alertKind(a)) + 1);
  if (alertsState.kind && !counts.has(alertsState.kind)) alertsState.kind = "";
  const kindBtn = (key, label, n) => el("button", { type: "button", class: "small", "aria-pressed": String(alertsState.kind === key),
    onclick: () => { alertsState.kind = key; store.set("cc.alerts.kind", key || null); renderAlerts(); } }, label, n > 0 && el("span", { class: "chip" }, n));
  const kinds = ALERT_KINDS.filter(([key]) => counts.has(key));
  $("#alerts-sources").replaceChildren(kindBtn("", "Everything"), ...kinds.map(([key, label]) => kindBtn(key, label, counts.get(key))));
  $("#alerts-sources").hidden = kinds.length < 2;

  const shown = pool.filter((a) => !alertsState.kind || alertKind(a) === alertsState.kind);
  const items = [];
  let day = null;
  for (const a of shown) {
    const label = alertDay(new Date(a.ts));
    if (label !== day) {
      day = label;
      const group = shown.filter((b) => alertDay(new Date(b.ts)) === label), n = group.filter((b) => !b.read).length;
      items.push(el("li", { class: "al-group", role: "presentation" }, el("span", {}, label), el("span", { class: "chip" }, group.length),
        n > 0 && alertsState.filter !== "unread" && el("span", { class: "al-group-unread" }, `${n} unread`)));
    }
    items.push(alertRow(a));
  }
  const what = alertsState.kind ? `${ALERT_KINDS.find(([key]) => key === alertsState.kind)[1]} alerts` : "alerts";
  // Column headings over the table (hidden in a narrow pane, where rows stack)
  if (items.length) items.unshift(el("li", { class: "al-cols", "aria-hidden": "true" }, el("span"), el("span", {}, "Time"),
    el("span", {}, "Source"), el("span", {}, "Alert"), el("span", {}, "Action")));
  fill($("#alerts-list"), items, alertsState.filter === "unread" ? `No unread ${what}` : `No ${what} yet`);
}

loaders.alerts = () => guarded(async () => {
  alertsState.data = (await api("/api/alerts")).alerts;
  renderAlerts();
});

const setAlertsFilter = (f) => { alertsState.filter = f; store.set("cc.alerts.filter", f === "unread" ? f : null); renderAlerts(); };
$("#alerts-f-all").addEventListener("click", () => setAlertsFilter("all"));
$("#alerts-f-unread").addEventListener("click", () => setAlertsFilter("unread"));
$("#alerts-readall").addEventListener("click", () => guarded(async () => { await api("/api/alerts/read", {}); refresh(); loaders.alerts(); }));
$("#alerts-readall").after(menuButton("⋯", "More alert actions", () => [
  el("button", { type: "button", onclick: () => guarded(async () => {
    if (await confirmDialog("Clear alerts", "Delete all alerts from the feed?", "Clear")) { await api("/api/alerts/clear", {}); refresh(); loaders.alerts(); }
  }) }, "Clear all alerts…"),
  el("button", { type: "button", onclick: () => guarded(async () => { await api("/api/reload", {}); showMessage("Reloaded", "config.yaml was reloaded."); }) }, "Reload config"),
], "small subtle"));

// ---- mail --------------------------------------------------------------------

let selectedMail = null;

// ---- sourcing: every item says where it came from ----------------------------
const SOURCES = {
  outlook: ["Outlook", "Outlook email"], sent: ["Sent", "Outlook Sent Items"], flagged: ["Flagged", "Outlook flagged email"],
  teams: ["Teams", "Microsoft Teams (from Teams' missed-activity email in Outlook)"], calendar: ["Calendar", "Outlook calendar"],
  meeting: ["Teams mtg", "Outlook calendar · Teams meeting"], todo: ["To Do", "Outlook Tasks / Microsoft To Do"],
  asana: ["Asana", "Asana"], pulse: ["Pulse", "Pulse (pulse.sonance.com)"], sql: ["SQL", "SQL Server"],
  website: ["Website", "Website monitor"], system: ["System", "Sonance Console"],
};
function srcTag(kind, detail = "") {
  const [label, where] = SOURCES[kind] || SOURCES.system;
  return el("span", { class: `src src-${SOURCES[kind] ? kind : "system"}`, title: detail ? `${where} · ${detail}` : where }, label);
}
// "Name <email>" as the visible sender line, so the origin of every message is explicit.
const fromLine = (name, email) => (email && name && !name.includes(email) ? `${name} <${email}>` : name || email || "");
// The star before an important sender (people.py; `important: true` on the item from the server; important.js marks them).
const importantStar = () => el("span", { class: "imp-star", title: "Important sender", "aria-label": "Important sender", role: "img" }, "★");
const ALERT_SOURCES = { Outlook: "outlook", Calendar: "calendar", Teams: "teams", Pulse: "pulse", Website: "website",
  Order: "sql", Toolkit: "sql", Snooze: "outlook", "Follow-up": "sent", Urgent: "outlook" };
function alertSource(a) {
  if (a.source === "Urgent" && /teams/i.test(a.title)) return "teams";
  if (a.source === "Outlook" && /teams message/i.test(a.title)) return "teams";
  return ALERT_SOURCES[a.source] || "system";
}

// The Mail tab: every unread Inbox email on top ("Unread"), then the newest mail ("Earlier"); or a search of the
// Inbox and Sent Items (subject, people, text). Rows are two lines: who and when, then the subject and a one-line
// preview; the address shows on hover and in the reader. An email read here stays in the Unread section (shown
// read) until the list is refreshed, so the list doesn't jump. On a narrow pane the list and the reader take turns.
// An email opened from elsewhere (View on a follow-up, the calendar…) that isn't in the list is pinned at the top.
let pinnedMail = null;
// Inbox | Sent picks the list (remembered in cc.mail.folder); All | Unread applies to the Inbox only.
const mailState = { query: "", filter: store.get("cc.mail.filter") === "unread" ? "unread" : "all",
  folder: store.get("cc.mail.folder") === "sent" ? "sent" : "inbox", sticky: new Set(), seq: 0, data: null,
  threads: store.get("cc.mail.threads") !== "off", open: new Set() };

// Conversations (Joe's call 2026-11-04): one row with a count for the emails of one Outlook conversation, and for
// notifications about the same thing: the same sender with the same topic (the subject without RE: / FW:), or the same
// sender naming the same ticket / order / issue number (#4521, PULSE-123, 1234567) in the subject. The row shows the
// newest email and everyone in it; a click opens the newest unread one (else the newest) and lists the rest under it;
// the twist (or Right / Left) opens and closes the list without opening an email. Only what's in the list is grouped.
// The Threads switch turns it off (localStorage cc.mail.threads). open: ids of the emails whose group is listed out.
const MAIL_REF = /#\d{3,}|\b[A-Z][A-Z0-9]{1,9}-\d{1,7}\b|\b\d{5,}\b/g;
const mailTopic = (m) => String(m.topic || m.subject || "").replace(/^\s*(?:\[external\]\s*|(?:re|fw|fwd|aw)\s*:\s*)+/i, "")
  .replace(/\s+/g, " ").trim().toLowerCase();
function mailThreads(mail) {
  const parent = mail.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const first = new Map();
  const join = (key, i) => { if (!first.has(key)) first.set(key, i); else parent[find(i)] = find(first.get(key)); };
  mail.forEach((m, i) => {
    if (m.conv) join(`c:${m.conv}`, i);
    const from = (m.folder === "Sent" ? "me" : m.sender || m.sender_name || "").toLowerCase();
    if (!from) return;
    const topic = mailTopic(m);
    if (topic.length >= 4 && topic !== "(no subject)") join(`t:${from}|${topic}`, i);
    // Automated mail: repeats are one row even when each names its own job, ticket, date or time ("ZZ_GEN30 (#6655746)
    // failed", "Document Processing Error ... 2026-11-04 14:05:49"). Words and names still have to match.
    if (m.automated) {
      const shape = topic.replace(/\d{1,4}([-/:.]\d{1,4}){1,5}/g, "#").replace(/#?\b\d{4,}\b/g, "#").replace(/\s+/g, " ");
      if (shape.length >= 4) join(`a:${from}|${shape}`, i);
    }
    for (const ref of new Set(String(m.subject || "").match(MAIL_REF) || [])) join(`r:${from}|${ref.toLowerCase()}`, i);
  });
  const groups = new Map();
  mail.forEach((m, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(m); });
  return [...groups.values()];
}
// "Ana, Ben, Me +2": everyone in a conversation, newest first.
function threadPeople(g) {
  const names = [...new Set(g.map((m) => (m.folder === "Sent" ? "Me" : (m.sender_name || m.sender || "").split(/[,(]/)[0].trim())).filter(Boolean))];
  return names.length > 3 ? `${names.slice(0, 3).join(", ")} +${names.length - 3}` : names.join(", ");
}
const threadOpen = (g) => g.some((m) => mailState.open.has(m.id));
function setThreadOpen(ids, open, focusId) {
  ids.forEach((id) => (open ? mailState.open.add(id) : mailState.open.delete(id)));
  renderMail();
  if (focusId) document.querySelector(`#mail-list li.thread[data-id="${CSS.escape(focusId)}"]`)?.focus();
}
// The list's selection: the email's own row, or its conversation's row while that is closed.
function markMailSelected(id) {
  document.querySelectorAll("#mail-list li.mail-row").forEach((li) => li.classList.toggle("selected", li.classList.contains("thread")
    ? !li.classList.contains("open") && li.dataset.members.split(" ").includes(id) : li.dataset.id === id));
}
async function markThreadRead(g) {
  await guarded(async () => {
    let alertsRead = 0;
    for (const m of g.filter((x) => x.unread)) {
      const r = await api("/api/mail/read", { id: m.id, read: true });
      alertsRead += r?.alerts_read || 0;
      m.unread = false;
      mailState.sticky.add(m.id);  // stays where it is until the list is refreshed, like an email read here
    }
    renderMail();
    if (alertsRead) { refresh(); if ($("#tab-alerts").classList.contains("active")) loaders.alerts(); }
  });
}

// Today: the time; this week: the weekday; this year: "Oct 21"; older: the date.
function mailTime(iso) {
  if (!iso) return "";
  const d = new Date(iso), now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (now - d < 6 * 864e5 && d < now) return d.toLocaleDateString([], { weekday: "short" });
  if (d.getFullYear() === now.getFullYear()) return d.toLocaleDateString([], { month: "short", day: "numeric" });
  return d.toLocaleDateString([], { year: "2-digit", month: "numeric", day: "numeric" });
}

// g: the row stands for a conversation (g, newest first; m is its newest email); member: one email listed under it.
function mailRow(m, g = null, member = false) {
  const sent = m.folder === "Sent";
  const n = g ? g.length : 1, unreadN = g ? g.filter((x) => x.unread).length : 0;
  const unread = g ? unreadN > 0 : m.unread, open = !!g && threadOpen(g);
  const who = g ? threadPeople(g) : sent ? `To: ${m.to || "(no recipients)"}` : m.sender_name || m.sender || "(unknown sender)";
  // A conversation's row opens its newest unread email (else the newest) and lists the others under it.
  const target = g ? g.find((x) => x.unread) || m : m;
  const opens = () => {
    if (g && !open) g.forEach((x) => mailState.open.add(x.id));
    showMail(target.id);
    if (g && !open) renderMail();
  };
  const selected = g ? !open && g.some((x) => x.id === selectedMail) : m.id === selectedMail;
  const countTitle = `${n} emails in this conversation${unreadN ? `, ${unreadN} unread` : ""}`;
  const people = g ? [...new Set(g.map((x) => (x.folder === "Sent" ? "Me" : fromLine(x.sender_name, x.sender))))].join("\n") : null;
  return el("li", {
      class: `mail-row clickable ${unread ? "unread" : ""} ${selected ? "selected" : ""} ${g ? "thread" : ""} ${open ? "open" : ""} ${member ? "thread-member" : ""}`,
      "data-id": m.id, "data-members": g ? g.map((x) => x.id).join(" ") : null, tabindex: "0",
      "aria-expanded": g ? String(open) : null,
      "aria-label": `${unread ? "Unread. " : ""}${g ? `Conversation, ${countTitle}. ` : ""}${who}. ${m.subject}. ${when(m.received)}`,
      onclick: opens,
      onkeydown: (e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); opens(); } },
    },
    g ? el("button", { type: "button", class: "mr-twist", tabindex: "-1", "aria-hidden": "true",
        title: open ? "Hide the emails in this conversation" : "List the emails in this conversation",
        onclick: (e) => { e.stopPropagation(); setThreadOpen(g.map((x) => x.id), !open, m.id); } }, open ? "▾" : "▸")
      : el("span", { class: "mr-dot", "aria-hidden": "true" }),
    el("div", { class: "mr-main" },
      el("div", { class: "mr-top" },
        el("span", { class: "mr-from", title: g ? people : sent ? m.to || "" : fromLine(m.sender_name, m.sender) }, !g && m.important ? importantStar() : "", who),
        g && el("span", { class: `mr-count ${unreadN ? "has-unread" : ""}`, title: countTitle }, unreadN && unreadN < n ? `${unreadN}/${n}` : String(n)),
        !g && !sent && m.sender && m.sender_name && el("span", { class: "mr-addr" }, m.sender),
        el("span", { class: "mr-icons" },
          sent && mailState.data?.query && el("span", { class: "tag" }, "Sent"), m.pinned && el("span", { class: "tag" }, "Opened"),
          m.hoxhunt && el("span", { class: "tag hoxhunt", title: "Hoxhunt phishing test: report it with the Hoxhunt button in Outlook" }, "Hoxhunt test"),
          m.high_importance && el("span", { class: "mr-imp", title: "High importance" }, "❗"),
          m.flagged && el("span", { class: "flag", title: "Flagged" }, "⚑")),
        el("time", { class: "mr-time", datetime: m.received || "", title: when(m.received) }, mailTime(m.received))),
      el("div", { class: "mr-subj" }, m.subject),
      m.preview && el("div", { class: "mr-prev" }, m.preview.slice(0, 220))),
    el("div", { class: "mr-acts" },
      g && unreadN > 0 && el("button", { type: "button", class: "icon subtle", title: `Mark all ${unreadN} unread in this conversation read`,
        "aria-label": `Mark the conversation "${m.subject}" read`, onclick: (e) => { e.stopPropagation(); markThreadRead(g); } }, "✓"),
      // The whole conversation: its newest unread email (else the newest) is snoozed and the others go with it; one
      // comes back, as Back from snooze.
      g && !sent && !g.some((x) => x.hoxhunt) && el("button", { type: "button", class: "icon subtle mr-snooze", title: `Snooze the conversation (${n} emails): back at the top of Needs you later`,
        "aria-label": `Snooze the conversation "${m.subject}"`, onclick: (e) => { e.stopPropagation();
          snoozeDialog({ id: target.id, subject: `${target.subject} (${n} emails)`, who: target.sender_name, kind: "mail", also: g.map((x) => x.id).filter((id) => id !== target.id) }, () => loaders.mail()); } }, "💤"),
      !g && !sent && !m.hoxhunt && el("button", { type: "button", class: "icon subtle mr-snooze", title: "Snooze: back at the top of Needs you later",
        "aria-label": `Snooze "${m.subject}"`, onclick: (e) => { e.stopPropagation(); snoozeDialog({ id: m.id, subject: m.subject, who: m.sender_name, kind: "mail" }, () => loaders.mail()); } }, "💤"),
      mailActions(m, "row")));
}

const mailGroup = (label, n) => el("li", { class: "mail-group", role: "presentation" }, el("span", {}, label), n != null && el("span", { class: "chip" }, String(n)));

function renderMail() {
  const r = mailState.data;
  if (!r) return;
  const sz = $("#mail-snoozed");
  if (sz) { sz.hidden = !r.snoozed; sz.querySelector("span").textContent = `${r.snoozed || 0} snoozed`; }
  let mail = r.mail.slice();
  if (pinnedMail && pinnedMail.id === selectedMail && !mail.some((m) => m.id === pinnedMail.id)) mail.unshift(pinnedMail);
  const sent = r.folder === "sent";
  const unreadish = (m) => !sent && (m.unread || mailState.sticky.has(m.id));
  if (mailState.filter === "unread" && !sent && !r.query) mail = mail.filter((m) => unreadish(m) || m.pinned);
  const byDate = (a, b) => String(b.received || "").localeCompare(String(a.received || ""));
  const pinned = mail.filter((m) => m.pinned);
  // Conversations (or one email each with Threads off), newest first; one with anything unread goes under Unread.
  const listed = mail.filter((m) => !m.pinned);
  const groups = (mailState.threads ? mailThreads(listed) : listed.map((m) => [m])).map((g) => g.sort(byDate))
    .sort((a, b) => byDate(a[0], b[0]));
  // Automated mail (no-reply senders, mailing lists) gets a section of its own at the bottom, collapsed unless opened
  // (localStorage cc.mail.autoOpen), so what people sent stays on top. Not in a search or the Sent folder.
  const isAuto = (g) => !r.query && !sent && g.every((m) => m.automated);
  const auto = groups.filter(isAuto), people = groups.filter((g) => !isAuto(g));
  const unread = people.filter((g) => g.some(unreadish)), rest = people.filter((g) => !g.some(unreadish));
  const rowsOf = (g) => (g.length === 1 ? [mailRow(g[0])]
    : [mailRow(g[0], g), ...(threadOpen(g) ? g.map((m) => mailRow(m, null, true)) : [])]);
  const rows = [];
  if (pinned.length) rows.push(mailGroup("Opened"), ...pinned.map((m) => mailRow(m)));
  if (unread.length) rows.push(mailGroup("Unread", unread.flat().filter((m) => m.unread).length), ...unread.flatMap(rowsOf));
  if (rest.length) rows.push(mailGroup(r.query ? (unread.length ? "Other results" : "Results") : sent ? "Sent" : "Earlier"), ...rest.flatMap(rowsOf));
  if (auto.length) {
    const open = store.get("cc.mail.autoOpen") === "1", unreadAuto = auto.flat().filter((m) => m.unread).length;
    rows.push(el("li", { class: "mail-group mail-auto-head", role: "presentation" },
      el("button", { type: "button", class: "mail-auto-toggle", "aria-expanded": String(open),
        title: open ? "Hide the automated mail" : "Show the automated mail: no-reply senders, notifications, newsletters",
        onclick: () => { store.set("cc.mail.autoOpen", open ? null : "1"); renderMail(); } },
        el("span", { "aria-hidden": "true" }, open ? "▾ " : "▸ "), "Automated",
        el("span", { class: "chip" }, String(auto.length)), unreadAuto ? el("span", { class: "chip has-unread" }, `${unreadAuto} unread`) : "")));
    if (open) rows.push(...auto.flatMap(rowsOf));
  }
  const empty = r.query ? `Nothing in the Inbox or Sent Items matches “${r.query}”.` : sent ? "No sent mail"
    : mailState.filter === "unread" ? "No unread mail. Inbox zero." : "No mail";
  fill($("#mail-list"), rows, empty);
  const count = $("#mail-unread-count");
  count.hidden = !r.unread_total;
  count.textContent = r.unread_total || "";
  setMailStatus(r.query ? [`${r.mail.length}${r.mail.length >= 60 ? "+" : ""} result${r.mail.length === 1 ? "" : "s"} for “${r.query}” in the Inbox and Sent Items `,
    el("button", { type: "button", class: "small subtle", onclick: () => setMailQuery("") }, "Clear")] : null);
}

function setMailStatus(parts, cls = "") {
  const box = $("#mail-status");
  box.hidden = !parts;
  box.className = `mail-status ${cls}`;
  box.replaceChildren(...[parts || []].flat().filter(Boolean));
}

// The Mail tab with Outlook docked in it (outlookdock.js, desktop app): {active(), show(id)}. While active, Console's
// list isn't loaded and View on an email selects it in Outlook.
let mailHost = null;
loaders.mail = async () => {
  if (mailHost?.active()) return;
  const my = ++mailState.seq, q = mailState.query;
  if (q) setMailStatus(`Searching for “${q}”…`);
  try {
    const folder = mailState.folder;
    const r = await api(`/api/mail?unread_only=${mailState.filter === "unread" && !q && folder === "inbox"}&folder=${folder}&q=${encodeURIComponent(q)}`);
    if (my !== mailState.seq) return;  // a newer search or filter is on its way
    mailState.data = r;
    renderMail();
  } catch (e) {
    if (my !== mailState.seq) return;
    setMailStatus(e.message, "err");
  }
};

// Refresh, a new search or another filter starts the list over (emails read meanwhile leave the Unread section).
function reloadMail() { mailState.sticky.clear(); return loaders.mail(); }
function setMailThreads(on) {
  mailState.threads = on;
  store.set("cc.mail.threads", on ? null : "off");
  $("#mail-threads").setAttribute("aria-pressed", String(on));
  renderMail();
}
function setMailQuery(q) {
  mailState.query = q;
  if ($("#mail-search").value !== q) $("#mail-search").value = q;
  reloadMail();
}
function setMailFilter(f) {
  mailState.filter = f;
  store.set("cc.mail.filter", f === "unread" ? "unread" : null);
  $("#mail-f-all").setAttribute("aria-pressed", String(f !== "unread"));
  $("#mail-f-unread").setAttribute("aria-pressed", String(f === "unread"));
  reloadMail();
}
function showMailFolder() {
  $("#mail-d-inbox").setAttribute("aria-pressed", String(mailState.folder === "inbox"));
  $("#mail-d-sent").setAttribute("aria-pressed", String(mailState.folder === "sent"));
  $("#mail-filter").hidden = mailState.folder === "sent";
}
function setMailFolder(f) {
  mailState.folder = f;
  store.set("cc.mail.folder", f === "sent" ? "sent" : null);
  showMailFolder();
  if (mailState.query) setMailQuery("");  // a folder pick ends a search (search covers both folders)
  else reloadMail();
}

function closeReader() {
  const id = selectedMail;
  selectedMail = null;
  $("#tab-mail").classList.remove("reading");
  $("#mail-view").className = "panel empty";
  $("#mail-view").textContent = "Select a message";
  document.querySelectorAll("#mail-list li.selected").forEach((li) => li.classList.remove("selected"));
  if (id) document.querySelector(`#mail-list li[data-id="${CSS.escape(id)}"]`)?.focus();
}

// An email's text with its pictures in place (/api/mail/item "parts"; the Mail reader and Triage). Pictures come only
// from inside the email through /api/mail/image: ones hosted on the web aren't fetched, they get a line saying so.
function zoomMailImage(src, alt) {
  const dlg = el("dialog", { class: "mv-zoom", "aria-label": "Picture", onclick: () => dlg.close(), onclose: () => dlg.remove() },
    el("img", { src, alt }));
  document.body.append(dlg);
  dlg.showModal();
}

function mailImage(m, pic) {
  const src = `/api/mail/image?id=${encodeURIComponent(m.id)}&n=${pic.n}`;
  const alt = pic.alt || pic.name || "Picture from the email";
  const img = el("img", { src, alt, title: pic.name || null, loading: "lazy", width: pic.width,
    onerror: () => btn.replaceWith(el("span", { class: "mv-img-missing muted" }, `Couldn't show ${pic.name || "this picture"} here. Open the email in Outlook to see it.`)) });
  const btn = el("button", { type: "button", class: "mv-img", "aria-label": `Enlarge: ${alt}`, onclick: () => zoomMailImage(src, alt) }, img);
  return btn;
}

// A picture the email links from the web: only after Show pictures (the server fetches it, from the email's own address).
function mailWebImage(m, pic) {
  const src = `/api/mail/webimage?id=${encodeURIComponent(m.id)}&w=${pic.web}`;
  const alt = pic.alt || "Picture from the web";
  const img = el("img", { src, alt, loading: "lazy", width: pic.width,
    onerror: () => btn.replaceWith(el("span", { class: "mv-img-missing muted" }, pic.alt ? `[${pic.alt}]` : "[picture couldn't load]")) });
  const btn = el("button", { type: "button", class: "mv-img", "aria-label": `Enlarge: ${alt}`, onclick: () => zoomMailImage(src, alt) }, img);
  return btn;
}

// web: show the web pictures too (Show pictures was clicked for this email; not remembered).
function mailContent(m, textClass = "mv-body", tidy = (text) => text, web = false) {
  let parts = m.parts || [{ text: m.body || "" }];
  if (!web) {
    parts = parts.map((p) => (p.images ? { ...p, images: p.images.filter((i) => !("web" in i)) } : p)).filter((p) => !p.images || p.images.length);
    if (!parts.some((p) => p.images)) parts = [{ text: m.body || "" }];  // no pictures to show: the text as one, as before
  }
  const nodes = parts.map((p) => (p.images
    ? el("div", { class: "mv-imgs" }, p.attached && el("div", { class: "mv-imgs-label muted" }, "Attached pictures"),
        p.images.map((pic) => ("web" in pic ? mailWebImage(m, pic) : mailImage(m, pic))))
    : el("pre", { class: textClass }, tidy(p.text))));
  let box;
  if (m.remote_images && !web) {
    const count = m.remote_images === 1 ? "1 picture from the web isn't" : `${m.remote_images} pictures from the web aren't`;
    const canShow = !m.hoxhunt && (m.parts || []).some((p) => (p.images || []).some((i) => "web" in i));
    nodes.unshift(el("div", { class: "mv-remote muted" }, `${count} shown, because loading them tells the sender you opened this. `,
      canShow && el("button", { type: "button", class: "small alt", title: "Load this email's web pictures (the sender can tell it was opened)",
        onclick: () => box.replaceWith(mailContent(m, textClass, tidy, true)) }, "Show pictures"),
      el("button", { type: "button", class: "small subtle", onclick: () => guarded(() => api("/api/outlook/open", { id: m.id })) }, "Open in Outlook")));
  }
  box = el("div", { class: "mv-content" }, nodes);
  return box;
}

async function showMail(id) {
  if (mailHost?.active()) {  // the Mail tab is Outlook: the email shows there (its folder, selected); its alerts are read
    await guarded(async () => {
      await mailHost.show(id);
      const seen = await api("/api/alerts/read-mail", { id });
      if (seen?.alerts_read) { refresh(); if ($("#tab-alerts").classList.contains("active")) loaders.alerts(); }
    });
    return;
  }
  selectedMail = id;
  $("#tab-mail").classList.add("reading");
  const view = $("#mail-view");
  view.className = "panel";
  view.replaceChildren(el("div", { class: "muted" }, "Loading…"));
  markMailSelected(id);
  await guarded(async () => {
    const m = await api(`/api/mail/item?id=${encodeURIComponent(id)}`);
    // Reading it closes its alerts too (server side, both ways); the badge follows.
    const seen = m.unread ? await api("/api/mail/read", { id, read: true }) : await api("/api/alerts/read-mail", { id });
    if (m.unread) {
      m.unread = false;
      mailState.sticky.add(id);  // stays in the Unread section until the list is refreshed
      const row = mailState.data?.mail.find((x) => x.id === id);
      if (row) { row.unread = false; renderMail(); }
    }
    if (seen?.alerts_read) { refresh(); if ($("#tab-alerts").classList.contains("active")) loaders.alerts(); }
    if (selectedMail !== id) return;  // another email was opened meanwhile
    const act = (path, body, msg) => guarded(async () => { await api(path, body); if (msg) showMessage("Done", msg); loaders.mail(); showMail(id); });
    const more = () => [
      el("button", { type: "button", onclick: () => newTaskDialog({ subject: m.subject, notes: `From ${m.sender_name} <${m.sender}>, ${when(m.received)}` }) }, "+ Task"),
      m.sender && el("button", { type: "button", onclick: () => openTeamsChat(m.sender, "") }, "Chat in Teams"),
      el("button", { type: "button", onclick: () => guarded(() => api("/api/outlook/open", { id })) }, "Open in Outlook"),
      ...mailActions(m, "reader"),
    ].filter(Boolean);
    view.replaceChildren(
      el("div", { class: "mv-head" },
        el("button", { type: "button", class: "small subtle mail-back", onclick: closeReader }, "← Back to list"),
        el("h2", {}, m.subject),
        el("div", { class: "mv-from" }, m.important ? importantStar() : "", el("b", {}, m.sender_name || m.sender),
          m.sender && m.sender_name && el("span", { class: "muted" }, ` <${m.sender}>`),
          el("span", { class: "mv-when muted" }, when(m.received))),
        el("div", { class: "mv-to muted" }, `To: ${m.to}`, m.cc ? ` · Cc: ${m.cc}` : "")),
      // A Hoxhunt phishing test: no Reply, Flag or More, just how to report it (the body is plain text, so its links
      // can't be clicked here).
      m.hoxhunt ? el("div", { class: "mv-hoxhunt", role: "note" },
        el("div", {}, el("b", {}, "Hoxhunt phishing test. "), "Report it with the Hoxhunt button in Outlook. Don't open its links or reply."),
        el("div", { class: "mv-actions" },
          el("button", { type: "button", class: "small primary", onclick: () => guarded(() => api("/api/outlook/open", { id })) }, "Open in Outlook to report"),
          el("button", { type: "button", class: "small", onclick: () => act("/api/mail/read", { id, read: m.unread }) }, m.unread ? "Mark read" : "Mark unread")))
      : el("div", { class: "mv-actions" },
        el("button", { type: "button", class: "small primary", onclick: () => replyDialog(m, false) }, "Reply"),
        el("button", { type: "button", class: "small", onclick: () => replyDialog(m, true) }, "Reply all"),
        el("button", { type: "button", class: "small", onclick: () => act("/api/mail/read", { id, read: m.unread }) }, m.unread ? "Mark read" : "Mark unread"),
        el("button", { type: "button", class: "small", onclick: () => act("/api/mail/flag", { id, flagged: !m.flagged }) }, m.flagged ? "Clear flag" : "⚑ Flag"),
        m.folder !== "Sent" && el("button", { type: "button", class: "small", title: "Out of the way until later, then back at the top of Needs you",
          onclick: () => snoozeDialog({ id, subject: m.subject, who: m.sender_name, kind: "mail" }, () => { closeReader(); loaders.mail(); }) }, "💤 Snooze"),
        menuButton("More ▾", "More actions for this email", more, "small subtle", "left")),
      orderChips,
      mailContent(m),
    );
    view.scrollTop = 0;
    const listed = [...document.querySelectorAll("#mail-list li.mail-row")].some((li) => li.dataset.id === id
      || (li.dataset.members || "").split(" ").includes(id));  // inside a closed conversation counts as listed
    if (!listed || pinnedMail?.id === id) {
      pinnedMail = { id, subject: m.subject, sender_name: m.sender_name, sender: m.sender, received: m.received,
        preview: (m.body || "").replace(/\s+/g, " "), flagged: m.flagged, high_importance: m.high_importance, important: m.important, hoxhunt: m.hoxhunt, pinned: true };
      if (!listed) { if (mailState.data) renderMail(); else await loaders.mail(); }
    }
    markMailSelected(id);
    document.querySelector("#mail-list li.selected")?.scrollIntoView({ block: "nearest" });
    renderOrderChips(orderChips, `${m.subject}\n${m.body}`, id);
  });
}

// Search as you type (after a pause; Enter at once, Esc clears); All | Unread; Refresh; arrow keys move along the list.
{
  const input = $("#mail-search");
  let timer = 0;
  input.addEventListener("input", () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length === 1) return;  // wait for a second character
    timer = setTimeout(() => setMailQuery(q), 400);
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); clearTimeout(timer); setMailQuery(input.value.trim().length >= 2 ? input.value.trim() : ""); }
    else if (e.key === "Escape" && input.value) { e.preventDefault(); e.stopPropagation(); clearTimeout(timer); setMailQuery(""); }
    else if (e.key === "ArrowDown") { e.preventDefault(); document.querySelector("#mail-list li.mail-row")?.focus(); }
  });
  $("#mail-d-inbox").addEventListener("click", () => setMailFolder("inbox"));
  $("#mail-d-sent").addEventListener("click", () => setMailFolder("sent"));
  showMailFolder();
  $("#mail-f-all").addEventListener("click", () => setMailFilter("all"));
  $("#mail-f-unread").addEventListener("click", () => setMailFilter("unread"));
  $("#mail-refresh").addEventListener("click", reloadMail);
  $("#mail-threads").addEventListener("click", () => setMailThreads(!mailState.threads));
  $("#mail-threads").setAttribute("aria-pressed", String(mailState.threads));
  $("#mail-list").addEventListener("keydown", (e) => {
    // Right lists a conversation's emails, Left closes it again (from the conversation or one of its emails).
    const li = document.activeElement;
    if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && li?.matches?.("#mail-list li.mail-row")) {
      const head = li.classList.contains("thread") ? li : li.classList.contains("thread-member")
        ? [...document.querySelectorAll("#mail-list li.thread.open")].find((t) => t.dataset.members.split(" ").includes(li.dataset.id)) : null;
      const open = e.key === "ArrowRight";
      if (!head || (open && head.classList.contains("open"))) return;
      e.preventDefault();
      setThreadOpen(head.dataset.members.split(" "), open, head.dataset.id);
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const rows = [...document.querySelectorAll("#mail-list li.mail-row")];
    const i = rows.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    rows[Math.max(0, Math.min(rows.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))].focus();
  });
  $("#mail-f-all").setAttribute("aria-pressed", String(mailState.filter !== "unread"));
  $("#mail-f-unread").setAttribute("aria-pressed", String(mailState.filter === "unread"));
}

// ---- order numbers ---------------------------------------------------------------

const orderChips = el("div", { class: "order-chips" });
let orderInfo = null, orderInfoAt = 0;

async function orderStatus() {
  if (!orderInfo || Date.now() - orderInfoAt > 60000) {
    orderInfo = await api("/api/orders/status");
    orderInfoAt = Date.now();
  }
  return orderInfo;
}

// The pattern comes from config.yaml as a Python regex. Most syntax is the same in JS; translate the rest.
function pyRegex(src) {
  let s = String(src || ""), flags = "gi";
  const inline = /^\(\?([aiLmsux]+)\)/.exec(s);
  if (inline) {
    s = s.slice(inline[0].length);
    if (inline[1].includes("s")) flags += "s";
    if (inline[1].includes("m")) flags += "m";
  }
  s = s.replace(/\(\?P<(\w+)>/g, "(?<$1>").replace(/\(\?P=(\w+)\)/g, "\\k<$1>").replace(/\\A/g, "^").replace(/\\Z/g, "$");
  try { return new RegExp(s, flags); } catch { return null; }
}

function findOrders(text, re) {
  const out = [], seen = new Set();
  // Digits inside links (tracking ids, safelinks) and email addresses are never order numbers.
  const plain = String(text).slice(0, 200000)
    .replace(/\b(?:https?:\/\/|www\.)\S+/gi, (s) => " ".repeat(s.length))
    .replace(/[^\s<>()"',;:]+@[^\s<>()"',;:]+/g, (s) => " ".repeat(s.length));
  let rx;
  try { rx = new RegExp(re.source, re.flags.includes("d") ? re.flags : re.flags + "d"); } catch { rx = re; }
  for (const m of plain.matchAll(rx)) {
    const n = m[1] ?? m[0];
    if (!n) continue;
    // A number glued to letters or more digits is part of something else (tracking number, part code).
    const [s, e] = m.indices?.[m[1] !== undefined ? 1 : 0] || [m.index, m.index + n.length];
    if (/[A-Za-z0-9]/.test(plain[s - 1] || "") || /[A-Za-z0-9]/.test(plain[e] || "")) continue;
    // 2296106 and 0002296106 are the same order: keep the first form seen (the subject comes first).
    const key = n.replace(/^0+(?=\d)/, "");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(n);
    if (out.length >= 8) break;
  }
  return out;
}

async function renderOrderChips(box, text, mailId) {
  box.replaceChildren();
  let info;
  try { info = await orderStatus(); } catch { return; }
  const re = pyRegex(info.pattern);
  if (!re || selectedMail !== mailId) return;
  box.replaceChildren(...findOrders(text, re).map((n) =>
    el("button", { type: "button", class: "order-chip", title: `Look up order ${n} in SQL`, onclick: () => orderDialog(n) },
      el("span", { class: "k" }, "Order"), el("b", {}, n), el("span", { class: "go" }, "→ Look up"))));
}

async function orderDialog(number) {
  const d = $("#dialog");
  d.classList.add("wide");
  const close = el("div", { class: "row" }, el("button", {}, "Close"));
  showDialog(el("h3", {}, `Order ${number}`), el("p", { class: "muted" }, "Looking it up…"));
  let info;
  try { info = await orderStatus(); } catch (e) { showDialog(el("h3", {}, `Order ${number}`), el("p", { class: "err" }, e.message), close); return; }
  if (info.problem) {
    showDialog(el("h3", {}, `Order ${number}`),
      el("p", {}, "Order lookup isn't set up yet."), el("p", { class: "setup" }, info.problem),
      el("div", { class: "row" }, el("button", {}, "Close")));
    return;
  }
  try {
    const r = await api(`/api/orders/lookup?number=${encodeURIComponent(number)}`);
    if (!d.open) return;
    if (r.error) throw new Error(r.error);
    showDialog(el("h3", {}, `Order ${r.number}`),
      el("div", { class: "muted" }, `${r.query} · ${r.rows.length} row(s)${r.truncated ? " (first 1000)" : ""} · ${r.seconds}s`),
      r.rows.length
        ? el("div", { class: "table-wrap dialog-table" }, el("table", {},
            el("thead", {}, el("tr", {}, r.columns.map((c) => el("th", {}, c)))),
            el("tbody", {}, r.rows.map((row) => el("tr", {}, row.map((v) => el("td", { title: v ?? "" }, v ?? "NULL")))))))
        : el("p", {}, `No order found for ${r.number}.`),
      close);
  } catch (e) {
    if (d.open) showDialog(el("h3", {}, `Order ${number}`), el("p", { class: "err" }, e.message), close);
  }
}

// Replies are always verified before sending: Review shows exactly who gets it and what it says, and the
// server only sends a reply that came from that review (single-use approval covering the text and every field,
// recipients re-checked). The form starts as Outlook's own reply (From, To, Cc, Bcc, Subject; /api/mail/reply/info)
// and every field can be changed. Unsent replies (text and fields) are kept per message in memory only (Esc / Cancel
// don't lose them), and dropped once sent or opened as an Outlook draft.
const replyDrafts = new Map();
const REPLY_DRAFTS_MAX = 25;
function keepDraft(id, d) {
  replyDrafts.delete(id);
  if (!d.text.trim() && !d.fields) return;
  replyDrafts.set(id, d);
  if (replyDrafts.size > REPLY_DRAFTS_MAX) replyDrafts.delete(replyDrafts.keys().next().value);
}
const parseAddresses = (s) => s.split(/[;,\n]/).map((x) => x.trim()).filter(Boolean);
// The reply and review dialogs leave the page behind them unblurred (the email stays readable) and are solid.
function replyLook() {
  const d = $("#dialog");
  d.classList.add("rp-dialog");
  d.addEventListener("close", () => d.classList.remove("rp-dialog"), { once: true });
}

function replyDialog(m, replyAll, draft = null, remindDays = 0, notice = "") {
  const kept = draft ?? replyDrafts.get(m.id) ?? { text: "" };
  // Fields kept for the other kind of reply (Reply vs Reply all) start over from Outlook's.
  const st = { text: kept.text, replyAll, fields: kept.replyAll === replyAll ? kept.fields : null, accounts: kept.accounts || [] };
  const text = el("textarea", { placeholder: "Your reply…", "aria-label": "Reply text" });
  text.value = st.text;
  const from = el("select", { id: "rp-from", "aria-label": "From" });
  const field = (id, label) => el("input", { id, type: "text", autocomplete: "off", spellcheck: "false", "aria-label": label,
    placeholder: "Names or addresses, separated by ;" });
  const to = field("rp-to", "To"), cc = field("rp-cc", "Cc"), bcc = field("rp-bcc", "Bcc");
  const subject = el("input", { id: "rp-subject", type: "text", maxlength: 255, autocomplete: "off", "aria-label": "Subject" });
  const inputs = [from, to, cc, bcc, subject];
  const fields = () => ({ to: parseAddresses(to.value), cc: parseAddresses(cc.value), bcc: parseAddresses(bcc.value),
    subject: subject.value, account: from.value });
  const fill = (f, accounts) => {
    const list = [...new Set([f.account, ...accounts].filter(Boolean))];
    from.replaceChildren(...(list.length ? list : [""]).map((a) => el("option", { value: a }, a || "Outlook's default account")));
    from.value = f.account || list[0] || "";
    from.disabled = list.length < 2;
    to.value = f.to.join("; "); cc.value = f.cc.join("; "); bcc.value = f.bcc.join("; ");
    subject.value = f.subject;
  };
  const save = () => { st.text = text.value; if (st.fields) st.fields = fields(); keepDraft(m.id, st); };
  text.addEventListener("input", save);
  for (const i of inputs) i.addEventListener("input", save);
  const remind = el("select", { id: "remind-days" },
    [0, 1, 2, 3, 5].map((n) => el("option", { value: n }, n ? `${n} day${n > 1 ? "s" : ""}` : "Don't remind me")));
  remind.value = String(remindDays);
  const err = el("div", { class: "err", role: "alert" });
  const ready = () => {
    if (!st.fields) { err.textContent = "Still loading the recipients from Outlook…"; return false; }
    if (!text.value.trim()) { text.focus(); return false; }
    st.text = text.value;
    st.fields = fields();
    return true;
  };
  const openDraft = () => guardedIn(err, async () => {
    if (!ready()) return;
    await api("/api/mail/reply", { id: m.id, text: st.text, reply_all: replyAll, send: false, ...st.fields });
    replyDrafts.delete(m.id);
    $("#dialog").close();
    showMessage("Draft opened", "Check it and press Send in Outlook.");
  });
  const review = () => guardedIn(err, async () => {
    if (!ready()) return;
    const p = await api("/api/mail/reply/preview", { id: m.id, text: st.text, reply_all: replyAll, ...st.fields });
    reviewReply(m, replyAll, p, Number(remind.value), { ...st, fields: { ...st.fields } });
  });
  // Ctrl+Enter only opens the review (as in triage); Ctrl+Shift+Enter opens an Outlook draft. Nothing here sends.
  text.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey) || e.isComposing) return;
    e.preventDefault();
    e.shiftKey ? openDraft() : review();
  });
  const row = (label, input) => [el("label", { for: input.id }, label), input];
  showDialog(
    el("h3", {}, `${replyAll ? "Reply all" : "Reply"}: ${m.subject}`),
    el("div", { class: "rp-form" }, row("From", from), row("To", to), row("Cc", cc), row("Bcc", bcc), row("Subject", subject)),
    text,
    el("div", { class: "inline-field" },
      el("label", { for: "remind-days" }, "Remind me if no reply in"), remind,
      el("span", { class: "muted" }, "(when sent from here)")),
    err,
    el("div", { class: "row" },
      el("button", { value: "cancel" }, "Cancel"),
      el("button", { type: "button", onclick: openDraft }, "Open draft in Outlook"),
      el("button", { type: "button", class: "primary", onclick: review }, "Review ", el("kbd", {}, "Ctrl+Enter"))));
  replyLook();
  err.textContent = notice;
  text.focus();
  if (st.fields) { fill(st.fields, st.accounts); return; }
  for (const i of inputs) i.disabled = true;
  to.placeholder = "Loading from Outlook…";
  guardedIn(err, async () => {
    const info = await api("/api/mail/reply/info", { id: m.id, reply_all: replyAll });
    st.accounts = info.accounts || [];
    st.fields = { to: info.to || [], cc: info.cc || [], bcc: info.bcc || [], subject: info.subject || "", account: info.account || "" };
    for (const i of inputs) i.disabled = false;
    to.placeholder = "Names or addresses, separated by ;";
    fill(st.fields, st.accounts);
    if (err.textContent.startsWith("Still loading")) err.textContent = "";
  });
}

function reviewReply(m, replyAll, p, remindDays, draft) {
  const err = el("div", { class: "err", role: "alert" });
  const recips = Array.isArray(p.recipients) ? p.recipients.filter(Boolean) : [];
  const outside = recips.filter((r) => r.external);
  const person = (r) => el("span", { class: `rv-person ${r.external ? "external" : ""}`, title: r.external ? "Outside Sonance" : "" },
    r.external ? "⚠ " : "", r.name && r.email && r.name !== r.email ? `${r.name} <${r.email}>` : (r.email || r.name));
  const line = (label, type) => {
    const list = recips.filter((r) => r.type === type);
    return list.length ? el("div", { class: "rv-line" }, el("span", { class: "rv-label" }, label), el("div", { class: "rv-people" }, list.map(person))) : null;
  };
  const edit = (notice = "") => replyDialog(m, replyAll, draft, remindDays, notice);
  const sendBtn = el("button", { type: "button", class: "send-btn" }, "Send");
  sendBtn.addEventListener("click", async () => {
    sendBtn.disabled = true;
    try {
      await api("/api/mail/reply", { id: m.id, text: p.text, reply_all: replyAll, send: true, remind_days: remindDays,
        approval_id: p.approval_id, ...draft.fields });
    } catch (e) {
      // The approval is single-use and may be spent or expired: back to the form, so the next Review gets a fresh one.
      edit(`Not sent: ${e.message || "something went wrong"}`);
      return;
    }
    replyDrafts.delete(m.id);
    refresh();  // the email's alerts were removed with the reply
    if ($("#tab-alerts").classList.contains("active")) loaders.alerts();
    $("#dialog").close();
    showMessage("Sent", `Your reply was sent from Outlook.${remindDays ? ` If nobody replies within ${remindDays} day${remindDays > 1 ? "s" : ""}, you'll get an alert.` : ""}`);
  });
  // No recipients (e.g. Outlook couldn't resolve them): nothing to send to, so no Send button; a draft is offered.
  const openDraft = () => guardedIn(err, async () => {
    await api("/api/mail/reply", { id: m.id, text: draft.text, reply_all: replyAll, send: false, ...draft.fields });
    replyDrafts.delete(m.id);
    $("#dialog").close();
    showMessage("Draft opened", "Check the recipients and press Send in Outlook.");
  });
  showDialog(
    el("h3", {}, "Review before sending"),
    outside.length ? el("div", { class: "rv-warn" }, `⚠ ${outside.length} recipient${outside.length > 1 ? "s are" : " is"} outside Sonance`) : null,
    recips.length ? null : el("div", { class: "rv-warn" }, "No recipients — open a draft in Outlook instead."),
    el("div", { class: "rv-card" },
      p.account ? el("div", { class: "rv-line" }, el("span", { class: "rv-label" }, "From"), el("div", {}, p.account)) : null,
      line("To", "To"), line("CC", "CC"), line("BCC", "BCC"),
      el("div", { class: "rv-line" }, el("span", { class: "rv-label" }, "Subject"), el("div", {}, p.subject)),
      el("pre", { class: "rv-body" }, p.text)),
    el("p", { class: "muted" }, "The earlier thread is included below your text, as Outlook normally does.", remindDays && recips.length ? ` No-reply reminder: ${remindDays} day${remindDays > 1 ? "s" : ""}.` : ""),
    err,
    el("div", { class: "row" },
      el("button", { type: "button", class: "subtle", onclick: () => edit() }, "← Edit"),
      recips.length ? sendBtn : el("button", { type: "button", class: "primary", onclick: openDraft }, "Open draft in Outlook")));
  replyLook();
}


// ---- calendar ----------------------------------------------------------------

// ---- meeting prep ------------------------------------------------------------------

const RESPONSE = {
  accepted: ["yes", "✓", "Accepted"], organizer: ["yes", "★", "Organizer"], tentative: ["maybe", "?", "Tentative"],
  declined: ["no", "✕", "Declined"], "no response": ["none", "…", "No response"], none: ["none", "…", "No response"],
};

function followupsInvolving(attendees) {
  const f = todayData && todayData.followups && !todayData.followups.error ? todayData.followups : {};
  const keys = attendees.flatMap((a) => [a.email, a.name]).filter((k) => k && k.length >= 4).map((k) => k.toLowerCase());
  const hit = (...vals) => vals.some((v) => { const s = String(v || "").toLowerCase(); return s && keys.some((k) => s.includes(k)); });
  return [
    ["Needs your reply", f.needs_reply, (m) => hit(m.sender, m.sender_name), (m) => m.sender_name],
    ["Awaiting their reply", f.awaiting_reply, (m) => hit(m.to), (m) => `to ${m.to}`],
    ["Flagged", f.flagged, (m) => hit(m.sender, m.sender_name), (m) => m.sender_name],
    ["Important senders", f.unread_vip, (m) => hit(m.sender, m.sender_name), (m) => m.sender_name],
  ].flatMap(([group, items, match, who]) => (items || []).filter(match).map((m) => ({ group, who: who(m), ...m })));
}

async function prepDialog(id, meta) {
  const d = $("#dialog");
  d.classList.add("wide");
  showDialog(el("h3", {}, "Meeting prep"), el("p", { class: "muted" }, "Gathering attendees and recent mail…"));
  let p;
  try { p = await api(`/api/meetings/prep?id=${encodeURIComponent(id)}`); } catch (e) {
    showDialog(el("h3", {}, "Meeting prep"), el("p", { class: "err" }, e.message), el("div", { class: "row" }, el("button", {}, "Close")));
    return;
  }
  if (!d.open) return;
  meta = meta || (Array.isArray(todayData?.agenda) ? todayData.agenda : []).find((m) => m.id === id);
  const now = new Date();
  let timeText = "";
  if (meta?.start) {
    const s = new Date(meta.start), e = new Date(meta.end);
    const mins = Math.round((s - now) / 60000);
    timeText = `${s.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })} · ${timeOf(meta.start)} – ${timeOf(meta.end)}` +
      (s <= now && now < e ? " · live now" : mins > 0 && mins < 24 * 60 ? ` · in ${duration(mins)}` : e <= now ? " · ended" : "");
  }
  const counts = {};
  for (const a of p.attendees) { const r = RESPONSE[a.response] || RESPONSE.none; counts[r[2]] = (counts[r[2]] || 0) + 1; }
  const viewMailFromDialog = (mid) => el("button", { type: "button", class: "small", onclick: () => { d.close(); openTab("mail"); showMail(mid); } }, "View");
  const related = followupsInvolving(p.attendees);
  const section = (title, ...body) => el("section", { class: "prep-sec" }, el("h4", {}, title), ...body);

  showDialog(
    el("div", { class: "prep-head" },
      el("div", { class: "grow" },
        el("div", { class: "panel-label" }, "MEETING PREP"),
        el("h3", { class: "prep-title" }, p.subject),
        el("div", { class: "prep-meta" },
          timeText && el("span", {}, el("b", {}, "When "), timeText),
          p.location && el("span", {}, el("b", {}, "Where "), p.location),
          p.organizer && el("span", {}, el("b", {}, "Organizer "), p.organizer))),
      el("div", { class: "actions" },
        p.join_url && joinButton(p.join_url, "primary"),
        meetingActions({ id, subject: p.subject, start: meta?.start || p.start, end: meta?.end || p.end }, "prep"),
        el("button", { type: "button", onclick: () => guarded(() => api("/api/outlook/open", { id })) }, "Open in Outlook"))),
    el("div", { class: "prep-grid" },
      el("div", {},
        section(`Attendees (${p.attendees.length})`,
          el("div", { class: "prep-counts muted" }, Object.entries(counts).map(([k, v]) => `${v} ${k.toLowerCase()}`).join(" · ") || "Just you"),
          el("div", { class: "att-list" }, p.attendees.map((a) => {
            const [cls, sym, label] = RESPONSE[a.response] || RESPONSE.none;
            return el("span", { class: `att ${cls}`, title: `${a.email || a.name} · ${label}${a.optional ? " · optional" : ""}` },
              el("i", { "aria-hidden": "true" }, sym), a.name, a.optional && el("small", {}, "opt"),
              el("span", { class: "sr-only" }, ` (${label}${a.optional ? ", optional" : ""})`));
          }))),
        section(`Open follow-ups with them (${related.length})`,
          related.length ? el("ul", { class: "list" }, related.map((m) => el("li", {},
            el("div", { class: "grow" }, el("div", { class: "title" }, m.subject), el("div", { class: "muted" }, `${m.group} · ${m.who}`)),
            el("div", { class: "actions" }, viewMailFromDialog(m.id)))))
            : el("p", { class: "muted" }, "Nothing open with these people."))),
      el("div", {},
        section(`Recent emails (${p.recent_mail.length})`,
          p.recent_mail.length ? el("ul", { class: "list" }, p.recent_mail.map((m) => el("li", {},
            el("div", { class: "grow" }, el("div", { class: "title" }, m.subject),
              el("div", { class: "muted" }, `${m.folder === "Sent" ? "You → " + m.to : m.sender_name} · ${when(m.received)}`)),
            el("div", { class: "actions" }, viewMailFromDialog(m.id)))))
            : el("p", { class: "muted" }, "No mail with these attendees in the last 3 weeks.")),
        section("Meeting notes", el("pre", { class: "prep-notes" }, p.agenda || "No notes in the invite.")))),
    el("div", { class: "row" }, el("button", {}, "Close")));
}

// ---- websites ----------------------------------------------------------------

loaders.websites = () => guarded(async () => {
  const { monitors } = await api("/api/websites");
  document.dispatchEvent(new CustomEvent("cc:websites", { detail: { monitors: monitors.length } }));  // websites.js: the sites added in the tab
  fill($("#web-list"), monitors.map((m) => {
    const s = m.state || {};
    const statusText = !m.enabled && m.enabled !== undefined ? el("span", { class: "muted" }, "disabled")
      : !s.checked ? el("span", { class: "muted" }, "not checked yet")
      : s.ok ? el("span", { class: "good" }, "OK") : el("span", { class: "err" }, s.login_needed ? "login needed" : "error");
    return el("li", {},
      el("div", { class: "grow" },
        el("div", { class: "title" }, m.name, "  ", statusText),
        el("div", {}, "Value: ", s.value ?? "—"),
        s.ok === false && el("div", { class: "err" }, s.error),
        el("div", { class: "muted" }, `${m.url} · profile: ${m.profile || "public"} · alert on ${m.alert_on || "change"}${m.threshold != null ? " " + m.threshold : ""} · every ${m.interval_minutes || 15} min`),
        el("div", { class: "muted" }, s.checked ? `Checked ${when(s.checked)}` : "", s.changed ? ` · last change ${when(s.changed)}` : "")),
      el("div", { class: "actions" },
        el("button", { class: "small", onclick: (e) => checkSite(e.target, m.name) }, "Check now"),
        el("button", { class: "small", onclick: () => loginSite(m) }, "Log in"),
        linkButton(m.url, "Open", "small subtle")));
  }), "No monitors in config.yaml");
});

async function checkSite(button, name) {
  button.disabled = true; button.textContent = "Checking…";
  await guarded(() => api("/api/websites/check", { name }));
  loaders.websites();
}

async function loginSite(m) {
  if (!await confirmDialog("Log in", `A browser window will open for profile "${m.profile || "public"}". Log in, then close that window to save the session.`, "Open browser")) return;
  guarded(() => api("/api/websites/login", { name: m.name }));
}
$("#web-refresh").addEventListener("click", loaders.websites);

// ---- today -------------------------------------------------------------------

let WORKDAY = { start: 8, end: 17 };
let todayData = null;
let asanaConnected = false;

const isoDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const timeOf = (iso) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

function tickClock() {
  const now = new Date();
  const [hm, ampm] = now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }).split(" ");
  $("#clock").replaceChildren(hm, el("span", { class: "sec" }, String(now.getSeconds()).padStart(2, "0")),
    ampm ? el("span", { class: "ampm" }, ampm) : "");
  $("#date-line").textContent = `${now.toLocaleDateString([], { weekday: "long" })} · ${now.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })}`;
  const weekend = isWeekend(now);
  $(".a-clock .xp")?.classList.toggle("weekend", weekend);
  if (weekend) {
    $("#xp-label").textContent = "Weekend";
    $("#xp-pct").textContent = "—";
    $("#xp-fill").style.width = "100%";
    return;
  }
  const hours = now.getHours() + now.getMinutes() / 60;
  const pct = Math.round(Math.min(1, Math.max(0, (hours - WORKDAY.start) / (WORKDAY.end - WORKDAY.start))) * 100);
  $("#xp-pct").textContent = `${pct}%`;
  const fmt = (h) => new Date(2000, 0, 1, Math.floor(h), Math.round((h % 1) * 60)).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  $("#xp-label").textContent = `Workday ${fmt(WORKDAY.start)} – ${fmt(WORKDAY.end)}`;
  $("#xp-fill").style.width = `${pct}%`;
  renderOnline(now);
}
// "Online since 7:52 AM · 6h 12m" (Today): from this Windows session's sign-in (/api/status online_since).
let onlineSince = null;
function renderOnline(now = new Date()) {
  const line = $("#online-line");
  if (!line) return;
  const since = onlineSince ? new Date(onlineSince) : null;
  line.hidden = !since || Number.isNaN(+since) || since > now;
  if (line.hidden) return;
  const mins = Math.floor((now - since) / 60000);
  const span = mins >= 24 * 60 ? `${Math.floor(mins / 1440)}d ${Math.floor((mins % 1440) / 60)}h` : `${Math.floor(mins / 60)}h ${mins % 60}m`;
  line.replaceChildren(el("span", { class: "dim" }, "Online since "), since.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }),
    el("span", { class: "dim" }, " · "), span);
  line.title = `Signed in to Windows ${since.toLocaleString()}`;
}

// Saturday and Sunday have no workday: no progress, no free slots.
const isWeekend = (d = new Date()) => d.getDay() === 0 || d.getDay() === 6;

function segments(value, max, hot = false, n = 12) {
  const on = Math.round(Math.min(1, Math.max(0, value / max)) * n);
  return el("div", { class: `segments ${hot ? "hot" : ""}` }, Array.from({ length: n }, (_, i) => el("i", { class: i < on ? "on" : "" })));
}

function meter(label, valueText, value, max, hot) {
  return el("div", {}, el("div", { class: "meter-head" }, el("span", {}, label), el("b", {}, valueText)), segments(value, max, hot));
}

// Segmented "Lake Forest | San Clemente" switch; the choice is stored on the server.
function weatherToggle(w) {
  const locs = Array.isArray(w.locations) ? w.locations.filter((l) => l && /^\d{5}$/.test(String(l.zip))) : [];
  if (locs.length < 2) return null;
  const current = String(w.selected || w.zip || "");
  return el("div", { class: "seg weather-seg", role: "group", "aria-label": "Weather location" },
    locs.map((l) => el("button", {
      type: "button", class: `seg-btn${String(l.zip) === current ? " on" : ""}`, "aria-pressed": String(String(l.zip) === current),
      title: `Weather for ${l.name} ${l.zip}`,
      onclick: (e) => selectWeather(String(l.zip), e.currentTarget),
    }, l.name)));
}

async function selectWeather(zip, button) {
  if (button) button.disabled = true;
  try {
    const w = await api("/api/weather/select", { zip });
    if (todayData) todayData.weather = w;
    renderWeather(w);
  } catch (e) {
    toast(`Weather: ${e.message}`);
    if (button) button.disabled = false;
  }
}

function renderWeather(w) {
  const panel = $("#weather");
  const head = (label) => el("div", { class: "weather-head" },
    el("span", { class: "panel-label", title: label }, label), el("span", { class: "spacer" }), weatherToggle(w));
  if (w.error) {
    panel.replaceChildren(head("Weather"), el("p", { class: "err" }, w.error));
    return;
  }
  panel.replaceChildren(
    head(`Weather · ${w.location} ${w.zip}`),
    el("div", { class: "weather-main" },
      el("div", { class: "w-icon" }, w.icon),
      el("div", { class: "w-temp" }, w.temp, el("small", {}, w.unit)),
      el("div", { class: "w-info" },
        el("div", { class: "w-desc" }, w.text),
        // Each piece wraps as a whole (never "6:06" on one line and "PM" on the next).
        el("div", { class: "w-loc" },
          el("span", {}, `FEELS ${w.feels_like}°`), " · ", el("span", {}, `H ${w.high}° / L ${w.low}°`), " · ",
          el("span", { title: "Sunrise" }, `☀ ${timeOf(w.sunrise)}`), " ", el("span", { title: "Sunset" }, `☾ ${timeOf(w.sunset)}`))),
      el("div", { class: "w-meters" },
        meter("Rain", `${w.rain_chance ?? 0}%`, w.rain_chance ?? 0, 100, false),
        meter("Humidity", `${w.humidity}%`, w.humidity, 100, false),
        meter("Wind", `${w.wind} ${w.wind_unit}`, w.wind, 30, w.wind >= 20))),
    el("div", { class: "hours" }, w.hours.map((h) => el("div", { class: "hour" },
      el("div", {}, new Date(h.time).toLocaleTimeString([], { hour: "numeric" })),
      el("div", { class: "hi", title: h.text }, h.icon),
      el("b", {}, `${h.temp}°`),
      el("div", { class: "rain" }, `${h.rain ?? 0}% rain`)))));
}

function dueTag(due) {
  if (!due) return null;
  const today = isoDate(new Date());
  if (due < today) return el("span", { class: "tag overdue" }, "Overdue");
  if (due === today) return el("span", { class: "tag today" }, "Today");
  return null;
}

function dueText(due) {
  return due ? `Due ${new Date(due + "T00:00").toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}` : "No due date";
}

// Follow-up totals, shared by the stat tiles and the Follow-ups tab.
function followupCounts(d) {
  const f = d?.followups && !d.followups.error ? d.followups : {};
  return {
    total: ["urgent_reply", "back", "needs_reply", "teams_reply", "awaiting_reply", "flagged", "unread_vip"].reduce((n, k) => n + (f[k]?.length || 0), 0),
    urgent: (f.urgent_reply?.length || 0) + (f.teams_reply || []).filter((m) => m.urgent).length,
    needs: f.needs_reply?.length || 0,
  };
}

// A stat tile. With onclick it is a button (Enter / Space too).
function statTile(n, label, color, { cls = "", title = "", onclick = null, sub = null } = {}) {
  const tile = el("div", { class: `stat ${cls}`, style: `--c:${color}` }, el("div", { class: "n" }, n), el("div", { class: "l" }, label),
    sub && el("div", { class: "sub" }, sub));
  if (title) tile.title = title;
  if (onclick) {
    tile.classList.add("clickable");
    tile.setAttribute("role", "button");
    tile.tabIndex = 0;
    tile.addEventListener("click", onclick);
    tile.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onclick(); } });
  }
  return tile;
}

// Tiles from feature modules: CC.addStatTile(fn(todayData) -> tile | [tiles] | null, or a Promise of one).
const statSources = [];
let statSeq = 0;

function pulseTiles() {
  // Pulse tiles appear once the Pulse connection is set up.
  return api("/api/pulse/summary").then((p) => {
    if (!p.configured || p.error) return [];
    const open = () => openTab("pulse-feedback");
    // Only when something waits too long (Joe's call 2026-11-30, Today decluttered): the open count is on the Pulse
    // Feedback tab's badge and in the tab itself.
    const tiles = [];
    // Tickets waiting on Joe longer than the warn/overdue thresholds (business days); no tile while all are fresh.
    const over = p.aging_overdue || 0, warn = p.aging_warn || 0;
    if (p.aging_waiting && (over || warn)) {
      tiles.push(statTile(over || warn, over ? "Pulse overdue" : "Pulse aging", over ? "var(--red)" : "var(--amber)", {
        cls: over ? "alarm" : "", onclick: open,
        title: p.oldest_days != null
          ? `Oldest waiting ${p.oldest_days} business day${p.oldest_days === 1 ? "" : "s"}` + (p.oldest_ticket_no != null ? ` (#${p.oldest_ticket_no})` : "")
          : `${p.aging_waiting} waiting on you`,
      }));
    }
    return tiles;
  });
}

// A stat tile's rows, once shown: scrolled into view and briefly highlighted. The rows may still be loading (the
// Alerts tab fetches when opened), so it looks again for up to 2 s.
function spotlight(selector, tries = 10) {
  const nodes = [...document.querySelectorAll(selector)].filter((n) => n.offsetParent !== null);
  if (!nodes.length) { if (tries > 0) setTimeout(() => spotlight(selector, tries - 1), 200); return; }
  nodes[0].scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  for (const n of nodes) { n.classList.remove("spotlight"); void n.offsetWidth; n.classList.add("spotlight"); }
  setTimeout(() => nodes.forEach((n) => n.classList.remove("spotlight")), 2600);
}

// Opens collapsed follow-up sections, all their rows, so they can be shown.
function expandFollowups(...keys) {
  for (const k of keys) {
    document.querySelector(`.fu-toggle[aria-controls="fu-${k}"][aria-expanded="false"]`)?.click();
    fuShowAll.add(k);
    $(`#fu-${k}`)?.classList.add("all");
  }
}

function renderStats(d) {
  const agenda = Array.isArray(d.agenda) ? d.agenda : [];
  const left = agenda.filter((m) => !m.lunch && !m.canceled && new Date(m.end) > new Date()).length;
  const today = isoDate(new Date());
  const due = d.tasks.items.filter((t) => t.due && t.due <= today).length;
  const { total: fu, urgent, needs } = followupCounts(d);
  const go = (tab, selector, ...sections) => () => {
    showTodayCard(tab);
    expandFollowups(...sections);
    spotlight(selector);
  };
  // Four tiles (Joe's call 2026-11-30: Today decluttered; was six, Urgent replies and Follow-ups total folded in):
  // urgent replies are counted in Need your reply and turn it red; the total is in Needs you's own count.
  const builtIn = [
    statTile(urgent + needs, "To reply", "var(--accent)", {  // red while any is urgent (the count is in the tooltip)
      cls: urgent ? "alarm" : "", title: `${urgent} urgent · ${needs} more need your reply · ${fu} follow-ups in all`,
      onclick: go("follow", "#fu-urgent .fu-row, #fu-teams .fu-row.sev-urgent, #fu-reply .fu-row", "urgent", "teams", "reply") }),
    statTile(left, "Meetings left", "var(--accent)",
      { onclick: go("agenda", "#agenda > li:not(.past):not(.slot):not(.weekend-row):not(.empty):not(.err), .a-day .dc-ev:not(.past)") }),
    statTile(due, "Tasks due", due ? "var(--amber)" : "var(--accent)", { title: "Due today or overdue", onclick: go("tasks", "#tasks > li.overdue, #tasks > li.due-today") }),
    statTile(Math.max(0, lastUnread), "Unread alerts", "var(--accent)",
      { onclick: () => { openTab("alerts"); spotlight("#alerts-list > li.unread"); } }),
  ];
  // Module and Pulse tiles can be async: everything is put in at once, in a fixed order, so nothing jumps or
  // flickers on a refresh; a source that fails or takes over 3 s is left out this time.
  const seq = ++statSeq;
  const settle = (fn) => Promise.race([Promise.resolve().then(fn), new Promise((r) => setTimeout(() => r(null), 3000))]).catch(() => null);
  Promise.all([settle(pulseTiles), ...statSources.map((fn) => settle(() => fn(d)))]).then((extra) => {
    if (seq !== statSeq) return;
    $("#stats").replaceChildren(...builtIn, ...extra.flat().filter((n) => n instanceof Node));
    balanceStats();
  });
}

function refreshStats() { if (todayData) renderStats(todayData); }

// The stat tiles sit in balanced rows: all on one row if they fit, else two even rows (3+3, 4+3), else
// three, never a lone tile on a row of its own.
const STAT_MIN_REM = 7.2;  // style.css .today-layout .a-stats
function balanceStats() {
  const box = $("#stats");
  const n = box.children.length;
  if (!n || !box.clientWidth) return;
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const gap = parseFloat(getComputedStyle(box).columnGap) || 0;
  const fits = (cols) => (box.clientWidth - gap * (cols - 1)) / cols >= STAT_MIN_REM * rem;
  let cols = [n, Math.ceil(n / 2), Math.ceil(n / 3)].find(fits) || Math.min(n, 2);
  if (!fits(cols)) cols = Math.max(1, Math.min(n, 2));
  box.style.setProperty("grid-template-columns", `repeat(${cols}, minmax(0, 1fr))`);
  box.style.setProperty("grid-auto-flow", "row");
}
new ResizeObserver(() => balanceStats()).observe($("#stats"));

// Open time today: inside the workday, from now on, between meetings, at least 30 minutes.
// The Schedule lists them only while a task is being dragged (style.css li.slot): they're where it can be dropped.
function freeSlots(agenda, now = new Date()) {
  if (isWeekend(now)) return [];
  const at = (h) => new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, Math.round(h * 60));
  const dayEnd = at(WORKDAY.end);
  let cursor = new Date(Math.max(at(WORKDAY.start), roundUp(now, 15)));
  const busy = (Array.isArray(agenda) ? agenda : []).filter((m) => !m.canceled).map((m) => [new Date(m.start), new Date(m.end)])
    .filter(([s, e]) => !isNaN(s) && !isNaN(e)).sort((a, b) => a[0] - b[0]);
  const slots = [];
  const push = (s, e) => { if (e - s >= 30 * 60000) slots.push({ start: s, end: e }); };
  for (const [s, e] of busy) {
    if (cursor >= dayEnd) break;
    if (s > cursor) push(cursor, new Date(Math.min(s, dayEnd)));
    if (e > cursor) cursor = e;
  }
  if (cursor < dayEnd) push(cursor, dayEnd);
  return slots;
}

let dragTask = null;

function slotRow(slot) {
  const mins = Math.round((slot.end - slot.start) / 60000);
  const drop = (e) => { e.preventDefault(); e.currentTarget.classList.remove("over"); const t = dragTask; endDrag(); if (t) scheduleDialog(t, slot); };
  return el("li", {
      class: "slot",
      ondragover: (e) => { if (!dragTask) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; e.currentTarget.classList.add("over"); },
      ondragleave: (e) => e.currentTarget.classList.remove("over"),
      ondrop: drop,
    },
    el("div", { class: "time-col" }, timeOf(slot.start), el("div", { class: "muted" }, timeOf(slot.end))),
    el("div", { class: "grow" },
      el("div", { class: "slot-title" }, `Open · ${duration(mins)}`),
      el("div", { class: "muted slot-hint" }, "Drop a task here to block time")));
}

function endDrag() { dragTask = null; document.body.classList.remove("drag-task"); }

function renderAgenda(agenda) {
  if (agenda.error) { fill($("#agenda"), [el("li", { class: "err" }, agenda.error)], ""); return; }
  const now = new Date();
  const rows = agenda.map((m) => {
    const start = new Date(m.start), end = new Date(m.end);
    const live = start <= now && now < end;
    if (m.lunch) return { at: start, node: el("li", { class: `lunch-row ${live ? "now" : end <= now ? "past" : ""}` },
      el("div", { class: "time-col" }, timeOf(m.start), el("div", { class: "muted" }, timeOf(m.end))),
      el("div", { class: "grow" },
        el("div", { class: "title" }, "🍽 Lunch", live && el("span", { class: "tag live" }, "Now")),
        el("div", { class: "muted src-line" }, srcTag("calendar", "lunch block"), "Not counted as a meeting"))) };
    // A cancelled meeting stays on the list (Outlook keeps it until it's removed there), struck through, with no Join
    // or Prep: only Open, to remove it in Outlook.
    if (m.canceled) return { at: start, node: el("li", { class: `canceled-row ${end <= now ? "past" : ""}` },
      el("div", { class: "time-col" }, timeOf(m.start), el("div", { class: "muted" }, timeOf(m.end))),
      el("div", { class: "grow" },
        el("div", { class: "title" }, el("s", {}, m.subject.replace(/^\s*(canceled|cancelled)\s*:\s*/i, "")), el("span", { class: "tag canceled" }, "Canceled")),
        el("div", { class: "muted src-line" }, srcTag("calendar"), "Not counted as a meeting")),
      el("div", { class: "actions" },
        el("button", { class: "small m-open", title: "Open it in Outlook (to remove it from your calendar)", onclick: () => guarded(() => api("/api/outlook/open", { id: m.id })) }, "Open"))) };
    return { at: start, node: el("li", { class: live ? "now" : end <= now ? "past" : "" },
      el("div", { class: "time-col" }, timeOf(m.start), el("div", { class: "muted" }, timeOf(m.end))),
      el("div", { class: "grow" },
        el("div", { class: "title" }, m.subject, live && el("span", { class: "tag live" }, "Live")),
        el("div", { class: "muted src-line" }, srcTag(m.join_url ? "meeting" : "calendar"), [m.location, m.organizer && `organizer ${m.organizer}`].filter(Boolean).join(" · "))),
      el("div", { class: "actions" },
        m.join_url && end > now && joinButton(m.join_url),
        end > now && el("button", { class: "small alt", title: "Attendees, recent mail and notes", onclick: () => prepDialog(m.id, m) }, "Prep"),
        meetingActions(m, "agenda"),
        el("button", { class: "small m-open", onclick: () => guarded(() => api("/api/outlook/open", { id: m.id })) }, "Open"))) };
  });
  // Ties go to the open slot first: a slot always ends where the next meeting starts.
  rows.push(...freeSlots(agenda, now).map((s) => ({ at: s.start, slot: true, node: slotRow(s) })));
  rows.sort((a, b) => a.at - b.at || (b.slot ? 1 : 0) - (a.slot ? 1 : 0));
  const nodes = rows.map((r) => r.node);
  const weekend = isWeekend(now);
  if (weekend) {
    nodes.unshift(el("li", { class: "weekend-row" },
      el("div", { class: "time-col" }, now.toLocaleDateString([], { weekday: "short" }).toUpperCase()),
      el("div", { class: "grow" },
        el("div", { class: "slot-title" }, "Weekend"),
        el("div", { class: "muted slot-hint" }, agenda.length ? "No work hours today. Meetings below are still on your calendar." : "No work hours and no meetings today."))));
  } else if (!agenda.length) nodes.unshift(el("li", { class: "empty" }, "No meetings today. Clear skies."));
  fill($("#agenda"), nodes, "No meetings today. Clear skies.");
}

// Task priority: High / Normal / Low. Outlook / To Do tasks store it in Outlook's own Importance (it shows in
// Outlook and To Do too); Asana tasks keep it on this PC (today.py). The list is sorted by priority, then due date.
const PRIO = { high: ["High", "▲"], normal: ["Normal", ""], low: ["Low", "▼"] };
const PRIO_RANK = { high: 0, normal: 1, low: 2 };
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
function sortTasks(items) {
  return items.sort((a, b) => (PRIO_RANK[a.priority] ?? 1) - (PRIO_RANK[b.priority] ?? 1)
    || (!a.due) - (!b.due) || cmp(a.due || "", b.due || "") || cmp(String(a.subject).toLowerCase(), String(b.subject).toLowerCase()));
}
const taskKey = (t) => `${t.source}:${t.id}`;

function priorityButton(task) {
  const p = PRIO[task.priority] ? task.priority : "normal";
  return menuButton([PRIO[p][1] && el("span", { "aria-hidden": "true" }, PRIO[p][1]), PRIO[p][0]],
    `Priority ${PRIO[p][0]}: change priority of "${task.subject}"`,
    () => Object.keys(PRIO).map((k) => el("button", { type: "button", role: "menuitemradio", "aria-checked": String(k === p),
      onclick: () => setTaskPriority(task, k) }, PRIO[k][1] ? `${PRIO[k][1]} ${PRIO[k][0]}` : PRIO[k][0])),
    `prio-pill ${p}`, "left");
}

async function setTaskPriority(task, priority) {
  if ((task.priority || "normal") === priority) return;
  const before = task.priority;
  const redraw = () => {
    if (!todayData) return;
    sortTasks(todayData.tasks.items);
    renderTasks(todayData.tasks);
    updateTodayCounts(todayData);
    requestAnimationFrame(() => $(`#tasks li[data-key="${CSS.escape(taskKey(task))}"] .prio-pill`)?.focus());
  };
  task.priority = priority;
  redraw();
  try {
    await api("/api/tasks/priority", { source: task.source, id: task.id, priority });
    toast(`${PRIO[priority][0]} priority${task.source === "outlook" ? " · saved in Outlook" : ""}: ${task.subject}`);
  } catch (e) {
    task.priority = before;
    redraw();
    showMessage("Priority not changed", e.message);
  }
}

function renderTasks(t) {
  closeMenu();
  asanaConnected = t.asana.connected;
  const btn = $("#asana-btn");
  btn.textContent = asanaConnected ? "Asana ✓" : "Connect Asana";
  btn.className = `small ${asanaConnected ? "" : "subtle"}`;
  const notes = [t.error && `Outlook: ${t.error}`, t.asana.error && `Asana: ${t.asana.error}`].filter(Boolean);
  $("#tasks-note").replaceChildren(...notes.map((n) => el("div", { class: "err" }, n)));
  const today = isoDate(new Date());
  fill($("#tasks"), t.items.map((task) => el("li", {
      class: `task ${task.due && task.due < today ? "overdue" : task.due === today ? "due-today" : ""} prio-${PRIO[task.priority] ? task.priority : "normal"}`,
      "data-key": taskKey(task),
      draggable: "true",
      title: "Drag onto the Schedule to block time for it: its open slots show while you drag",
      ondragstart: (e) => {
        dragTask = task;
        e.dataTransfer.effectAllowed = "copy";
        e.dataTransfer.setData("text/plain", task.subject);
        // After this event: rows appearing during it can move the task under the pointer, and the browser would end the drag.
        setTimeout(() => { if (dragTask) document.body.classList.add("drag-task"); });
      },
      ondragend: endDrag,
    },
    el("button", { class: "check", title: "Mark complete", "aria-label": `Mark "${task.subject}" complete`, onclick: () => completeTask(task) }),
    priorityButton(task),
    el("div", { class: "grow" },
      el("div", { class: "title" }, task.subject, srcTag(task.source === "asana" ? "asana" : "todo", task.project || ""), dueTag(task.due)),
      el("div", { class: "muted" }, dueText(task.due), task.project ? ` · ${task.project}` : "")),
    el("div", { class: "actions" },
      el("button", { class: "small", title: "Block time on your calendar for this", onclick: () => scheduleDialog(task) }, "Schedule"),
      // Snooze and Open in ⋯, so the title keeps the row's width in a narrow Tasks card.
      menuButton("⋯", `More actions: ${task.subject}`, () => [
        el("button", { type: "button", onclick: () => snoozeDialog({ id: task.id, subject: task.subject, who: task.source === "asana" ? "Asana" : "Outlook", kind: "task" }) }, "Snooze"),
        task.url ? linkButton(task.url, task.source === "asana" ? "Open in Asana" : "Open", "")
                 : el("button", { type: "button", onclick: () => guarded(() => api("/api/outlook/open", { id: task.id })) }, "Open in Outlook")],
        "icon subtle fu-more")),
  )), "No open tasks. Inbox zero energy.");
}

// Blocks time on Joe's Outlook calendar (POST /api/calendar/block: a busy appointment with no attendees, 5-minute
// reminder). For a task (Schedule, or a task dropped on a free slot) or on its own (＋ Block time on the Agenda,
// Ctrl+K). The default title is never "Blocked": that subject at midday reads as Joe's lunch (_is_lunch).
function scheduleDialog(task, slot) {
  if (!slot && task) slot = todayData && freeSlots(todayData.agenda)[0];
  const subject = el("input", { value: task ? `Focus: ${task.subject}` : "Focus time", maxlength: "250", "aria-label": "Title" });
  const start = el("input", { type: "datetime-local", step: "300", "aria-label": "Start", value: localInput(slot ? slot.start : roundUp(new Date(), 15)) });
  const fits = slot ? (slot.end - slot.start) / 60000 : 120;
  const pick = fits >= 60 ? 60 : [45, 30, 15].find((m) => m <= fits) || 15;
  const len = el("select", { "aria-label": "Length" }, [15, 30, 45, 60, 90, 120, 180, 240].map((m) => el("option", { value: m, selected: m === pick }, duration(m))));
  const hint = el("div", { class: "muted" });
  const updateHint = () => {
    hint.textContent = /focus/i.test(subject.value)
      ? "“Focus” is in the title, so focus mode turns on during this block."
      : "Tip: put “Focus” in the title to turn on focus mode during this block.";
  };
  subject.addEventListener("input", updateHint);
  updateHint();
  const err = el("div", { class: "err", role: "alert" });
  const save = () => guardedIn(err, async () => {
    if (!subject.value.trim()) { subject.focus(); throw new Error("Give the block a title."); }
    const s = new Date(start.value);
    if (isNaN(s)) throw new Error("Pick a start time.");
    const minutes = Number(len.value);
    if (/^\s*(blocked|lunch)\s*$/i.test(subject.value)) throw new Error("Use another title: “Blocked” or “Lunch” around midday counts as your lunch break.");
    await api("/api/calendar/block", {
      subject: subject.value.trim(), start: localIso(s), minutes,
      notes: task ? `Time blocked for: ${task.subject}${task.url ? "\n" + task.url : ""}` : "",
    });
    $("#dialog").close();
    showMessage("Time blocked", `“${subject.value.trim()}” is on your calendar: ${dayTime(s)} – ${timeOf(new Date(s.getTime() + minutes * 60000))}.`);
    loaders.today();
  });
  showDialog(el("h3", {}, task ? "Block time for a task" : "Block time on your calendar"),
    el("p", { class: "muted" }, task ? task.subject : "Adds a busy appointment to your Outlook calendar (no attendees, a reminder 5 minutes before)."),
    el("label", { class: "field-label" }, "Title"), subject, hint,
    el("div", { class: "two-col" },
      el("div", {}, el("label", { class: "field-label" }, "Start"), start),
      el("div", {}, el("label", { class: "field-label" }, "Length"), len)),
    err,
    el("div", { class: "row" }, el("button", { value: "cancel", class: "subtle" }, "Cancel"),
      el("button", { type: "button", class: "primary", onclick: save }, "Add to calendar")));
  subject.focus();
}

$("#block-time").addEventListener("click", () => scheduleDialog(null));

// ---- snooze + no-reply reminders --------------------------------------------------

function snoozeTimes(now = new Date()) {
  const day = (offset, h) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, h, 0, 0);
  const tomorrow = day(1, 8);
  const later = now.getHours() >= 17 ? tomorrow : roundUp(new Date(now.getTime() + 3 * 3600000), 5);
  return { later, tomorrow, monday: day((8 - now.getDay()) % 7 || 7, 8) };
}

function snoozeDialog(item, onDone) {
  const t = snoozeTimes();
  const err = el("div", { class: "err", role: "alert" });
  const custom = el("input", { type: "datetime-local", step: "300", value: localInput(t.tomorrow), "aria-label": "Snooze until" });
  const go = (d) => guardedIn(err, async () => {
    if (isNaN(d) || d <= new Date()) throw new Error("Pick a time in the future.");
    await api("/api/snooze", { id: item.id, until: localIso(d), subject: item.subject || "", who: item.who || "", kind: item.kind, also: item.also || [] });
    $("#dialog").close();
    undoable(`Snoozed until ${dayTime(d)}`, async () => { await api("/api/unsnooze", { id: item.id }); onDone?.(); });
    loaders.today();
    onDone?.();
  });
  const opt = (label, d) => el("button", { type: "button", class: "snooze-opt", onclick: () => go(d) }, el("b", {}, label), el("span", {}, dayTime(d)));
  showDialog(el("h3", {}, "Snooze"),
    el("p", { class: "muted" }, item.subject),
    el("div", { class: "snooze-opts" },
      opt(t.later === t.tomorrow ? "Later (tomorrow)" : "Later today", t.later),
      opt("Tomorrow", t.tomorrow),
      opt("Monday", t.monday)),
    el("label", { class: "field-label" }, "Or pick a date and time"),
    el("div", { class: "inline-field" }, custom, el("button", { type: "button", class: "primary", onclick: () => go(new Date(custom.value)) }, "Snooze")),
    err,
    el("p", { class: "muted" }, item.kind === "task" ? "The task is hidden from Today until then."
      : "It's out of Mail and Follow-ups until then. Then it's back at the top of Needs you, with an alert, until you deal with it."),
    el("div", { class: "row" }, el("button", { value: "cancel", class: "subtle" }, "Cancel")));
}

function remindDialog(m) {
  const err = el("div", { class: "err", role: "alert" });
  const go = (days) => guardedIn(err, async () => {
    await api("/api/reply-watch", { id: m.id, days });
    $("#dialog").close();
    toast(`You'll get an alert if there's no reply in ${days} day${days > 1 ? "s" : ""}.`);
    loaders.today();
  });
  showDialog(el("h3", {}, "Remind me if no reply"),
    el("p", { class: "muted" }, `${m.subject} · to ${m.to}`),
    el("div", { class: "snooze-opts" }, [1, 2, 3, 5].map((d) =>
      el("button", { type: "button", class: "snooze-opt", onclick: () => go(d) }, el("b", {}, `${d} day${d > 1 ? "s" : ""}`), el("span", {}, dayTime(new Date(Date.now() + d * 86400000)))))),
    err,
    el("div", { class: "row" }, el("button", { value: "cancel", class: "subtle" }, "Cancel")));
}

async function snoozedDialog() {
  await guarded(async () => {
    const { snoozes, reply_watches: watches } = await api("/api/snoozes");
    const rows = Object.entries(snoozes || {}).sort((a, b) => String(a[1].until).localeCompare(String(b[1].until)));
    const d = $("#dialog");
    const unsnooze = (id) => guarded(async () => { await api("/api/unsnooze", { id }); await snoozedDialog(); loaders.today(); loaders.mail?.(); });
    showDialog(el("h3", {}, `Snoozed (${rows.length})`),
      rows.length ? el("ul", { class: "list dialog-list" }, rows.map(([id, s]) => el("li", {},
        el("div", { class: "grow" },
          el("div", { class: "title" }, s.subject || "(no subject)"),
          el("div", { class: "muted" }, [s.kind === "task" ? "Task" : "Mail", s.who, `back ${dayTime(new Date(s.until))}`].filter(Boolean).join(" · "))),
        el("div", { class: "actions" },
          s.kind !== "task" && el("button", { type: "button", class: "small", onclick: () => { d.close(); openTab("mail"); showMail(id); } }, "View"),
          el("button", { type: "button", class: "small primary", onclick: () => unsnooze(id) }, "Unsnooze")))))
        : el("p", { class: "muted" }, "Nothing snoozed. Use Snooze on a follow-up, task or email."),
      el("h3", { class: "gap" }, `No-reply reminders (${(watches || []).length})`),
      watches?.length ? el("ul", { class: "list dialog-list" }, watches.map((w) => el("li", {},
        el("div", { class: "grow" },
          el("div", { class: "title" }, w.subject || "(no subject)"),
          el("div", { class: "muted" }, `To ${String(w.to || "").slice(0, 80)} · alert ${dayTime(new Date(w.due))} if nobody replies`)),
        el("div", { class: "actions" },
          el("button", { type: "button", class: "small", onclick: () => { d.close(); openTab("mail"); showMail(w.id); } }, "View"),
          el("button", { type: "button", class: "small subtle", onclick: () => guarded(async () => {
            await api("/api/reply-watch/cancel", { conversation: w.conversation }); await snoozedDialog(); loaders.today();
          }) }, "Cancel")))))
        : el("p", { class: "muted" }, "None. Pick “Remind me if no reply” when you send a reply, or use Remind me on an awaiting-reply item."),
      el("div", { class: "row" }, el("button", {}, "Close")));
  });
}

function renderSnoozedButton(d) {
  const n = d.snoozed || 0, w = d.reply_watches || 0;
  const btn = $("#snoozed-btn");
  btn.textContent = `Snoozed (${n})${w ? ` · Watching ${w}` : ""}`;
  btn.title = `${n} snoozed · ${w} no-reply reminder${w === 1 ? "" : "s"}`;
}

async function completeTask(task) {
  if (!await confirmDialog("Complete task", `Mark "${task.subject}" complete?`, "Complete")) return;
  await guarded(async () => { await api("/api/tasks/complete", { source: task.source, id: task.id }); loaders.today(); });
}

// ---- follow-ups: a dense list, one row per item ----------------------------------------------------------
// Each group (Urgent, Needs your reply, Teams, Awaiting their reply, Flagged, Important senders) is a list section with
// its count; a section can be collapsed (remembered per viewer in cc.today.fu.collapsed). A row shows the source
// tag, who (★ for an important sender), the subject, how long ago, and its main action; Snooze, Dismiss and the second
// action appear on hover or keyboard focus, and the rest (Teams chat, Mark urgent, Mute, module actions such as Mark
// important and Spam) are in its ⋯ menu.
// Awaiting their reply, Flagged and Important senders start folded (Joe's call 2026-12-03: Today "looks too cluttered"):
// what needs you first is open; the folded ones show their heading and count. A new key, so they start folded for
// everyone; the old one (cc.today.fu.collapsed) is cleared.
const FU_COLLAPSED = "cc.today.fu.folded";
const fuCollapsed = (() => {
  store.set("cc.today.fu.collapsed", null);
  try { const v = store.get(FU_COLLAPSED); return new Set(v === null ? ["awaiting", "flagged", "vip"] : JSON.parse(v)); } catch { return new Set(); }
})();

// "44m", "3h", "2d" since a time (the full date and time is the tooltip).
function ago(iso) {
  const mins = Math.round((Date.now() - new Date(iso)) / 60000);
  if (!iso || !Number.isFinite(mins)) return "";
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  return mins < 48 * 60 ? `${Math.floor(mins / 60)}h` : `${Math.floor(mins / 1440)}d`;
}

// A group with nothing in it isn't shown (no "0" headings); renderFollowups says when there's nothing at all.
// In a narrow card a group shows its first FU_PEEK rows and "N more" (style.css; Urgent always shows them all);
// "N more" opens the whole group until a reload.
const FU_PEEK = 3;
const fuShowAll = new Set();
function fuSection(key, title, items, row, { note, hot = false, urgent = false } = {}) {
  if (!items?.length) return null;
  const id = `fu-${key}`;
  const collapsed = fuCollapsed.has(key);
  const list = el("ul", { class: `list fu-rows${urgent || fuShowAll.has(key) ? " all" : ""}`, id, hidden: collapsed }, items.map(row));
  if (items.length > FU_PEEK) {
    list.append(el("li", { class: "fu-peek-more" }, el("button", { type: "button", class: "small subtle",
      onclick: () => { fuShowAll.add(key); list.classList.add("all"); } }, `${items.length - FU_PEEK} more`)));
  }
  const noteEl = note ? el("div", { class: "fu-note", hidden: collapsed }, note) : null;
  const label = [el("span", { class: "fu-caret", "aria-hidden": "true" }), el("span", { class: "fu-sec-title" }, title), el("span", { class: "chip" }, items.length)];
  const toggle = (e) => {
    const open = e.currentTarget.getAttribute("aria-expanded") !== "true";
    e.currentTarget.setAttribute("aria-expanded", String(open));
    list.hidden = !open;
    if (noteEl) noteEl.hidden = !open;
    open ? fuCollapsed.delete(key) : fuCollapsed.add(key);
    store.set(FU_COLLAPSED, JSON.stringify([...fuCollapsed]));
  };
  return el("section", { class: `fu-sec${hot ? " hot" : ""}${urgent ? " urgent" : ""}`, "aria-label": title },
    el("h4", { class: "fu-sec-h" },
      el("button", { type: "button", class: "fu-toggle", "aria-expanded": String(!collapsed), "aria-controls": id, onclick: toggle }, label)),
    list, noteEl);
}

// One row. `more` builds the ⋯ menu's items (called again each time it opens); no items, no ⋯.
function fuRow(m, { cls = "", src, who, whoTitle = who, subject, about = subject, tags = [], at, primary, quick = [], more = () => [] }) {
  const extra = more().filter(Boolean);
  return el("li", { class: `fu-row ${cls}` },
    el("span", { class: "fu-src" }, src),
    el("span", { class: "fu-who", title: whoTitle }, m.important ? importantStar() : "", who),
    el("span", { class: "fu-subj", title: about }, tags.filter(Boolean), el("span", { class: "fu-subj-text" }, subject)),
    el("span", { class: "fu-age", title: at ? when(at) : "" }, ago(at)),
    el("span", { class: "fu-acts" }, primary, el("span", { class: "fu-quick" }, quick.filter(Boolean)),
      extra.length ? menuButton("⋯", `More actions: ${m.subject || "this item"}`, () => more().filter(Boolean), "icon subtle fu-more") : null));
}

const viewMail = (id) => el("button", { class: "small", onclick: () => { openTab("mail"); showMail(id); } }, "View");
const fuView = (m) => el("button", { type: "button", class: "small", "aria-label": `View "${m.subject}"`, onclick: () => { openTab("mail"); showMail(m.id); } }, "View");
const fuSnooze = (m, who = m.sender_name, kind = "mail") => el("button", { type: "button", class: "icon subtle", title: "Snooze",
  "aria-label": `Snooze "${m.subject}"`, onclick: () => snoozeDialog({ id: m.id, subject: m.subject, who, kind }) }, "Snooze");
const fuDismiss = (m) => el("button", { type: "button", class: "icon subtle", title: "Dismiss", "aria-label": `Dismiss "${m.subject}"`, onclick: () => dismissFollowup(m.id) }, "✕");
const fuMute = (who) => who && el("button", { type: "button", title: `Hide follow-ups from ${who}`, onclick: () => muteSender(who) }, "Mute sender");

function replyRow(m, { urgent = false } = {}) {
  const sender = m.sender || m.sender_name;
  return fuRow(m, {
    cls: `${m.unread ? "unread" : ""} ${urgent ? "sev-urgent" : ""}`,
    src: srcTag("outlook", m.internal ? "internal sender" : "external sender"),
    who: m.sender_name || m.sender, whoTitle: fromLine(m.sender_name, m.sender), subject: m.subject, at: m.received,
    tags: [urgent && el("span", { class: "tag urgent" }, "Urgent")],
    primary: el("button", { type: "button", class: "small primary", "aria-label": `Reply to "${m.subject}"`, onclick: () => replyDialog(m, false) }, "Reply"),
    quick: [fuView(m), fuSnooze(m), fuDismiss(m)],
    more: () => [
      m.sender && el("button", { type: "button", onclick: () => openTeamsChat(m.sender, "") }, "Chat in Teams"),
      !urgent && sender && el("button", { type: "button", title: `Always treat ${m.sender_name || m.sender} as urgent`, onclick: () => markUrgent(sender) }, "Mark urgent"),
      !urgent && fuMute(sender),
      ...mailActions(m, "followup")],
  });
}

function teamsRow(m) {
  const who = m.from_name || m.sender_name;
  const text = m.preview ? String(m.preview).slice(0, 200) : m.subject;
  return fuRow(m, {
    cls: `${m.unread ? "unread" : ""} ${m.urgent ? "sev-urgent" : ""}`,
    src: srcTag("teams", `notification from ${m.sender || "Teams"}`),
    who: m.from_name || m.subject, subject: text, about: [m.subject, m.preview].filter(Boolean).join(" — "), at: m.received,
    tags: [m.urgent && el("span", { class: "tag urgent" }, "Urgent")],
    primary: el("button", { type: "button", class: "small alt", onclick: () => openExternal("msteams:") }, "Open Teams"),
    quick: [el("button", { type: "button", class: "small", title: "Mark this Teams email read", "aria-label": `Done: ${m.subject}`,
      onclick: () => guarded(async () => {
        await api("/api/mail/read", { id: m.id, read: true });
        loaders.today();
        undoable("Marked read", () => api("/api/mail/read", { id: m.id, read: false }));
      }) }, "Done"),
    fuSnooze(m, who), fuDismiss(m)],
    more: () => mailActions(m, "followup"),
  });
}

function awaitingRow(m) {
  const to = String(m.to || "").slice(0, 60);
  return fuRow(m, {
    src: srcTag("sent"), who: `To ${to}`, whoTitle: `To ${m.to || ""}`, subject: m.subject, at: m.sent,
    primary: el("button", { type: "button", class: "small", title: "Opens a follow-up draft in Outlook", onclick: () => nudge(m) }, "Nudge"),
    quick: [el("button", { type: "button", class: "small", title: "Alert me if nobody replies", onclick: () => remindDialog(m) }, "Remind me"),
      fuSnooze(m, `to ${to}`), fuDismiss(m)],
    more: () => mailActions(m, "followup"),
  });
}

function flaggedRow(m) {
  return fuRow(m, {
    src: srcTag("flagged"), who: m.sender_name || m.sender, whoTitle: fromLine(m.sender_name, m.sender), subject: m.subject, at: m.received,
    tags: [dueTag(m.due)],
    primary: fuView(m),
    quick: [el("button", { type: "button", class: "small", title: "Clear the flag in Outlook", "aria-label": `Unflag "${m.subject}"`,
      onclick: () => guarded(async () => {
        const r = await api("/api/mail/flag", { id: m.id, flagged: false });
        loaders.today();
        undoable("Unflagged", () => api("/api/mail/flag", { id: m.id, flagged: true, restore: r.restore || "" }));
      }) }, "Unflag"),
    fuSnooze(m), fuDismiss(m)],
    more: () => [el("button", { type: "button", title: "Mark the flag complete in Outlook", onclick: () => completeTask({ source: "outlook", id: m.id, subject: m.subject }) }, "Mark flag complete"),
      fuMute(m.sender || m.sender_name), ...mailActions(m, "followup")],
  });
}

function vipRow(m) {
  return fuRow(m, {
    cls: "unread", src: srcTag("outlook", "important sender"), who: m.sender_name || m.sender, whoTitle: fromLine(m.sender_name, m.sender),
    subject: m.subject, at: m.received, primary: fuView(m), quick: [fuSnooze(m), fuDismiss(m)],
    more: () => [fuMute(m.sender || m.sender_name), ...mailActions(m, "followup")],
  });
}

function backRow(m) {
  return fuRow(m, {
    cls: `${m.unread ? "unread" : ""} fu-back`,
    src: srcTag("outlook", "back from snooze"), who: m.sender_name || m.sender, whoTitle: fromLine(m.sender_name, m.sender),
    subject: m.subject, at: m.received,
    tags: [el("span", { class: "tag back", title: `Back from snooze ${when(m.back)}` }, "💤 back")],
    primary: el("button", { type: "button", class: "small primary", "aria-label": `Reply to "${m.subject}"`, onclick: () => replyDialog(m, false) }, "Reply"),
    quick: [fuView(m), fuSnooze(m),
      el("button", { type: "button", class: "small", title: "Done with it: off this list", "aria-label": `Done: ${m.subject}`, onclick: () => dismissFollowup(m.id) }, "Done")],
    more: () => [m.sender && el("button", { type: "button", onclick: () => openTeamsChat(m.sender, "") }, "Chat in Teams"), ...mailActions(m, "followup")],
  });
}

function renderFollowups(f) {
  closeMenu();
  const box = $("#followups");
  if (f.error) { box.replaceChildren(el("div", { class: "err" }, f.error)); return; }
  const h = f.flagged_hidden || {};
  const hiddenNote = [h.more && `${h.more} more`, h.older && `${h.older} older`, h.automated && `${h.automated} automated`,
    h.off_topic && `${h.off_topic} ${(h.topics || []).join(" / ") || "off-topic"} not naming you`,
    h.before && `${h.before.toLocaleString()} flagged before ${new Date(`${h.since}T00:00`).toLocaleDateString([], { month: "short", day: "numeric" })}`]
    .filter(Boolean).join(" · ");
  const sections = [
    fuSection("urgent", "Urgent — reply needed", f.urgent_reply, (m) => replyRow(m, { urgent: true }), { hot: true, urgent: true }),
    fuSection("back", "Back from snooze", f.back, backRow),
    fuSection("reply", "Needs your reply", f.needs_reply, (m) => replyRow(m)),
    fuSection("teams", "Teams — reply needed", f.teams_reply, teamsRow, { hot: !!f.teams_reply?.some((m) => m.urgent) }),
    fuSection("awaiting", "Awaiting their reply", f.awaiting_reply, awaitingRow),
    fuSection("flagged", "Flagged", f.flagged, flaggedRow, { note: hiddenNote && `Hidden: ${hiddenNote} (of ${Number(h.total || 0).toLocaleString()} flagged)` }),
    fuSection("vip", "Important senders", f.unread_vip, vipRow)].filter(Boolean);
  box.replaceChildren(...(sections.length ? sections : [el("ul", { class: "list" }, el("li", { class: "empty" }, "No follow-ups."))]));
}

// ---- urgent people ---------------------------------------------------------------

const lowerSet = (list) => new Set((list || []).map((p) => String(p).toLowerCase()));

async function markUrgent(who) {
  await guarded(async () => {
    const u = await api("/api/followups/urgent");
    const locked = lowerSet(u.from_config);
    const mine = (u.people || []).filter((p) => !locked.has(String(p).toLowerCase()));
    if (lowerSet(u.people).has(String(who).toLowerCase())) { toast(`${who} is already urgent.`); return; }
    await api("/api/followups/urgent", { people: [...mine, who] });
    toast(`${who} added to urgent people.`);
    loaders.today(true);
  });
}

async function urgentDialog() {
  await guarded(async () => {
    const u = await api("/api/followups/urgent");
    const locked = lowerSet(u.from_config);
    const fixed = (u.people || []).filter((p) => locked.has(String(p).toLowerCase()));
    const mine = (u.people || []).filter((p) => !locked.has(String(p).toLowerCase()));
    const list = el("ul", { class: "list dialog-list" });
    const err = el("div", { class: "err", role: "alert" });
    const input = el("input", { placeholder: "Full name (Jane Smith) or email address", maxlength: "120", "aria-label": "Add a person",
      onkeydown: (e) => { if (e.key === "Enter") { e.preventDefault(); add(); } } });
    const draw = () => list.replaceChildren(
      ...fixed.map((p) => el("li", {}, el("div", { class: "grow mono" }, p),
        el("span", { class: "tag locked", title: "Listed in config.yaml (followups.urgent_people). Edit it there." }, "config.yaml"))),
      ...mine.map((p, i) => el("li", {}, el("div", { class: "grow mono" }, p),
        el("button", { type: "button", class: "small subtle", "aria-label": `Remove ${p}`, onclick: () => { mine.splice(i, 1); draw(); } }, "Remove"))),
      ...(!fixed.length && !mine.length ? [el("li", { class: "empty" }, "No one yet. Add the people whose mail should jump the queue.")] : []));
    const add = () => {
      const v = input.value.trim();
      err.textContent = "";
      if (!v) return;
      if (v.length > 120 || !/^[\p{L}\p{N}_ .'@&()-]+$/u.test(v)) {
        err.textContent = "Use a name or email address (letters, digits, spaces and . ' @ & ( ) - only).";
        return;
      }
      if (![...fixed, ...mine].some((p) => p.toLowerCase() === v.toLowerCase())) mine.push(v);
      input.value = "";
      draw();
      input.focus();
    };
    draw();
    showDialog(el("h3", {}, "Urgent people"),
      el("p", { class: "muted" }, `Mail and Teams messages from these people go to “Urgent — reply needed”. Match by full name or email.${u.internal_domains?.length ? ` Internal domains: ${u.internal_domains.join(", ")}.` : ""}`),
      list,
      el("div", { class: "inline-field" }, input, el("button", { type: "button", onclick: add }, "+ Add")),
      err,
      fixed.length ? el("p", { class: "muted" }, "Entries marked config.yaml can't be removed here; edit followups.urgent_people in config.yaml.") : null,
      el("div", { class: "row" }, el("button", { value: "cancel", class: "subtle" }, "Cancel"),
        el("button", { type: "button", class: "primary", onclick: () => guardedIn(err, async () => {
          if (input.value.trim()) add();
          if (err.textContent) return;
          await api("/api/followups/urgent", { people: mine });
          $("#dialog").close();
          toast("Urgent people saved.");
          loaders.today(true);
        }) }, "Save")));
    input.focus();
  });
}

async function nudge(m) {
  await guarded(async () => {
    await api("/api/mail/reply", { id: m.id, text: "Hi, just following up on this. Any update?", reply_all: true, send: false });
    showMessage("Draft opened", "A follow-up draft is open in Outlook. Edit and send it there.");
  });
}

async function dismissFollowup(id) {
  await guarded(async () => {
    await api("/api/followups/dismiss", { id });
    loaders.today();
    undoable("Dismissed", () => api("/api/followups/undismiss", { id }));
  });
}

async function muteSender(sender) {
  if (!await confirmDialog("Mute sender", `Hide follow-ups from "${sender}"? You can undo this under Muted senders.`, "Mute")) return;
  await guarded(async () => { await api("/api/followups/mute", { sender }); loaders.today(); });
}

async function mutedDialog() {
  await guarded(async () => {
    const { muted } = await api("/api/followups/muted");
    showDialog(el("h3", {}, "Muted senders"),
      muted.length ? el("ul", { class: "list" }, muted.map((s) => el("li", {},
        el("div", { class: "grow mono" }, s),
        el("button", { type: "button", class: "small", onclick: async () => { await api("/api/followups/unmute", { sender: s }); mutedDialog(); loaders.today(); } }, "Unmute"))))
        : el("p", { class: "muted" }, "No muted senders. Use Mute on a follow-up to hide that sender."),
      el("div", { class: "row" }, el("button", {}, "Close")));
  });
}

function newTaskDialog(prefill = {}) {
  const subject = el("input", { placeholder: "What needs doing?", value: prefill.subject || "" });
  const due = el("input", { type: "date", value: prefill.due || "" });
  const notes = el("textarea", { placeholder: "Notes (optional)" });
  notes.value = prefill.notes || "";
  const dest = el("select", {},
    el("option", { value: "outlook" }, "Outlook / To Do"),
    el("option", { value: "asana", disabled: !asanaConnected }, asanaConnected ? "Asana" : "Asana (not connected)"));
  const save = () => guarded(async () => {
    if (!subject.value.trim()) { subject.focus(); return; }
    await api("/api/tasks", { source: dest.value, subject: subject.value, due: due.value || null, notes: notes.value });
    $("#dialog").close();
    loaders.today();
  });
  showDialog(el("h3", {}, "New task"),
    el("label", { class: "field-label" }, "Title"), subject,
    el("label", { class: "field-label" }, "Due date"), due,
    el("label", { class: "field-label" }, "Create in"), dest,
    el("label", { class: "field-label" }, "Notes"), notes,
    el("div", { class: "row" }, el("button", { value: "cancel", class: "subtle" }, "Cancel"),
      el("button", { type: "button", class: "primary", onclick: save }, "Create task")));
  subject.focus();
}

function asanaDialog() {
  if (asanaConnected) {
    confirmDialog("Disconnect Asana", "Remove the saved Asana token from this PC?", "Disconnect").then((yes) =>
      yes && guarded(async () => { await api("/api/asana/disconnect", {}); loaders.today(); }));
    return;
  }
  const token = el("input", { type: "password", placeholder: "Paste your Asana personal access token", autocomplete: "off" });
  showDialog(el("h3", {}, "Connect Asana"),
    el("ol", { class: "muted" },
      el("li", {}, "Open Asana → click your profile picture → Settings"),
      el("li", {}, "Apps tab → Manage developer apps (or Developer console)"),
      el("li", {}, "Create new token → name it “Sonance Console” → copy it")),
    token,
    el("p", { class: "muted" }, "Stored in Windows Credential Manager, not in any file."),
    el("div", { class: "row" }, el("button", { value: "cancel", class: "subtle" }, "Cancel"),
      el("button", { type: "button", class: "primary", onclick: () => guarded(async () => {
        const r = await api("/api/asana/token", { token: token.value });
        showMessage("Asana connected", `Signed in as ${r.name}.`);
        loaders.today();
      }) }, "Connect")));
  token.focus();
}

// In a narrow card head the word is hidden (style.css .t-word) and the button is just ↻; the name stays for hover and screen readers.
function rescanLabel(btn, word) {
  btn.replaceChildren("↻", el("span", { class: "t-word" }, ` ${word}`));
  btn.title = word; btn.setAttribute("aria-label", word);
}

loaders.today = (refresh = false) => guarded(async () => {
  const btn = $("#today-refresh");
  btn.disabled = true; rescanLabel(btn, "Scanning…");
  loadTodayTeams();  // its own request: Teams shows even while Outlook is slow
  try {
    todayData = await api(`/api/today?refresh=${refresh}`);
    renderWeather(todayData.weather);
    renderAgenda(todayData.agenda);
    renderTasks(todayData.tasks);
    renderFollowups(todayData.followups);
    renderStats(todayData);
    renderSnoozedButton(todayData);
    updateTodayCounts(todayData);
    // Feature modules (static/<module>.js) can react to fresh Today data without editing this file.
    document.dispatchEvent(new CustomEvent("cc:today", { detail: todayData }));
  } finally {
    btn.disabled = false; rescanLabel(btn, "Rescan");
  }
});

$("#today-refresh").addEventListener("click", () => loaders.today(true));
$("#snoozed-btn").addEventListener("click", snoozedDialog);
$("#mail-snoozed").addEventListener("click", snoozedDialog);
$("#urgent-btn").addEventListener("click", urgentDialog);

// ---- small popup menus (⋯ on follow-up rows, task priority) ---------------------------------------------------
// role=menu under its button: arrow keys / Home / End move, Enter or Space picks, Esc and Tab close (focus goes
// back to the button). Closes on an outside click, any scroll or resize, and when the list under it re-renders.
let menuOpen = null;

function closeMenu(refocus = false) {
  if (!menuOpen) return;
  const { btn, menu } = menuOpen;
  menuOpen = null;
  menu.remove();
  btn.setAttribute("aria-expanded", "false");
  if (refocus && btn.isConnected) btn.focus();
}

function showMenu(btn, nodes, label) {
  closeMenu();
  // A menu of columns (Tools ▾): nodes are .cc-menu-col boxes of .cc-menu-sec sections (a heading and items); the
  // items are the buttons in them. Otherwise every node is an item.
  const cols = nodes.some((n) => n.classList.contains("cc-menu-col"));
  const menu = el("div", { class: cols ? "cc-menu cc-menu-cols" : "cc-menu", role: "menu", "aria-label": label }, nodes);
  for (const n of cols ? menu.querySelectorAll(".cc-menu-sec > button") : nodes) {
    if (!String(n.getAttribute("role") || "").startsWith("menuitem")) n.setAttribute("role", "menuitem");
    n.tabIndex = -1;
    n.classList.add("cc-menu-item");
  }
  document.body.append(menu);
  const r = btn.getBoundingClientRect(), mr = menu.getBoundingClientRect();
  menu.style.top = `${r.bottom + mr.height + 8 > innerHeight ? Math.max(8, r.top - mr.height - 4) : r.bottom + 4}px`;
  const x = btn.dataset.menuAlign === "left" ? r.left : r.right - mr.width;  // under the button, on its own side
  menu.style.left = `${Math.max(8, Math.min(innerWidth - mr.width - 8, x))}px`;
  btn.setAttribute("aria-expanded", "true");
  menuOpen = { btn, menu, at: performance.now() };
  const items = () => [...menu.querySelectorAll("[role^=menuitem]")].filter((b) => !b.disabled);
  menu.addEventListener("keydown", (e) => {
    const list = items(), i = list.indexOf(document.activeElement);
    const go = (j) => { e.preventDefault(); list[(j + list.length) % list.length]?.focus(); };
    if (e.key === "ArrowDown") go(i + 1);
    else if (e.key === "ArrowUp") go(i - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(list.length - 1);
    else if (cols && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {  // the first item of the next / previous column
      const colsOf = [...menu.querySelectorAll(".cc-menu-col")];
      const at = colsOf.findIndex((c) => c.contains(document.activeElement));
      const next = colsOf[(at + (e.key === "ArrowRight" ? 1 : -1) + colsOf.length) % colsOf.length];
      e.preventDefault();
      next?.querySelector("[role^=menuitem]:not(:disabled)")?.focus();
    }
    else if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); e.stopPropagation(); closeMenu(true); }
  });
  // Closes after the item's own handler (which may stop the click's propagation); if that opened a dialog, the
  // dialog keeps the focus.
  menu.addEventListener("click", (e) => {
    if (!e.target.closest("[role^=menuitem]")) return;
    const mine = menuOpen;
    setTimeout(() => { if (menuOpen === mine) closeMenu(!document.querySelector("dialog[open]")); });
  }, true);
  (menu.querySelector("[aria-checked=true]") || items()[0])?.focus();
}

function menuButton(label, name, build, cls = "icon subtle", align = "right") {
  const open = () => showMenu(btn, build(), name);
  const btn = el("button", { type: "button", class: cls, "aria-haspopup": "menu", "aria-expanded": "false", "aria-label": name, title: name,
    "data-menu-align": align,
    onclick: (e) => { e.stopPropagation(); menuOpen?.btn === btn ? closeMenu(true) : open(); },
    onkeydown: (e) => { if (e.key === "ArrowDown") { e.preventDefault(); open(); } } }, label);
  return btn;
}

document.addEventListener("pointerdown", (e) => { if (menuOpen && !menuOpen.menu.contains(e.target) && !menuOpen.btn.contains(e.target)) closeMenu(); }, true);
// (A scroll right after opening is the button being scrolled into view: ignored.)
document.addEventListener("scroll", (e) => { if (menuOpen && !menuOpen.menu.contains(e.target) && performance.now() - menuOpen.at > 250) closeMenu(); }, true);
window.addEventListener("resize", () => closeMenu());
window.addEventListener("blur", () => closeMenu());  // a click in a native view never reaches this page

// The Follow-ups lists (urgent people, important senders, snoozed, muted) sit behind one "Manage" menu so the
// Needs you card's head stays one row; each item clicks its button in #fu-manage, which keeps its own label and handler.
// (Today, 2026-12-03: Rescan is in the same ⋯ menu, so the card's head is its label, Triage and ⋯.)
$("#today-refresh").before(menuButton("⋯", "Manage follow-ups: lists and rescan",
  () => [...[...$("#fu-manage").querySelectorAll("button")].map((b) =>
    el("button", { type: "button", title: b.title, onclick: () => b.click() }, b.textContent)),
  el("button", { type: "button", title: "Read the follow-ups again", onclick: () => $("#today-refresh").click() }, "↻ Rescan")], "icon subtle t-more"));

// ---- Today's cards: Needs you / Schedule / Tasks ------------------------------------------------------------
// All show at once (they were tabs until 2026-10-28; the old remembered tab, cc.today.tab, is cleared). A stat tile
// or CC.todayTab(name) brings a card into view.
const TODAY_CARDS = { agenda: "#today-day", tasks: "#today-tasks", follow: "#today-needs" };
store.set("cc.today.tab", null);

function showTodayCard(name) {
  const card = TODAY_CARDS[name] && $(TODAY_CARDS[name]);
  if (!card) return;
  if (!$("#tab-today").classList.contains("active")) openTab("today");
  closeMenu();
  card.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

function setBadge(sel, n, text) {
  const b = $(sel);
  b.hidden = !n;
  b.textContent = n ? text : "";
}

function updateTodayCounts(d) {
  const agenda = Array.isArray(d.agenda) ? d.agenda : [];
  $("#agenda-count").textContent = d.agenda?.error ? "!" : agenda.filter((m) => !m.lunch && !m.canceled).length;
  const items = d.tasks?.items || [];
  const high = items.filter((t) => t.priority === "high").length;
  $("#tasks-count").textContent = items.length;
  setBadge("#tasks-high", high, `${high} high`);
  const { total, urgent } = followupCounts(d);
  $("#follow-count").textContent = d.followups?.error ? "!" : total;
  setBadge("#follow-urgent", urgent, `${urgent} urgent`);
}

$("#new-task").addEventListener("click", () => newTaskDialog());
$("#asana-btn").addEventListener("click", asanaDialog);
$("#new-task").before(menuButton("⋯", "More: tasks", () => [
  el("button", { type: "button", onclick: () => $("#asana-btn").click() }, `Asana: ${$("#asana-btn").textContent.replace(/^Asana\s*/, "") || "set up"}…`),
  el("button", { type: "button", onclick: () => newTaskDialog() }, "+ New task")], "icon subtle t-more"));
$("#muted-btn").addEventListener("click", mutedDialog);
setInterval(tickClock, 1000);
setInterval(() => { if ($("#tab-today").classList.contains("active")) loaders.today(); }, 120000);

// ---- settings from config (accent color, workday) -----------------------------

let appliedAccent = null;
function applyUi(ui) {
  if (!ui) return;
  const [ws, we] = (ui.workday || []).map((t) => { const [h, m] = String(t).split(":").map(Number); return h + (m || 0) / 60; });
  if (Number.isFinite(ws) && Number.isFinite(we) && we > ws) WORKDAY = { start: ws, end: we };
  const hex = /^#?([0-9a-f]{6})$/i.exec(ui.accent || "");
  if (hex && ui.accent !== appliedAccent) {
    const n = parseInt(hex[1], 16);
    const root = document.documentElement.style;
    root.setProperty("--accent", `#${hex[1]}`);
    root.setProperty("--accent-rgb", `${n >> 16} ${(n >> 8) & 255} ${n & 255}`);
    appliedAccent = ui.accent;
  }
}

async function openExternal(url) {
  await guarded(() => api("/api/open", { url }));
}

// ---- focus mode --------------------------------------------------------------

let focusInfo = { active: false };
function renderFocus(f) {
  focusInfo = f || { active: false };
  const chip = $("#focus-chip");
  if (focusInfo.active) {
    const mins = Math.max(0, Math.round((new Date(focusInfo.until) - new Date()) / 60000));
    chip.textContent = `Focus · ${mins >= 60 ? Math.floor(mins / 60) + "h " + (mins % 60) + "m" : mins + "m"}`;
    chip.className = "focus-chip small on";
    $("#focus-line").textContent = `▲ FOCUS MODE until ${timeOf(focusInfo.until)}${focusInfo.reason !== "manual" ? " · " + focusInfo.reason : ""} · only high-priority alerts pop up`;
  } else {
    chip.textContent = "Focus";
    chip.className = "focus-chip small subtle";
    $("#focus-line").textContent = "";
  }
}

async function setFocus(minutes) {
  await guarded(async () => renderFocus(await api("/api/focus", { minutes })));
}

function focusDialog() {
  const pick = (m) => el("button", { type: "button", class: m ? "primary" : "subtle", onclick: () => { $("#dialog").close(); setFocus(m); } },
    m === 0 ? "Turn off" : m < 60 ? `${m} min` : `${m / 60} hour${m > 60 ? "s" : ""}`);
  showDialog(el("h3", {}, "Focus mode"),
    el("p", { class: "muted" }, "While focus is on, only high-priority alerts pop up or play a sound. Everything still lands in the Alerts feed. A calendar event with “focus” in its title turns this on automatically."),
    focusInfo.active && el("p", { class: "good" }, `On until ${timeOf(focusInfo.until)}.`),
    el("div", { class: "row" }, pick(30), pick(60), pick(120), focusInfo.active && pick(0), el("button", { value: "cancel", class: "subtle" }, "Cancel")));
}
$("#focus-chip").addEventListener("click", focusDialog);

// ---- teams -------------------------------------------------------------------

let teamsUrl = "https://teams.microsoft.com/v2/";

function openTeamsChat(to, message) {
  const users = to.split(/[;,]/).map((s) => s.trim()).filter(Boolean).join(",");
  if (!users) { showMessage("Teams", "Enter at least one email address."); return; }
  openExternal(`msteams:/l/chat/0/0?users=${encodeURIComponent(users)}${message ? "&message=" + encodeURIComponent(message) : ""}`);
}

async function teamsLogin() {
  if (!await confirmDialog("Log in to Teams", "A browser window will open on Teams. Sign in (including MFA), wait until your chats load, then close that window. Console will then check your unread DMs and mentions every few minutes (read-only).", "Open browser")) return;
  guarded(() => api("/api/teams/login", {}));
}
// Teams alerts carry a deep link to the chat or message (action type "teams"): the whole chat in the Teams tab's
// web view when the desktop app has it (teamsview.js), else the Teams app.
alertActionTypes.teams = (act) => {
  const link = teamsLink(act.url);
  return link && CC.teamsWeb?.available
    ? el("button", { type: "button", class: "small", onclick: () => CC.teamsWeb.open(link) }, "Open chat")
    : linkButton(link || "msteams:", "Open in Teams");
};

// Counts from the background check (teams.py): DMs, group / meeting chats and @mentions unread; null = not readable.
const teamsPlural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
function teamsTip(s) {
  if (!s || s.badge == null) return s?.unread ? `${teamsPlural(s.unread, "unread item")} in Teams (details unavailable)` : "";
  return [teamsPlural(s.dms_unread || 0, "DM"), s.groups_unread ? teamsPlural(s.groups_unread, "group chat") : "",
    teamsPlural(s.mentions_unread || 0, "mention")].filter(Boolean).join(" · ");
}
// The number on the Teams tab: unread DMs + group chats + @mentions (the title count when details can't be read).
let teamsChecked = null;
function renderTeamsBadge(s) {
  const badge = $("#teams-badge");
  if (!badge) return;
  const n = !s || s.ok === false ? 0 : s.badge ?? s.unread ?? 0;
  badge.hidden = !n;
  badge.textContent = n > 99 ? "99+" : String(n);
  badge.closest("button").title = n ? teamsTip(s) : "";
  // a new background read while the Teams tab or Today is open: show it
  if (s?.checked && teamsChecked && s.checked !== teamsChecked && $("#tab-teams").classList.contains("active")) loaders.teams();
  if (s?.checked && teamsChecked && s.checked !== teamsChecked && $("#tab-today").classList.contains("active")) loadTodayTeams();
  teamsChecked = s?.checked || teamsChecked;
}

function teamsCounts(s) {
  const count = (n, label, cls = "") => el("div", { class: `teams-count ${n ? cls : ""}` },
    el("div", { class: "n" }, n ?? "–"), el("div", { class: "l" }, label));
  if (s.badge == null) {  // only the page title could be read
    return [el("div", { class: "teams-counts" }, count(s.unread, "unread in Teams", "hot")),
      s.ok !== false && s.checked && el("p", { class: "muted small" }, "DM and mention details unavailable on the last check; this is Teams' own unread total.")];
  }
  const others = [s.groups_unread ? teamsPlural(s.groups_unread, "group chat") : "", s.meetings_unread ? teamsPlural(s.meetings_unread, "meeting chat") : ""].filter(Boolean);
  return [el("div", { class: "teams-counts", role: "group", "aria-label": "Unread in Teams" },
      count(s.dms_unread, s.dms_unread === 1 ? "unread DM" : "unread DMs", "hot"),
      count(s.mentions_unread, s.mentions_unread === 1 ? "unread mention" : "unread mentions", "hot")),
    el("div", { class: "muted small" }, others.length ? `Also unread: ${others.join(", ")}` : "No unread group or meeting chats",
      s.unread != null ? ` · Teams total ${s.unread}` : "")];
}

// Recent DMs and @mentions (newest first). Links come from teams.py; only Teams deep links are opened.
const TEAMS_KIND = { dm: ["DM", "Direct message"], group: ["Group", "Group chat"], meeting: ["Meeting", "Meeting chat"], mention: ["Mention", "@mention of you"] };
const teamsLink = (u) => (typeof u === "string" && /^(msteams:\/l\/|https:\/\/teams\.microsoft\.com\/l\/)[^\s"<>\\]+$/.test(u) ? u : null);
// Opens a chat from a Recent row: the Teams tab's web view (CC.teamsWeb switches to the tab), else the Teams app.
const openTeamsRecent = (link) => (CC.teamsWeb ? CC.teamsWeb.open(link) : openExternal(link));
// today: the row is on the Today tab, where Open chat always goes to the Teams tab (CC.teamsWeb falls back by itself).
function teamsRecentRow(r, today = false) {
  const [label, about] = TEAMS_KIND[r.kind] || ["Teams", "Teams"];
  const link = teamsLink(r.link);
  if (today) return fuRow(r, {
    cls: `teams-row ${r.unread ? "unread" : ""} ${r.urgent ? "sev-urgent" : ""} ${link ? "teams-open" : ""}`,
    src: el("span", { class: `src src-teams tk-${TEAMS_KIND[r.kind] ? r.kind : "dm"}`, title: `Microsoft Teams · ${about}${r.unread ? " · unread" : ""}` }, label),
    who: r.who, whoTitle: r.where ? `${r.who} · ${r.where}` : r.who,
    subject: r.preview || (r.kind === "mention" ? "mentioned you" : "(no preview)"),
    about: [r.where && `in ${r.where}`, r.preview].filter(Boolean).join(": "),
    tags: [r.urgent && el("span", { class: "tag urgent" }, "Urgent"), r.count > 1 && el("span", { class: "tag teams-n", title: `${r.count} unread messages` }, r.count)],
    at: r.time,
    primary: link ? el("button", { type: "button", class: "small primary", title: "Open this chat in the Teams tab", "aria-label": `Open chat: ${r.who}`, onclick: () => openTeamsRecent(link) }, "Open chat")
      : el("button", { type: "button", class: "small alt", onclick: () => openTab("teams") }, "Teams"),
    quick: [],
  });
  return fuRow(r, {
    cls: `teams-row ${r.unread ? "unread" : ""} ${r.urgent ? "sev-urgent" : ""}`,
    src: el("span", { class: `src src-teams tk-${TEAMS_KIND[r.kind] ? r.kind : "dm"}`, title: `Microsoft Teams · ${about}${r.unread ? " · unread" : ""}` }, label),
    who: r.who, whoTitle: r.where ? `${r.who} · ${r.where}` : r.who,
    subject: r.preview || (r.kind === "mention" ? "mentioned you" : "(no preview)"),
    about: [r.where && `in ${r.where}`, r.preview].filter(Boolean).join(": "),
    tags: [r.urgent && el("span", { class: "tag urgent" }, "Urgent"), r.count > 1 && el("span", { class: "tag teams-n", title: `${r.count} unread messages` }, r.count),
      r.where && el("span", { class: "tag teams-where" }, r.where)],
    at: r.time,
    // the whole chat in the web view beside the list (teamsview.js) when the desktop app has it, else the Teams app
    primary: link && CC.teamsWeb?.available
      ? el("button", { type: "button", class: "small primary", title: "Open the whole chat here, to read and reply", "aria-label": `Open chat: ${r.who}`, onclick: () => CC.teamsWeb.open(link) }, "Open chat")
      : link
        ? el("button", { type: "button", class: "small alt", title: "Open this chat in the Teams app", "aria-label": `Open in Teams: ${r.who}`, onclick: () => openExternal(link) }, "Open")
        : el("button", { type: "button", class: "small alt", onclick: () => openExternal("msteams:") }, "Open Teams"),
    quick: [link && CC.teamsWeb?.available && el("button", { type: "button", class: "small subtle", title: "Open this chat in the Teams app (calls, meetings)", "aria-label": `Open in the Teams app: ${r.who}`, onclick: () => CC.teamsWeb.app(link) }, "App")],
  });
}
function renderTeamsRecent(t) {
  const s = t.state || {};
  const recent = Array.isArray(t.recent) ? t.recent : [];
  $("#teams-recent-note").textContent = t.read_at ? `read ${when(t.read_at)}` : "";
  const empty = !t.set_up ? "Log in to Teams to see your DMs and mentions here."
    : !t.read_at ? "Shows up after the next background check (or Check now)."
    : s.details === "unavailable" ? "Details unavailable on the last check (only Teams' unread total could be read)."
    : "No DMs or mentions in the last 3 days.";
  fill($("#teams-recent-list"), recent.map((r) => teamsRecentRow(r)), empty);
  const unread = recent.filter((r) => r.unread).length;
  $("#teams-recent-count").textContent = unread;
  $("#teams-recent-count").hidden = !unread;
  $("#teams-recent-count").title = `${unread} unread`;
  // a click anywhere on a row (not on its buttons) opens that chat in the web view too
  $("#teams-recent-list").querySelectorAll("li.teams-row").forEach((li, i) => {
    const link = teamsLink(recent[i]?.link);
    if (!link || !CC.teamsWeb?.available) return;
    li.classList.add("teams-open");
    li.addEventListener("click", (e) => { if (!e.target.closest("button, a, input")) CC.teamsWeb.open(link); });
  });
}
// The Teams tab's Recent list is collapsed unless Joe opened it (remembered per viewer); Today shows the newest ones.
$("#teams-recent").open = store.get("cc.teams.recentOpen") === "1";
$("#teams-recent").addEventListener("toggle", (e) => store.set("cc.teams.recentOpen", e.currentTarget.open ? "1" : null));

// Today: the newest Recent DMs and mentions under the main panel (GET /api/teams/recent: the background read only,
// no Outlook). A row, or its Open chat, opens that chat in the Teams tab.
const TODAY_TEAMS_MAX = 6;
let todayTeamsSeq = 0;
async function loadTodayTeams() {
  const seq = ++todayTeamsSeq;
  let t;
  try { t = await api("/api/teams/recent"); } catch (e) {
    if (seq === todayTeamsSeq) fill($("#today-teams-list"), [el("li", { class: "err" }, e.message)], "");
    return;
  }
  if (seq !== todayTeamsSeq) return;
  // Today shows only what's unread (Joe's call 2026-12-03: "unread DMs from Teams"); the Teams tab keeps the rest.
  const recent = (Array.isArray(t.recent) ? t.recent : []).filter((r) => r.unread).slice(0, TODAY_TEAMS_MAX);
  const unread = (t.recent || []).filter((r) => r.unread).length;
  $("#today-teams-count").textContent = unread;
  $("#today-teams-count").hidden = !unread;
  $("#today-teams-count").title = `${unread} unread`;
  const empty = !t.set_up ? "Not connected: log in on the Teams tab." : !t.read_at ? "Shows up after the next Teams check." : "Nothing unread in Teams.";
  fill($("#today-teams-list"), recent.map((r) => teamsRecentRow(r, true)), empty);
  $("#today-teams-list").querySelectorAll("li.teams-row").forEach((li, i) => {
    const link = teamsLink(recent[i]?.link);
    if (link) li.addEventListener("click", (e) => { if (!e.target.closest("button, a, input")) openTeamsRecent(link); });
  });
}
$("#today-teams-all").addEventListener("click", () => openTab("teams"));

loaders.teams = () => guarded(async () => {
  const t = await api("/api/teams");
  teamsUrl = t.url;
  const s = t.state || {};
  const box = $("#teams-status");
  renderTeamsRecent(t);
  if (!t.set_up) {
    box.replaceChildren(el("div", { class: "panel-label" }, "TEAMS STATUS"),
      el("p", {}, "Not connected yet. Log in once and Console will watch your Teams unread DMs and mentions in the background."),
      el("div", { class: "row" }, el("button", { class: "primary", onclick: teamsLogin }, "Log in to Teams")));
  } else {
    // (replaceChildren would print a false as text, unlike el(): leave the gaps out)
    box.replaceChildren(...[el("div", { class: "panel-label" }, "TEAMS STATUS"),
      ...teamsCounts(s),
      el("div", { class: "muted" }, s.checked ? `Checked ${when(s.checked)}` : "First check pending"),
      s.ok === false && el("p", { class: "err" }, s.error),
      el("div", { class: "row" },
        el("button", { class: "small", onclick: (e) => { e.target.disabled = true; e.target.textContent = "Checking…"; guarded(() => api("/api/teams/check", {})).then(loaders.teams); } }, "Check now"),
        el("button", { class: "small alt", onclick: () => openExternal("msteams:") }, "Open Teams app"),
        el("button", { class: "small subtle", onclick: teamsLogin }, s.login_needed ? "Log in again" : "Re-login"))].filter(Boolean));
  }
  const act = t.activity;
  if (act.error) fill($("#teams-activity"), [el("li", { class: "err" }, act.error)], "");
  else fill($("#teams-activity"), act.map((m) => el("li", { class: m.unread ? "unread" : "" },
    el("div", { class: "grow" }, el("div", { class: "title" }, m.subject), el("div", { class: "muted" }, when(m.received))),
    el("div", { class: "actions" }, viewMail(m.id)))),
    "No Teams emails yet. In Teams: Settings → Notifications → turn on email for missed activity.");
});
$("#teams-refresh").addEventListener("click", loaders.teams);
$("#teams-send").addEventListener("click", () => openTeamsChat($("#teams-to").value, $("#teams-msg").value));

// ---- command palette (Ctrl+K) ------------------------------------------------

const pal = { items: [], active: 0, mail: [], other: null, seq: 0, timer: null };

const extraPaletteSources = [];

function paletteSources() {
  const out = [];
  const add = (group, label, hint, run) => out.push({ group, label, hint: hint || "", run });
  for (const source of extraPaletteSources) {
    try { for (const i of source() || []) add(i.group || "Commands", i.label, i.hint, i.run); } catch { /* module not ready */ }
  }
  const order = /^#?(\d{7,10})$/.exec($("#palette-input").value.trim());
  if (order) add("Commands", `Look up order ${order[1]}`, "SQL", () => orderDialog(order[1]));
  add("Commands", "Show snoozed", "snoozes + no-reply reminders", snoozedDialog);
  add("Commands", "Urgent people", "who counts as urgent", urgentDialog);
  // "Go to <tab>" for every tab in both nav groups (module tabs included), each landing in its own pane.
  for (const b of document.querySelectorAll(".nav-group button[data-tab]")) {
    const label = `Go to ${b.dataset.label || b.textContent.trim()}`;
    if (!out.some((i) => i.label === label)) add("Commands", label, `${sectionName(b.closest(".nav-group").dataset.pane)} tab`, () => openTab(b.dataset.tab));
  }
  if (!splitToggleHidden()) add("Commands", layout.split ? "Single pane" : "Split panes", "layout", () => $("#layout-toggle").click());
  if (!SIDE) add("Commands", "Layout…", "panes, which tabs go where, their order, the menu", () => layoutDialog());
  if (SIDE && layout.split) add("Commands", "Flip sides", "swap the side window's left and right", flipSides);
  if (focusReady()) {
    add("Commands", "Work | Work: pick two tabs side by side…", "any two WORK tabs", workPairDialog);
    if (focusOn()) {
      const s = focusSides();
      add("Commands", "Leave Work | Work", `${labelOf(s.left)} | ${labelOf(s.right)}`, () => setFocusLayout(false));
      add("Commands", "Swap sides", `${labelOf(s.right)} left, ${labelOf(s.left)} right`, swapSides);
    } else {
      add("Commands", `Work | Work: ${labelOf(layout.pair.left)} | ${labelOf(layout.pair.right)}`, "the last pair", () => setFocusLayout(true));
      const here = homeOf(layout.active.work) === "work" ? layout.active.work : null;  // beside the WORK tab open now
      for (const id of here ? workTabs().filter((t) => t !== here) : []) {
        add("Commands", `Side by side: ${labelOf(id)} | ${labelOf(here)}`, "Work | Work", () => setFocusLayout(true, { left: id, right: here }));
      }
      if (workTabs().includes(FOCUS_LEFT) && workTabs().includes(FOCUS_RIGHT)) add("Commands", `Focus layout: ${labelOf(FOCUS_LEFT)} + ${labelOf(FOCUS_RIGHT)}`, `Work | Work: ${labelOf(FOCUS_LEFT)} left, ${labelOf(FOCUS_RIGHT)} right`, () => setFocusLayout(true, { left: FOCUS_LEFT, right: FOCUS_RIGHT }));
    }
  }
  for (const p of proj.list) add("Projects", `Work on: ${p.name}`, p.path, () => { setActiveProject(p.path); openTab("vscode"); });
  add("Commands", "New task", "Outlook or Asana", () => newTaskDialog());
  add("Commands", "Rescan follow-ups", "", () => { openTab("today"); loaders.today(true); });
  add("Commands", "Block time on calendar", "a busy appointment in Outlook", () => scheduleDialog(null));
  add("Commands", "Focus 30 minutes", "mute non-urgent alerts", () => setFocus(30));
  add("Commands", "Focus 1 hour", "mute non-urgent alerts", () => setFocus(60));
  add("Commands", "Focus 2 hours", "mute non-urgent alerts", () => setFocus(120));
  if (focusInfo.active) add("Commands", "Focus off", "", () => setFocus(0));
  add("Commands", "Send a Teams message", "", () => { openTab("teams"); $("#teams-to").focus(); });
  add("Commands", "Open Teams app", "", () => openExternal("msteams:"));
  add("Commands", "Mark all alerts read", "", () => guarded(async () => { await api("/api/alerts/read", {}); refresh(); }));
  add("Commands", "Reload config", "config.yaml", () => guarded(async () => { await api("/api/reload", {}); showMessage("Reloaded", "config.yaml was reloaded."); }));
  add("Commands", asanaConnected ? "Disconnect Asana" : "Connect Asana", "", asanaDialog);
  if (todayData) {
    const now = new Date();
    const agenda = Array.isArray(todayData.agenda) ? todayData.agenda : [];
    const next = agenda.find((m) => m.join_url && new Date(m.end) > now);
    if (next) add("Commands", `Join next meeting: ${next.subject}`, timeOf(next.start), () => joinMeeting(next.join_url));
    for (const m of agenda) add("Agenda", m.subject, timeOf(m.start), () => guarded(() => api("/api/outlook/open", { id: m.id })));
    for (const m of agenda.filter((m) => !m.lunch && !m.canceled && new Date(m.end) > now)) add("Agenda", `Prep: ${m.subject}`, timeOf(m.start), () => prepDialog(m.id, m));
    for (const t of todayData.tasks.items) add("Tasks", t.subject, dueText(t.due), () => t.url ? openExternal(t.url) : guarded(() => api("/api/outlook/open", { id: t.id })));
    const f = todayData.followups.error ? {} : todayData.followups;
    const seenFu = new Set();  // a message can be in two groups (e.g. needs a reply and flagged): list it once
    for (const m of [...(f.urgent_reply || []), ...(f.back || []), ...(f.needs_reply || []), ...(f.teams_reply || []), ...(f.flagged || []), ...(f.unread_vip || [])]) {
      if (!m || seenFu.has(m.id)) continue;
      seenFu.add(m.id);
      add("Follow-ups", m.subject, m.sender_name, () => { openTab("mail"); showMail(m.id); });
      out[out.length - 1].id = m.id;
    }
  }
  // Found by the server for what's typed (/api/search): meetings beyond today, Teams chats, Pulse tickets, mail.
  const o = pal.other || {};
  const todayIds = new Set((todayData?.agenda || []).map((m) => m.id));
  for (const m of o.meetings || []) {
    if (todayIds.has(m.id)) continue;  // already under Agenda
    const start = new Date(m.start);
    add("Meetings", m.subject, `${dayTime(start)}${m.location ? " · " + m.location : ""}`, () => guarded(() => api("/api/outlook/open", { id: m.id })));
  }
  for (const t of o.teams || []) {
    const link = teamsLink(t.link);
    const kind = (TEAMS_KIND[t.kind] || ["Teams"])[0];
    add("Teams", `${t.who}${t.where ? " · " + t.where : ""}`, `${kind}${t.unread ? " · unread" : ""} · ${String(t.preview || "").slice(0, 70)}`,
      () => (link ? openTeamsRecent(link) : openTab("teams")));
  }
  for (const t of o.pulse || []) {
    add("Pulse tickets", `${t.ticket_no ? "#" + t.ticket_no + " " : ""}${t.title}`, `${t.status || ""}${t.mine ? " · yours" : ""}`,
      () => (t.url ? (CC.pulseSite ? CC.pulseSite.open(t.url) : openExternal(t.url)) : openTab("pulse-feedback")));
  }
  const fuIds = new Set(out.filter((i) => i.group === "Follow-ups").map((i) => i.id));
  for (const m of pal.mail) {
    if (fuIds.has(m.id)) continue;
    add("Mail", m.subject, `${m.folder === "Sent" ? "to " + m.to : m.sender_name} · ${when(m.received)}`, () => { openTab("mail"); showMail(m.id); });
  }
  return out;
}

const SERVER_GROUPS = new Set(["Mail", "Meetings", "Teams", "Pulse tickets"]);
function paletteScore(item, words) {
  if (!words.length) return item.group === "Commands" ? 1 : 0;
  if (SERVER_GROUPS.has(item.group)) return 0.5;  // already matched by the server
  const text = `${item.label} ${item.hint}`.toLowerCase();
  if (!words.every((w) => text.includes(w))) return 0;
  return 2 - text.indexOf(words[0]) / 200 + (item.group === "Commands" ? 0.3 : 0);
}

function renderPalette() {
  const q = $("#palette-input").value.trim().toLowerCase();
  const words = q.split(/\s+/).filter(Boolean);
  pal.items = paletteSources().map((i) => ({ ...i, score: paletteScore(i, words) })).filter((i) => i.score > 0)
    .sort((a, b) => b.score - a.score).slice(0, 60);
  const order = ["Commands", "Projects", "Agenda", "Tasks", "Follow-ups", "Meetings", "Teams", "Pulse tickets", "Pulse", "Toolkit", "SQL", "Mail"];
  const rank = (g) => (order.includes(g) ? order.indexOf(g) : order.length - 1);  // unknown module groups before Mail
  pal.items.sort((a, b) => rank(a.group) - rank(b.group));
  pal.active = Math.min(pal.active, Math.max(0, pal.items.length - 1));
  const rows = [];
  let group = null;
  pal.items.forEach((item, i) => {
    if (item.group !== group) { group = item.group; rows.push(el("li", { class: "group" }, group)); }
    rows.push(el("li", { class: `item ${i === pal.active ? "active" : ""}`, onclick: () => runPalette(i), onmousemove: () => { if (pal.active !== i) { pal.active = i; renderPalette(); } } },
      el("span", { class: "label" }, item.label), el("span", { class: "hint" }, item.hint)));
  });
  if (!rows.length) rows.push(el("li", { class: "group" }, pal.searching ? "Searching mail…" : "No matches"));
  else if (pal.searching) rows.push(el("li", { class: "group" }, "Searching mail…"));
  $("#palette-results").replaceChildren(...rows);
  $("#palette-results .item.active")?.scrollIntoView({ block: "nearest" });
}

function searchMail(q) {
  clearTimeout(pal.timer);
  pal.mail = [];
  pal.other = null;
  const seq = ++pal.seq;
  pal.searching = q.length >= 3;
  if (!pal.searching) return;
  pal.timer = setTimeout(() => {
    const redraw = () => { if (seq === pal.seq && $("#palette").classList.contains("open")) renderPalette(); };
    const enc = encodeURIComponent(q);
    // the quick sources first (Teams, Pulse, meetings), then Outlook's text search
    api(`/api/search?scope=other&q=${enc}`).then((r) => { if (seq === pal.seq) { pal.other = r; redraw(); } }).catch(() => {});
    api(`/api/search?scope=mail&q=${enc}`).then((r) => { if (seq === pal.seq) pal.mail = r.mail || []; })
      .catch(() => { /* Outlook closed: the rest still works */ })
      .finally(() => { if (seq === pal.seq) { pal.searching = false; redraw(); } });
  }, 300);
}

function openPalette() {
  $("#palette").classList.add("open");
  $("#palette-input").value = "";
  pal.active = 0; pal.mail = []; pal.searching = false; pal.seq++;
  renderPalette();
  $("#palette-input").focus();
}
function closePalette() { $("#palette").classList.remove("open"); }
function runPalette(i) {
  const item = pal.items[i];
  if (!item) return;
  closePalette();
  item.run();
}

$("#search-btn").addEventListener("click", openPalette);
$("#palette").addEventListener("click", (e) => { if (e.target.id === "palette") closePalette(); });
$("#palette-input").addEventListener("input", (e) => { pal.active = 0; searchMail(e.target.value.trim()); renderPalette(); });
$("#palette-input").addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown") { pal.active = Math.min(pal.active + 1, pal.items.length - 1); renderPalette(); e.preventDefault(); }
  else if (e.key === "ArrowUp") { pal.active = Math.max(pal.active - 1, 0); renderPalette(); e.preventDefault(); }
  else if (e.key === "Enter") { runPalette(pal.active); e.preventDefault(); }
  else if (e.key === "Escape") closePalette();
});
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    if (modalOpen()) return;  // never open the palette behind a modal
    $("#palette").classList.contains("open") ? closePalette() : openPalette();
  }
});

// ---- status + polling --------------------------------------------------------

let lastUnread = -1;
async function refresh() {
  try {
    const [{ unread }, st] = await Promise.all([api("/api/alerts?unread_only=true"), api("/api/status")]);
    $("#badge").hidden = unread === 0;
    $("#badge").textContent = unread;
    document.title = unread ? `(${unread}) Sonance Console` : "Sonance Console";
    applyUi(st.ui);
    renderFocus(st.focus);
    if (st.online_since !== onlineSince) { onlineSince = st.online_since || null; renderOnline(); }
    const sites = Object.values(st.websites).filter(Boolean);
    const sitesOk = sites.every((s) => s.ok);
    const dot = (state) => el("span", { class: `dot ${state === undefined ? "" : state ? "ok" : "bad"}` });
    const item = (state, name) => el("span", { title: `${name}: ${state === undefined ? "not checked" : state ? "OK" : "problem"}` },
      dot(state), el("span", { class: "status-name" }, name));
    // The health light (health.py): one dot for everything; a click lists what's behind it (health.js).
    if (st.health && CC.health) {
      const h = st.health;
      const label = h.issues ? `${h.issues} issue${h.issues === 1 ? "" : "s"}` : "All OK";
      const tip = h.issues ? `Health: ${h.names.join(", ")}. Click for details.` : "Health: everything's working. Click for details.";
      $("#status").replaceChildren(el("button", { type: "button", class: `health-chip h-${h.state}`, title: tip,
        "aria-label": `Health: ${label}`, onclick: () => CC.health.open() },
        el("span", { class: `dot ${h.state === "ok" ? "ok" : h.state}` }), el("span", { class: "status-name" }, label)));
    } else {
      $("#status").replaceChildren(
        item(st.outlook ? st.outlook.ok : undefined, "Outlook"),
        item(st.teams ? st.teams.ok : undefined, "Teams"),
        ...(sites.length ? [item(sitesOk, "Websites")] : []));
    }
    renderTeamsBadge(st.teams);
    renderWindowControls(st);
    if (unread !== lastUnread && $("#tab-alerts").classList.contains("active")) loaders.alerts();
    lastUnread = unread;
  } catch { $("#status").textContent = "Server not reachable"; }
}

// ---- window controls (desktop app: frameless window) ------------------------------

let isFullscreen = null, windowStateAsked = false;
function renderWindowControls(st) {
  const desktop = st.desktop === true && !SIDE;  // the side window has Windows' own frame and buttons
  $("#win-controls").hidden = !desktop;
  if (!desktop) { setDragRegions(false); return; }
  if (!windowStateAsked) {
    windowStateAsked = true;
    api("/api/window/state").then((ws) => setFullscreenUi(!!ws.fullscreen)).catch(() => setFullscreenUi(false));
  }
}
// The frameless window drags by the header's empty parts (never its buttons), and only when not full screen.
// The empty parts of the top strip, and the rail's brand (where the old logo was), move the window.
const DRAG_PARTS = "header, header .next-meeting, header .header-right, .rail-brand, .rail-brand *";
function setDragRegions(on) {
  document.querySelectorAll(DRAG_PARTS).forEach((n) => n.classList.toggle("pywebview-drag-region", on));
}
function setFullscreenUi(on) {
  isFullscreen = !!on;
  setDragRegions(!isFullscreen && !$("#win-controls").hidden);
  const b = $("#win-full");
  b.textContent = isFullscreen ? "❐" : "⛶";
  b.title = isFullscreen ? "Leave full screen (F11)" : "Full screen (F11)";
  b.setAttribute("aria-label", isFullscreen ? "Leave full screen" : "Full screen");
  b.setAttribute("aria-pressed", String(isFullscreen));
}
async function toggleFullscreen() {
  await guarded(async () => { const r = await api("/api/window/fullscreen", {}); setFullscreenUi(r.fullscreen); });
}
$("#win-lock").addEventListener("click", async () => {
  if (!await confirmDialog("Lock Console?", `${CC.meetingTab?.inMeeting ? "The meeting in the Meeting tab ends. " : ""}You'll need Windows Hello to get back in. Alerts keep running.`, "Lock")) return;
  // The server drops the session and the window switches itself to the local lock screen.
  await guarded(() => api("/api/session/lock", {}));
});
// Restart and Close: a confirm, then a full-window overlay while the app goes (native views hide under it).
async function appExit(path, title, text, verb, doing) {
  if (CC.meetingTab?.inMeeting) text = `A Teams meeting is open in the Meeting tab: this ends it. ${text}`;
  if (!await confirmDialog(title, text, verb)) return;
  const overlay = el("div", { class: "restart-overlay", role: "status", "aria-live": "assertive" },
    el("div", { class: "restart-box" }, el("img", { class: "restart-mark", src: "/static/console-logo.svg", alt: "" }), el("div", {}, doing)));
  document.body.append(overlay);
  try { await api(path, {}); } catch (e) { overlay.remove(); showMessage(verb, e.message); }
}
const restartApp = () => appExit("/api/app/restart", "Restart Console?",
  "The app closes and opens again. Docked VS Code windows step out and dock again (Claude chats keep running); SSMS goes back to a normal window.",
  "Restart", "Restarting…");
const quitApp = () => appExit("/api/app/quit", "Close Console?",
  "Console closes completely. Alerts, reminders and the Teams reader stop until you start it again. Docked VS Code and SSMS go back to normal windows (nothing is closed).",
  "Close", "Closing…");
$("#win-restart").addEventListener("click", restartApp);
// ⏻ (where ✕ was): close the app for real, after a confirm. Minimize, full screen and Restart have their own buttons.
$("#win-power").addEventListener("click", quitApp);
// Buttons in the header must never start a window drag: stop their mousedown before pywebview's body listener.
// Full screen (Joe's call 2026-11-19): the header's empty space drags the window to another screen; Windows moves it
// (desktop.drag) and it fills the screen it's dropped on. Only the DRAG_PARTS themselves (a mouse-down on the status
// text or the meeting chip's text doesn't move it); a double-click doesn't start a second drag.
document.querySelector("header").addEventListener("mousedown", (e) => {
  if (e.target.closest("button, input, select, textarea, a, [tabindex]")) { e.stopPropagation(); return; }
  if (!isFullscreen || $("#win-controls").hidden || e.button !== 0 || e.detail > 1 || !e.target.matches(DRAG_PARTS)) return;
  e.preventDefault();  // no text selection while it moves
  api("/api/window/drag", {}).catch(() => {});
});
$("#win-min").addEventListener("click", () => guarded(() => api("/api/window/minimize", {})));
$("#win-full").addEventListener("click", toggleFullscreen);
document.addEventListener("keydown", (e) => {
  if (e.key !== "F11" || $("#win-controls").hidden) return;
  e.preventDefault();
  toggleFullscreen();
});

// The background motion holds still while the window doesn't have the focus: typing in the docked VS Code, a site
// view or another app (style.css, .cc-blurred).
const markFocus = () => document.documentElement.classList.toggle("cc-blurred", !document.hasFocus());
window.addEventListener("focus", markFocus);
window.addEventListener("blur", markFocus);
markFocus();

tickClock();
loadProjectList();
refresh().then(() => loaders.today());
setInterval(refresh, 5000);


// ---- plug-in API for feature modules (static/<module>.js) ----------------------
// A module adds its own tab and palette entries without editing this file:
//   CC.registerTab({ id: "toolkit", label: "Toolkit", render(section) {...}, onShow() {...} })
//   CC.addPaletteSource(() => [{ group: "Toolkit", label: "...", hint: "...", run() {...} }])
// ---- side window: a second window for another screen with the tabs pinned to it (Joe's call 2026-11-04) ----------
// Main window: ⧉ Side in the header (with two screens, or while it's open) and Ctrl+K open or close it; after a Lock
// or a restart the dashboard opens it again if it was open. Side window: 📌 Pin picks its tabs (security.SIDE_TABS).
const SIDE_LABELS = { today: "Today", alerts: "Alerts", mail: "Mail", calendar: "Calendar", teams: "Teams (list)",
  "pulse-feedback": "Pulse Feedback", pulse: "Pulse (the site)", personal: "Personal", toolkit: "Toolkit", websites: "Websites (Okta and your sites)",
  outlook: "Outlook (whole app: Mail & Calendar)" };
let sideInfo = null;
async function loadSide() {
  try { sideInfo = await api("/api/window/side"); } catch { sideInfo = null; }
  if (!SIDE && sideInfo) {
    const was = workScreenOn();
    ws.sideShown = !!sideInfo.shown;
    // the side window closed by its X (no longer wanted): WORK full screen ends and its pins go back
    if (ws.cur && sideInfo.available && !sideInfo.open) await setWorkScreen(false);
    else if (was !== workScreenOn() && layout.ready) runLoaders(applyLayout());
  }
  sideServerPanes = sideInfo?.panes || {};
  if (SIDE) {
    side.tabs = new Set(sideInfo?.tabs || []);
    side.ready = true;
    if (layout.ready) runLoaders(applyLayout());
    renderSideEmpty();
  }
  renderSideButton();
  return sideInfo;
}
async function setSidePins(tabs, extra = {}) {
  await guarded(async () => {
    sideInfo = await api("/api/window/side", { tabs, ...extra });
    sideServerPanes = sideInfo.panes || {};
    if (SIDE) {
      side.tabs = new Set(sideInfo.tabs);
      runLoaders(applyLayout());
      renderSideEmpty();
    }
  });
  renderSideScreenDialog();
}

// ---- Tools > Side screen… (Joe's call 2026-12-10: "the side screen should be its own list of comms but then allow from
// the tools set to set the side screen up how ever the user wants. comms and work or comms and comms"): what's on the
// side screen and on which side, from either window. COMMS | COMMS is the default (all the COMMS tabs, Outlook and
// Calendar on the right); COMMS | WORK puts the WORK tabs that can go there (Toolkit, Websites) on the right. VS Code,
// SQL and ScreenConnect stay in the main window (docked apps). Applies at once.
const SIDE_COMMS = ["today", "alerts", "outlook", "calendar", "teams", "pulse-feedback", "pulse", "personal"];
const SIDE_WORK = ["toolkit", "websites"];
let sideScreenBody = null;
function sideScreenDialog() {
  sideScreenBody = el("div", { class: "lo-body" });
  showDialog(el("h3", {}, "Side screen"), sideScreenBody,
    el("div", { class: "row" },
      !SIDE && sideInfo?.available ? el("button", { type: "button", class: "subtle", onclick: () => setSideOpen(!sideInfo?.shown).then(renderSideScreenDialog) },
        sideInfo?.shown ? "Close the side window" : "Open the side window") : null,
      el("span", { class: "spacer" }),
      el("button", { value: "done", class: "primary" }, "Done")));
  $("#dialog").classList.add("lo-dialog");
  loadSide().then(renderSideScreenDialog);
}
function renderSideScreenDialog() {
  if (!sideScreenBody || !sideScreenBody.isConnected || !sideInfo) return;
  const pinnable = (sideInfo.pinnable || []).filter((id) => id !== "outlook" || sideInfo.available);
  const tabs = (sideInfo.tabs || []).filter((id) => pinnable.includes(id));
  const panesNow = () => Object.fromEntries(tabs.map((id) => [id, sideSideOf(id)]));
  const label = (id) => SIDE_LABELS[id] || labelOf(id);
  const set = (nextTabs, panes, extra = {}) => setSidePins(nextTabs, { panes, ...extra });
  const preset = (work) => {
    const comms = SIDE_COMMS.filter((id) => pinnable.includes(id));
    const w = work ? SIDE_WORK.filter((id) => pinnable.includes(id)) : [];
    const panes = Object.fromEntries([...comms.map((id) => [id, work ? "left" : (SIDE_RIGHT.has(id) ? "right" : "left")]), ...w.map((id) => [id, "right"])]);
    return set([...comms, ...w], panes, { full_teams: true });
  };
  const isWork = tabs.some((id) => SIDE_WORK.includes(id) && sideSideOf(id) === "right") && tabs.filter((id) => sideSideOf(id) === "right").every((id) => SIDE_WORK.includes(id));
  const row = (id) => el("li", {},
    el("span", { class: "lo-name" }, label(id), el("span", { class: "muted" }, SIDE_WORK.includes(id) ? " · WORK" : " · COMMS")),
    el("button", { type: "button", class: "small subtle", title: sideSideOf(id) === "left" ? "Move to the right" : "Move to the left",
      "aria-label": `Move ${label(id)} to the ${sideSideOf(id) === "left" ? "right" : "left"}`,
      onclick: () => set(tabs, { ...panesNow(), [id]: sideSideOf(id) === "left" ? "right" : "left" }) }, sideSideOf(id) === "left" ? "→" : "←"),
    el("button", { type: "button", class: "small subtle", title: "Take it off the side screen", "aria-label": `Take ${label(id)} off the side screen`,
      onclick: () => set(tabs.filter((t) => t !== id), Object.fromEntries(Object.entries(panesNow()).filter(([t]) => t !== id))) }, "✕"));
  const column = (pane) => {
    const list = tabs.filter((id) => sideSideOf(id) === pane);
    return el("div", { class: "lo-col" },
      el("div", { class: "lo-col-head" }, el("span", { class: "field-label" }, pane === "left" ? "Left" : "Right")),
      list.length ? el("ol", { class: "lo-tabs" }, list.map(row)) : el("p", { class: "muted lo-empty" }, "Nothing here: the other side fills the screen."));
  };
  const rest = pinnable.filter((id) => !tabs.includes(id));
  sideScreenBody.replaceChildren(...[
    el("div", { class: "lo-row" }, el("span", { class: "field-label" }, "Set up as"),
      el("div", { class: "lo-seg", role: "radiogroup", "aria-label": "Set up as" },
        el("button", { type: "button", role: "radio", "aria-checked": String(!isWork), class: !isWork ? "on" : "",
          title: "All the COMMS tabs: Teams and the rest on the left, Outlook and Calendar on the right", onclick: () => preset(false) }, "COMMS | COMMS"),
        el("button", { type: "button", role: "radio", "aria-checked": String(isWork), class: isWork ? "on" : "",
          title: "COMMS on the left, Toolkit and Websites on the right", onclick: () => preset(true) }, "COMMS | WORK"))),
    sideInfo.available ? el("label", { class: "lo-row lo-show" },
      el("input", { type: "checkbox", checked: !!sideInfo.full_teams, disabled: !tabs.includes("teams"),
        onchange: (e) => set(tabs, panesNow(), { full_teams: e.target.checked }) }), "Teams: the whole app on the side screen (its Teams tab)") : null,
    el("p", { class: "muted lo-help" }, "Any tab on either side, or all on one. → / ← move a tab across, ✕ takes it off. VS Code, SQL and ScreenConnect stay in the main window."),
    el("div", { class: "lo-cols" }, column("left"), column("right")),
    rest.length ? el("div", { class: "lo-row ss-add" }, el("span", { class: "field-label" }, "Add"),
      rest.map((id) => el("span", { class: "ss-add-one" }, el("span", {}, label(id)),
        el("button", { type: "button", class: "small subtle", title: `Add ${label(id)} on the left`, onclick: () => set([...tabs, id], { ...panesNow(), [id]: "left" }) }, "Left"),
        el("button", { type: "button", class: "small subtle", title: `Add ${label(id)} on the right`, onclick: () => set([...tabs, id], { ...panesNow(), [id]: "right" }) }, "Right")))) : null,
  ].filter(Boolean));
}
async function setSideOpen(open) {
  await guarded(async () => { sideInfo = await api("/api/window/side", { open }); renderSideButton(); });
}
// WORK full screen on: the side window gets the COMMS tabs (Teams and Outlook whole) and opens; off: its pins from
// before come back, and it closes again if it wasn't open.
async function setWorkScreen(on) {
  if (SIDE) return;
  if (on) {
    if (!sideInfo?.available) { toast("WORK full screen needs the desktop app"); return; }
    if ((sideInfo.monitors || 1) < 2 && !sideInfo.shown) { toast("WORK full screen needs a second screen for COMMS"); return; }
    const prev = ws.cur?.prev || { tabs: sideInfo.tabs || [], full: !!sideInfo.full_teams, open: !!sideInfo.shown };
    const pins = WS_SIDE_TABS.filter((t) => (sideInfo.pinnable || WS_SIDE_TABS).includes(t));
    await guarded(async () => {
      sideInfo = await api("/api/window/side", { tabs: pins, full_teams: true, open: true });
      ws.cur = { on: true, prev };
      saveWorkScreen();
    });
  } else {
    if (!ws.cur) return;
    const prev = ws.cur.prev || {};
    ws.cur = null;
    saveWorkScreen();
    await guarded(async () => {
      const pinnable = sideInfo?.pinnable || [];
      const body = { tabs: (Array.isArray(prev.tabs) ? prev.tabs : []).filter((t) => pinnable.includes(t)), full_teams: !!prev.full };
      if (!prev.open && sideInfo?.shown) body.open = false;
      sideInfo = await api("/api/window/side", body);
    });
  }
  ws.sideShown = !!sideInfo?.shown;
  ws.peek = false;
  renderSideButton();
  runLoaders(applyLayout());
}
const workScreenItem = () => (sideInfo?.available && (sideInfo.monitors > 1 || ws.cur)) ? {
  label: ws.cur ? "WORK full screen: turn off" : "WORK full screen, COMMS on the side screen",
  hint: ws.cur ? "COMMS comes back here; the side window's pins go back" : "COMMS tabs move to the side window on your other screen",
  run: () => setWorkScreen(!ws.cur),
} : null;
if (!SIDE) setInterval(() => { if (ws.cur && !document.hidden) loadSide(); }, 10000);  // a screen gone or back

function renderSideEmpty() {
  if (!SIDE) return;
  let note = $("#side-empty");
  if (side.tabs.size) { note?.remove(); return; }
  if (!note) {
    note = el("div", { id: "side-empty", class: "side-empty panel" },
      el("h2", {}, "Side window"),
      el("p", {}, "Pin the tools you want on this screen: Mail, Teams, Calendar, Alerts, Today and more. They stay in the main window too."),
      el("button", { type: "button", class: "primary", onclick: () => $("#side-pin")?.click() }, "📌 Pin tabs"));
    $("#workspace").append(note);
  }
}
// Outlook only in the desktop app (it docks classic Outlook); "Teams: the whole app here" moves the Teams view here.
const sidePinItems = () => [
  ...(sideInfo?.pinnable || Object.keys(SIDE_LABELS)).filter((id) => id !== "outlook" || sideInfo?.available).map((id) => el("button", {
    type: "button", role: "menuitemcheckbox", "aria-checked": String(side.tabs.has(id)),
    // a tab just pinned opens at once (2026-12-10: Joe pinned Pulse and still saw only Teams | Outlook)
    onclick: async () => {
      const add = !side.tabs.has(id);
      await setSidePins(add ? [...side.tabs, id] : [...side.tabs].filter((t) => t !== id));
      if (add && side.tabs.has(id)) openTab(id);
    },
  }, SIDE_LABELS[id] || id)),
  sideInfo?.available && el("button", { type: "button", role: "menuitemcheckbox", "aria-checked": String(!!sideInfo.full_teams),
    title: "Teams on the web moves to this window (the main window's Teams tab keeps its list); chats and Join open here",
    onclick: () => guarded(async () => {
      sideInfo = await api("/api/window/side", { full_teams: !sideInfo.full_teams });
      side.tabs = new Set(sideInfo.tabs);
      runLoaders(applyLayout());
      if (sideInfo.full_teams) openTab("teams");
    }) }, "Teams: the whole app here"),
  el("button", { type: "button", role: "menuitem", onclick: sideScreenDialog }, "Set up this screen… (left / right)"),
].filter(Boolean);
function renderSideButton() {
  if (SIDE) return;
  let b = $("#side-toggle");
  const show = !!sideInfo?.available && (sideInfo.monitors > 1 || sideInfo.shown);
  if (!b) {
    b = el("button", { id: "side-toggle", type: "button", class: "layout-toggle small subtle", onclick: () => setSideOpen(!sideInfo?.shown) });
    $("#layout-toggle").before(b);
  }
  b.hidden = !show;
  b.setAttribute("aria-pressed", String(!!sideInfo?.shown));
  b.textContent = sideInfo?.shown ? "⧉ Side ✓" : "⧉ Side";
  b.title = sideInfo?.shown ? "Close the side window" : "Open a side window on your other screen, with the tabs you pin to it";
}
if (SIDE) {
  document.title = "Sonance Console · side";
  $("#nav-comms .nav-label").textContent = "LEFT";
  $("#nav-work .nav-label").textContent = "RIGHT";
  // ⇄ Flip, while it's split: the two sides swap (Teams | Outlook becomes Outlook | Teams)
  const flip = el("button", { id: "side-flip", type: "button", class: "small subtle", title: "Swap the left and right sides",
    onclick: flipSides }, "⇄", el("span", { class: "tools-word" }, " Flip"));
  $("#search-btn").before(flip);
  document.addEventListener("cc:layout", (e) => { flip.hidden = !e.detail?.split; });
  const pin = menuButton("📌 Pin", "Pin tabs to this window", sidePinItems, "small subtle side-pin", "right");
  pin.id = "side-pin";
  $("#search-btn").before(pin);
  // Full screen (Joe's call 2026-12-10: "allow side screen to do a full screen mode as well"): frameless over its
  // screen's work area, as the main window's (desktop.toggle_side_fullscreen); F11 too. Windows' frame and its buttons
  // go, so minimize and close are here while it's on, and the header's empty space drags it to another screen.
  const sideFull = { on: false, available: false };
  const fsBtn = el("button", { type: "button", class: "win-btn", id: "side-full-btn", onclick: () => toggleSideFull() });
  const minBtn = el("button", { type: "button", class: "win-btn", title: "Minimize", "aria-label": "Minimize the side window",
    onclick: () => guarded(() => api("/api/window/minimize", {})) }, "—");
  const closeBtn = el("button", { type: "button", class: "win-btn win-close", title: "Close the side window", "aria-label": "Close the side window",
    onclick: () => guarded(() => api("/api/window/side", { open: false })) }, "✕");
  const group = el("div", { class: "win-controls side-win", role: "group", "aria-label": "Side window", hidden: true }, fsBtn, minBtn, closeBtn);
  $("#win-controls").after(group);
  const renderSideFull = () => {
    group.hidden = !sideFull.available;
    fsBtn.textContent = sideFull.on ? "❐" : "⛶";
    fsBtn.title = sideFull.on ? "Leave full screen (F11)" : "Full screen (F11)";
    fsBtn.setAttribute("aria-label", sideFull.on ? "Leave full screen" : "Full screen");
    fsBtn.setAttribute("aria-pressed", String(sideFull.on));
    minBtn.hidden = closeBtn.hidden = !sideFull.on;
    document.documentElement.classList.toggle("side-full", sideFull.on);
  };
  const toggleSideFull = () => guarded(async () => {
    if (!sideFull.available) return;
    sideFull.on = !!(await api("/api/window/fullscreen", {})).fullscreen;
    renderSideFull();
  });
  api("/api/window/state").then((st) => { sideFull.available = !!st.side_desktop; sideFull.on = !!st.fullscreen; renderSideFull(); }).catch(() => {});
  document.addEventListener("keydown", (e) => {
    if (e.key !== "F11" || !sideFull.available) return;
    e.preventDefault();
    toggleSideFull();
  });
  document.querySelector("header").addEventListener("mousedown", (e) => {
    if (!sideFull.on || e.button !== 0 || e.detail > 1 || e.target.closest("button, input, select, textarea, a, [tabindex]") || !e.target.matches(DRAG_PARTS)) return;
    e.preventDefault();
    api("/api/window/drag", {}).catch(() => {});
  });
} else {
  extraPaletteSources.push(() => !sideInfo?.available ? [] : [sideInfo.shown
    ? { group: "Commands", label: "Close side window", hint: "the second-screen window", run: () => setSideOpen(false) }
    : { group: "Commands", label: "Open side window (second screen)", hint: "pinned tabs on your other screen", run: () => setSideOpen(true) }]);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) loadSide(); });
  extraPaletteSources.push(() => { const w = workScreenItem(); return w ? [{ group: "Commands", ...w }] : []; });
  extraPaletteSources.push(() => sideInfo?.available ? [{ group: "Commands", label: "Side screen…", hint: "COMMS | COMMS or COMMS | WORK on the side window", run: sideScreenDialog }] : []);
}
// ---- Layout… (Joe's call 2026-12-04; see custom above): one dialog for everything about the main window's layout.
// Changes apply at once (there's nothing to save); Reset puts back the defaults (Auto, COMMS | WORK as built, the
// menu split left and right).
function setPaneMode(mode) {
  if (!PANE_MODES[mode]) return;
  store.set("cc.layout.panes", mode === "auto" ? null : mode);
  if (mode === "auto") store.set("cc.layout.mode", null);
  runLoaders(applyLayout());
}
function changeCustom(fn) {
  fn();
  saveCustom();
  saveLayoutTabs();
  runLoaders(applyLayout());
  renderLayoutDialog();
}
let layoutBody = null;
function layoutDialog() {
  if (SIDE) return;
  layoutBody = el("div", { class: "lo-body" });
  showDialog(el("h3", {}, "Layout"), layoutBody,
    el("div", { class: "row" },
      el("button", { type: "button", class: "subtle", title: "Auto panes, COMMS | WORK as built, the menu split left and right",
        onclick: () => {
          custom.panes = {}; custom.order = []; custom.hidden = []; custom.names = {};
          store.set("cc.layout.panes", null); store.set("cc.layout.mode", null); store.set("cc.layout.railLabels", null);
          setRails("split");
          changeCustom(() => {});
        } }, "Reset to default"),
      el("span", { class: "spacer" }),
      el("button", { value: "done", class: "primary" }, "Done")));
  $("#dialog").classList.add("lo-dialog");
  renderLayoutDialog();
}
function renderLayoutDialog() {
  if (!layoutBody || !layoutBody.isConnected) return;
  const seg = (items, current, pick, label) => el("div", { class: "lo-seg", role: "radiogroup", "aria-label": label },
    Object.entries(items).map(([k, [name, hint]]) => el("button", {
      type: "button", role: "radio", "aria-checked": String(k === current), class: k === current ? "on" : "", title: hint,
      onclick: () => { pick(k); renderLayoutDialog(); },
    }, name)));
  const mode = paneMode();
  const now = layout.split ? "side by side" : "one at a time";
  const ids = allTabIds().sort((a, b) => tabOrderRank(a) - tabOrderRank(b));
  const inPane = (pane) => ids.filter((id) => homeOf(id) === pane);
  // Moves keep the whole order explicit from then on, so a tab's place never depends on the defaults again.
  const fixOrder = () => { custom.order = [...inPane("comms"), ...inPane("work")]; };
  const move = (id, step) => changeCustom(() => {
    fixOrder();
    const pane = homeOf(id), list = inPane(pane), at = list.indexOf(id), to = at + step;
    if (to < 0 || to >= list.length) return;
    const a = custom.order.indexOf(id), b = custom.order.indexOf(list[to]);
    [custom.order[a], custom.order[b]] = [custom.order[b], custom.order[a]];
  });
  const flip = (id) => changeCustom(() => {
    fixOrder();
    const to = homeOf(id) === "comms" ? "work" : "comms";
    if (to === (PANE_OF[id] || $(`#tab-${id}`)?.dataset.home || "work")) delete custom.panes[id]; else custom.panes[id] = to;
    custom.order = custom.order.filter((x) => x !== id);
    const last = inPane(to).filter((x) => x !== id).pop();  // at the end of its new section
    custom.order.splice(last ? custom.order.indexOf(last) + 1 : (to === "comms" ? 0 : custom.order.length), 0, id);
  });
  const hide = (id, off) => changeCustom(() => {
    custom.hidden = custom.hidden.filter((x) => x !== id);
    if (off) custom.hidden.push(id);
  });
  const column = (pane) => {
    const other = pane === "comms" ? "work" : "comms";
    const name = el("input", { type: "text", maxlength: "16", value: custom.names[pane] || "", placeholder: DEFAULT_NAMES[pane],
      "aria-label": `${pane === "comms" ? "Left" : "Right"} section's name`,
      onchange: (e) => changeCustom(() => { const v = e.target.value.trim().slice(0, 16); if (v && v !== DEFAULT_NAMES[pane]) custom.names[pane] = v; else delete custom.names[pane]; }) });
    const list = inPane(pane);
    return el("div", { class: "lo-col" },
      el("div", { class: "lo-col-head" }, el("span", { class: "field-label" }, pane === "comms" ? "Left section" : "Right section"), name),
      list.length ? el("ol", { class: "lo-tabs" }, list.map((id, i) => {
        const off = custom.hidden.includes(id);
        return el("li", { class: off ? "off" : "" },
          el("span", { class: "lo-name" }, labelOf(id)),
          el("button", { type: "button", class: "icon subtle small", title: "Up", "aria-label": `Move ${labelOf(id)} up`, disabled: i === 0, onclick: () => move(id, -1) }, "↑"),
          el("button", { type: "button", class: "icon subtle small", title: "Down", "aria-label": `Move ${labelOf(id)} down`, disabled: i === list.length - 1, onclick: () => move(id, 1) }, "↓"),
          el("button", { type: "button", class: "small subtle", title: `Move to ${sectionName(other)}`, "aria-label": `Move ${labelOf(id)} to ${sectionName(other)}`, onclick: () => flip(id) }, pane === "comms" ? "→" : "←"),
          el("label", { class: "lo-show", title: off ? "Hidden from the menu (Ctrl+K still opens it)" : "In the menu" },
            el("input", { type: "checkbox", checked: !off, onchange: (e) => hide(id, !e.target.checked) }), "Show"));
      })) : el("p", { class: "muted lo-empty" }, "No tabs: this section's menu and pane don't show."));
  };
  layoutBody.replaceChildren(
    el("div", { class: "lo-row" }, el("span", { class: "field-label" }, "Panes"), seg(PANE_MODES, mode, setPaneMode, "Panes"),
      el("span", { class: "muted lo-note" }, mode === "auto" ? `Now: ${now} (${laptopFit() ? "laptop-sized window" : window.innerWidth >= SPLIT_MIN_WIDTH ? "wide window" : "narrow window"})`
        : mode === "split" && !layout.split ? `Now: one at a time (${window.innerWidth < SPLIT_FORCE_MIN ? "the window is under 900 px" : "one section has no tabs"})` : "")),
    el("div", { class: "lo-row" }, el("span", { class: "field-label" }, "Menu"), seg(RAIL_MODES, railMode(), setRails, "Menu")),
    el("div", { class: "lo-row" }, el("span", { class: "field-label" }, "Menu labels"), seg(RAIL_LABELS, railLabels(), setRailLabels, "Menu labels"),
      railMode() === "center" ? el("span", { class: "muted lo-note" }, "Center always shows them") : null),
    el("p", { class: "muted lo-help" }, "Put any tab in either section: two COMMS tabs side by side (Mail | Teams), two WORK tabs, or everything in one. ↑ ↓ set the order; untick Show to keep a tab out of the menu."),
    el("div", { class: "lo-cols" }, column("comms"), column("work")));
}

// ---- Tools ▾ (Joe's call 2026-11-04): Snip, the side window and the switches in one menu on the right, so the header's
// room goes to the tabs. Their own buttons stay in the page, hidden (style.css), with all their logic: the menu shows
// each one's state and clicks it. Focus mode shows in the header only while it's on (its countdown chip).
// Laid out as labelled columns (Joe's call 2026-12-03: "make the tools dropdown more legible and columnized"): each item
// is an icon, its name and a line saying what it does; a switch shows On / Off on the right. Columns: Screens and
// layout | Teams and focus, Capture | View, Help (empty sections and columns are left out; one column on a narrow window).
function toolItems() {
  const shown = (sel) => { const b = $(sel); return b && !b.hidden ? b : null; };
  const pressed = (b) => b?.getAttribute("aria-pressed") === "true";
  const item = (icon, label, hint, run, on) => el("button", {
    type: "button", role: on === undefined ? "menuitem" : "menuitemcheckbox", "aria-checked": on === undefined ? null : String(!!on),
    class: "tm-item", onclick: run,
  }, el("span", { class: "tm-ico", "aria-hidden": "true" }, icon),
  el("span", { class: "tm-text" }, el("span", { class: "tm-label" }, label), hint ? el("span", { class: "tm-hint" }, hint) : null),
  on === undefined ? null : el("span", { class: "tm-switch", "aria-hidden": "true" }, on ? "On" : "Off"));
  const sec = (title, items) => { const list = items.filter(Boolean); return list.length ? el("div", { class: "cc-menu-sec" }, el("div", { class: "tm-head" }, title), list) : null; };
  const col = (...secs) => { const list = secs.filter(Boolean); return list.length ? el("div", { class: "cc-menu-col" }, list) : null; };
  const keep = CC.keepAvailable?.get();
  const z = CC.zoom?.get();
  const split = shown("#layout-toggle"), side = shown("#side-toggle"), focusLayout = shown("#focus-layout");
  const pair = focusOn() ? focusSides() : layout.pair;
  const wsItem = workScreenItem();
  return [
    col(sec("Screens and layout", [
      SIDE ? null : item("▦", "Layout…", "Panes, which tabs go where, order, names", () => layoutDialog()),
      side && item("⧉", "Side window", "A second window on your other screen", () => side.click(), pressed(side)),
      (SIDE || side || sideInfo?.available) && item("◫", "Side screen…", SIDE ? "What's on this screen, left and right" : "COMMS | COMMS or COMMS | WORK, any tab on either side", sideScreenDialog),
      wsItem && item("▣", "WORK full screen", ws.cur && !ws.sideShown ? "Waiting for the second screen" : "COMMS goes to the side screen", () => setWorkScreen(!ws.cur), !!ws.cur),
      split && item("◧", "Split", `${sectionName("comms")} and ${sectionName("work")} side by side`, () => split.click(), pressed(split)),
      focusLayout && item("⧉", "Work | Work", `${labelOf(pair.left)} | ${labelOf(pair.right)}`, () => focusLayout.click(), pressed(focusLayout)),
      focusLayout && item("⋯", "Pick two WORK tabs…", "Any two, e.g. Websites | ScreenConnect", workPairDialog),
      focusOn() && item("⇄", "Swap sides", "The two tabs change places", swapSides),
    ]), SIDE ? null : sec("Menu", Object.entries(RAIL_MODES).map(([mode, [label, hint]]) =>
      item("▥", label, hint, () => setRails(mode), mode === railMode())))),
    col(
      sec("Teams and focus", [
        item("◐", "Focus mode…", focusInfo.active ? `On until ${timeOf(focusInfo.until)}` : "Only high-priority alerts pop up", focusDialog, !!focusInfo.active),
        keep?.available && item("●", "Stay Available", "Teams won't go Away while you're here", () => CC.keepAvailable.set(!keep.on), !!keep.on),
        teamsCalls.available && item("🎥", "Join meetings here", "Join opens meetings in the Meeting tab", () => setTeamsCalls(!teamsCalls.on), teamsCalls.on),
      ]),
      sec("Capture", [
        item("✂", "Snip screen", "Copy part of the screen (Win+Shift+S)", () => $("#snip-btn")?.click()),
        item("⏱", "Snip in 3 seconds", "Time to open a menu first", () => CC.snip?.(3)),
      ])),
    col(
      z?.available ? sec(`View · zoom ${z.zoom}%`, [
        item("−", "Zoom out", "More fits on this screen (Ctrl −)", CC.zoom.out),
        item("+", "Zoom in", "Bigger (Ctrl +)", CC.zoom.in),
        z.zoom !== 100 && item("↺", "Back to 100%", "Ctrl 0", CC.zoom.reset),
      ]) : null,
      CC.shortcuts ? sec("Help", [item("⌨", "Keyboard shortcuts", "Every shortcut on one sheet (?)", () => CC.shortcuts())]) : null),
  ].filter(Boolean);
}
{
  const tools = menuButton("", "Tools: snip, side window, layout and other switches", toolItems, "small subtle tools-btn", "right");
  tools.id = "tools-btn";
  tools.append("⚙", el("span", { class: "tools-word" }, " Tools"), el("span", { class: "nav-drop-caret", "aria-hidden": "true" }, " ▾"));
  $("#search-btn").after(tools);
}

// Main window: open it again after a Lock or a restart if it was open (Joe left it open; the server remembers).
loadTeamsCalls();
document.addEventListener("visibilitychange", () => { if (!document.hidden) loadTeamsCalls(); });
extraPaletteSources.push(() => teamsCalls.available ? [{ group: "Commands", label: `Join meetings in CC: turn ${teamsCalls.on ? "off" : "on"}`,
  hint: teamsCalls.on ? "now on: meetings open in the Meeting tab" : "now off: meetings open in the Teams app", run: () => setTeamsCalls(!teamsCalls.on) }] : []);
extraPaletteSources.push(() => SIDE ? [] : Object.entries(RAIL_MODES).filter(([mode]) => mode !== railMode())
  .map(([mode, [label, hint]]) => ({ group: "Commands", label: `Menu: ${label}`, hint, run: () => setRails(mode) })));
loadSide().then((info) => { if (!SIDE && info?.available && info.open && !info.shown) setSideOpen(true); });

window.CC = {
  sideReload: () => loadSide().then(renderSideScreenDialog),  // desktop.side_refresh: the side screen was set up from the main window
  sideScreen: sideScreenDialog,  // Tools > Side screen…
  joinMeeting,  // Join on a Teams meeting: the Meeting tab (Join meetings in CC on) or the Teams app
  get teamsCalls() { return { ...teamsCalls }; },  // Join meetings in CC: {available, on}
  setTeamsCalls,
  side: SIDE,  // this page is the side window (pinned tabs only; no native views, no pop-ups)
  get sideDesktop() { return !!sideInfo?.available; },  // ...in the desktop app: its Teams chats open in the main window
  $, el, api, guarded, fill, when, timeOf, duration, srcTag, showDialog, showMessage, confirmDialog, openTab, openExternal, loaders,
  prepDialog,  // the Prep card for a meeting
  scheduleDialog,  // Block time (null) or block time for a task
  replyDialog,  // verified reply: compose -> review (recipients, subject, text) -> Send
  mailContent,  // an email's text with its pictures in place
  importantStar,  // the ★ before an important sender
  toast,  // short note in the corner
  // Pop-ups (personal reminders, Hoxhunt tests, meeting reminders) wait until the launch screen is gone (splash.js):
  // launchDone() says whether it is; afterLaunch(fn) runs fn then (at once when there was none).
  launchDone: () => window.CC_LAUNCH_DONE !== false,
  afterLaunch: (fn) => (window.CC_LAUNCHED || Promise.resolve()).then(fn),
  undoable,  // undoable(text, async undoFn): a note with Undo (and Ctrl+Z) for a few seconds
  get todayData() { return todayData; },
  get workday() { return { ...WORKDAY }; },  // work hours {start, end} in hours (config offhours:)
  // The project picked in "Working on:" (right pane), or null. Changes fire document "cc:project" {detail:{path,name}}.
  get activeProject() { return activeProject(); },
  get projects() { return proj.list.slice(); },
  setActiveProject,
  get split() { return layout.split; },
  menuButton,  // a button that opens a menu: menuButton(label, name, () => [buttons], cls, align)
  paneOf,
  // pane: "comms" | "work". Defaults: known ids by PANE_OF, everything else goes to WORK.
  registerTab({ id, label, render, onShow, before, pane }) {
    if (!TAB_ID.test(String(id)) || document.querySelector(`#tab-${id}`)) return;
    pane = pane === "comms" || pane === "work" ? pane : PANE_OF[id] || "work";
    const nav = $(`#nav-${pane}`);
    const button = el("button", { "data-tab": id, "data-label": label }, label);
    railIcon(button);
    const order = TAB_ORDER[pane];
    let ref = null;
    if (order.includes(id)) {
      // known tabs keep a fixed order whatever order the modules load in
      const later = order.slice(order.indexOf(id) + 1);
      ref = [...nav.querySelectorAll("button[data-tab]")].find((b) => later.includes(b.dataset.tab)) || null;
    } else if (before) ref = nav.querySelector(`button[data-tab="${CSS.escape(before)}"]`);
    ref ? nav.insertBefore(button, ref) : nav.append(button);
    const section = el("section", { id: `tab-${id}`, class: "tab", "data-home": pane });
    $(`#pane-${pane}-body`).append(section);
    render?.(section);
    if (onShow) loaders[id] = onShow;
    if (layout.ready) runLoaders(applyLayout());
  },
  addPaletteSource(fn) { extraPaletteSources.push(fn); },
  // Today's stats strip: fn(todayData) returns a tile (CC.statTile), a list of them, null, or a Promise of one.
  addStatTile(fn) { if (typeof fn === "function") { statSources.push(fn); refreshStats(); } },
  statTile,
  refreshStats,
  // Today's main panel: "agenda" | "tasks" | "follow".
  todayTab(name) { showTodayCard(name); },
  wideDialog(...content) { $("#dialog").classList.add("wide"); showDialog(...content); },
  showMail(id) { openTab("mail"); showMail(id); },
  mailHost(h) { mailHost = h; },  // outlookdock.js: the Mail tab is the docked Outlook
  loadMail: () => loaders.mail(),
  registerAlertAction(type, fn) {  // the built-in types can't be replaced
    if (/^[a-z0-9-]{1,40}$/.test(String(type)) && !["today", "mail", "url", "meeting", "order"].includes(type) && typeof fn === "function") alertActionTypes[type] = fn;
  },
  addMeetingAction(fn) { if (typeof fn === "function") meetingActionSources.push(fn); },
  meetingActions,
  addMailAction(fn) { if (typeof fn === "function") mailActionSources.push(fn); },
  // Alerts changed on the server (e.g. removed by a spam block): redraw the badge and the feed.
  refreshAlerts() { refresh(); loaders.alerts(); },
  // A message that left the Inbox (e.g. marked as spam): drop it from the reader and the pinned row.
  forgetMail(id) {
    if (pinnedMail?.id === id) pinnedMail = null;
    if (selectedMail === id) closeReader();
  },
};
$("#dialog").addEventListener("close", () => $("#dialog").classList.remove("wide"));
document.dispatchEvent(new Event("cc:ready"));

// Modules register their tabs while their scripts load (right after this file); lay out once they're in.
function initLayout() {
  if (layout.ready) return;
  layout.ready = true;
  splitFrac = savedSplit();
  runLoaders(applyLayout().filter((id) => id !== "today"));  // Today loads with the first status refresh
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initLayout, { once: true });
else initLayout();
