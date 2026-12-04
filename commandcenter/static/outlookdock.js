// Classic Outlook docked into Console (outlookdock.py), placed and hidden through nativestage.js like the SQL tab's
// SSMS (it shares ssms.css's bar and stage). Window titles come from Outlook, so they're shown as text only (CC.el).
//  - Main window: the Mail tab is your Outlook (Joe's call 2026-12-01: "auto embed outlook like we do with teams as it
//    has to be open. replace the mail tab with the embed"). Outlook docks by itself while it's running; the bar has
//    ✉ Mail / 📅 Calendar (Outlook's own view), ▤ List (Console's own mail list, the Mail tab as it was: Spam, Snooze,
//    threads; ◧ Outlook on its toolbar comes back) and Undock. Console's View buttons select the email in Outlook
//    (app.js showMail asks CC.mailHost). Serve mode / a browser: the Mail tab is Console's list, as before.
//  - Side window: its Outlook tab (📌 Pin > Outlook), as before; while it's pinned there, Outlook lives there.
(function () {
  "use strict";
  if (!window.CC) return;
  const { el, api, guarded } = CC;
  const SIDE = !!CC.side;
  const LIST_KEY = "cc.mail.view";  // "list": Console's own mail list; else Outlook (per viewer)
  const st = { available: null, s: {}, busy: false };
  let section, bar, msg, hole, poll, nativeStage, listBtn;

  const wantList = () => { try { return localStorage.getItem(LIST_KEY) === "list"; } catch { return false; } };
  const setList = (on) => { try { on ? localStorage.setItem(LIST_KEY, "list") : localStorage.removeItem(LIST_KEY); } catch { /* storage blocked */ } };
  // Main window, desktop app: Outlook's bar and stage stand in for the Mail tab's list (unless ▤ List was picked)
  const outlookMode = () => !SIDE && !!st.s.desktop && !wantList();

  async function load() {
    try {
      st.s = await api("/api/window/outlook");
      st.available = !!st.s.available;
      // Serve mode / a browser has no desktop window at all (not even "elsewhere"): the Mail tab stays Console's list
      st.s.desktop = st.available || !!st.s.elsewhere;
    } catch { st.s = { desktop: false }; st.available = false; }
    if (!SIDE) applyMode();
    render();
    nativeStage?.schedule();
  }

  async function act(action, extra = {}) {
    st.busy = true;
    render();
    await guarded(async () => { await api("/api/window/outlook/action", { action, ...extra }); });
    st.busy = false;
    setTimeout(load, 300);
    setTimeout(load, 1500);
  }

  function render() {
    if (!bar) return;
    const s = st.s || {};
    const parts = [el("span", { class: "panel-label ss-label" }, "OUTLOOK")];
    if (st.available && s.docked) {
      parts.push(
        el("div", { class: "seg", role: "group", "aria-label": "Outlook view" },
          el("button", { type: "button", class: "small", onclick: () => act("view", { view: "mail" }) }, "✉ Mail"),
          el("button", { type: "button", class: "small", onclick: () => act("view", { view: "calendar" }) }, "📅 Calendar")),
        el("span", { class: "ss-title", title: s.docked.title }, s.docked.title || "Outlook"),
        s.hung ? el("span", { class: "ss-note err" }, "Outlook isn't responding") : null);
    } else if (s.note) {
      parts.push(el("span", { class: "ss-note" }, s.note));
    }
    parts.push(el("span", { class: "spacer" }));
    if (!SIDE) parts.push(el("button", { type: "button", class: "small subtle", title: "Console's own mail list (Spam, Snooze, threads); ◧ Outlook on its toolbar comes back",
      onclick: () => { setList(true); applyMode(); } }, "▤ List"));
    if (st.available && s.docked) {
      parts.push(el("button", { type: "button", class: "small subtle", title: "Give Outlook back its own window (nothing is closed); Dock takes it again", onclick: () => act("undock") }, "Undock"));
    } else if (st.available && s.running) {
      parts.push(el("button", { type: "button", class: "small primary", disabled: st.busy, onclick: () => act("dock") }, "Dock Outlook here"));
    }
    bar.replaceChildren(...parts.filter(Boolean));
    msg.replaceChildren(el("div", { class: "panel ss-card" }, el("div", { class: "panel-label" }, "CLASSIC OUTLOOK"), ...cardBody(s).filter(Boolean)));
  }

  function cardBody(s) {
    const auto = !SIDE && st.available && el("label", { class: "row ol-auto", title: "Outlook docks here by itself whenever it's running and Console is on screen" },
      el("input", { type: "checkbox", checked: !!s.auto, onchange: (e) => act("auto", { on: e.target.checked }) }), " Dock Outlook here automatically");
    if (st.available === null) return [el("p", { class: "muted" }, "Checking for Outlook…")];
    if (s.elsewhere === "side") return [el("p", {}, "Outlook is docked in the side window, on its Outlook tab. Unpin it there (📌 Pin) or close the side window and it comes back here.")];
    if (s.elsewhere === "main") return [el("p", {}, "Outlook is docked in the main window's Mail tab. Pinned here, it moves to this window while the side window is open.")];
    if (!st.available) return [el("p", {}, "Classic Outlook docks here in the Console desktop app.")];
    if (s.docked) return [el("p", { class: "muted" }, "Outlook is docked here.")];
    if (!s.running) return [el("p", {}, "Outlook isn't running. Console starts it again within a minute, and it docks here by itself."), auto];
    return [el("p", {}, "Your Outlook, as a normal window: Dock puts it here, where Mail and Calendar on the bar switch its view. Nothing is ever closed."),
      el("div", { class: "row" }, el("button", { type: "button", class: "primary", disabled: st.busy, onclick: () => act("dock") }, "Dock Outlook here")), auto];
  }

  function startPoll() {
    load();
    clearInterval(poll);
    poll = setInterval(() => {  // docked / closed / not responding, only while the tab is on screen
      if (!section.classList.contains("active")) { clearInterval(poll); return; }
      load();
    }, 2000);
  }

  if (SIDE) {
    CC.registerTab({
      id: "outlook", label: "Outlook", pane: "comms", onShow: startPoll,
      render(sec) {
        section = sec;
        bar = el("div", { class: "ss-bar", "data-app": "outlook" });
        msg = el("div", { class: "ss-hole" });
        hole = msg;
        section.classList.add("fill");
        section.replaceChildren(bar, el("div", { class: "ss-stage" }, hole));
        render();
      },
    });
    nativeStage = CC.nativeStage?.({ view: "outlook", section, hole, available: () => !!st.available });
    return;
  }

  // ---- main window: the Mail tab ----
  section = document.getElementById("tab-mail");
  if (!section) return;
  bar = el("div", { class: "ss-bar ol-part", "data-app": "outlook" });
  msg = el("div", { class: "ss-hole" });
  hole = msg;
  section.prepend(bar, el("div", { class: "ss-stage ol-part" }, hole));
  listBtn = el("button", { type: "button", class: "small subtle", id: "mail-outlook", hidden: true, title: "Back to your docked Outlook",
    onclick: () => { setList(false); applyMode(); } }, "◧", el("span", { class: "mail-word" }, " Outlook"));
  document.getElementById("mail-refresh")?.after(listBtn);

  let wasOutlook = null;
  function applyMode() {
    const on = outlookMode();
    section.classList.toggle("ol-mode", on);
    listBtn.hidden = on || !st.s.desktop;
    if (on !== wasOutlook) {
      const toList = wasOutlook === true && !on;  // Console's list wasn't loaded while Outlook stood in: load it now
      wasOutlook = on;
      if (toList && section.classList.contains("active")) CC.loadMail?.();
    }
    nativeStage?.schedule();
  }

  // The tab coming on screen (app.js openTab sets .active): poll the dock while it's there
  let wasActive = section.classList.contains("active");
  new MutationObserver(() => {
    const now = section.classList.contains("active");
    if (now && !wasActive) startPoll();
    wasActive = now;
  }).observe(section, { attributes: true, attributeFilter: ["class"] });
  CC.mailHost?.({
    active: outlookMode,
    show: (id) => api("/api/window/outlook/action", { action: "show", id }),
  });
  nativeStage = CC.nativeStage?.({ view: "outlook", section, hole, available: () => !!st.available, shown: outlookMode });
  load();
})();
