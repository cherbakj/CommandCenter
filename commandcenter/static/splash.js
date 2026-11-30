// Launch screen (Joe's call 2026-11-30: the Sonance look, no more gamer layout; was a neon jigsaw puzzle): the
// Sonance Beam mark draws itself in on a glass card over the Glass look's blue glow, "Command Center" appears under
// it, then a sync pass checks each connected system, then the app is revealed. Plays every time the dashboard
// loads (launch, restart, unlock); click or Esc skips it.
// Gate mode (window.CC_GATE, set by the desktop's start-up page, desktop.py _gate_page): the same mark draws in
// behind the Windows Hello prompt, then it waits ("Sign in"); no API calls, nothing to skip. After Hello the
// dashboard opens at /#signed-in and its splash starts drawn and goes straight to the sync pass.
// Built only with DOM/SVG APIs (no innerHTML, no inline style attributes) so it works under the app's CSP.
(() => {
  const SVG = "http://www.w3.org/2000/svg";
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const gate = window.CC_GATE === true;
  const signedIn = !gate && location.hash === "#signed-in";
  if (signedIn) history.replaceState(null, "", location.pathname + location.search);
  if (!gate) {
    // The side window (/?view=side) never plays it: it would cover its Teams and Outlook views as they come up.
    if (new URLSearchParams(location.search).get("view") === "side") return;
    try {
      if (localStorage.getItem("cc-splash-off")) return;  // Profile > Launch animation off
    } catch { /* storage blocked: play it */ }
  }

  const svgEl = (tag, attrs = {}, ...kids) => {
    const n = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    kids.forEach((k) => n.append(k));
    return n;
  };
  const div = (cls, ...kids) => { const n = document.createElement("div"); n.className = cls; kids.forEach((k) => n.append(k)); return n; };

  // ---- the Sonance Beam mark (brand.sonance.com Sonance_Beam_RGB, as Pulse's rail draws it) ----------------
  const BEAM = "M583.26,450.92h-68.73l-116.01-252.86-116.65,252.86h-66.2L371.09,118.1h56.74l155.43,332.81Z";
  const svg = svgEl("svg", { viewBox: "198 100 403 371", class: "sp-mark", "aria-hidden": "true" },
    svgEl("path", { d: BEAM, class: "sp-mark-fill" }), svgEl("path", { d: BEAM, class: "sp-mark-line", pathLength: "1" }));

  const title = div("sp-title", div("sp-brand", "Sonance"), div("sp-name", "Command Center"));
  const phase = div("sp-phase", "Starting");
  const fill = div("sp-bar-fill");
  const bar = div("sp-bar", fill);
  const systems = div("sp-systems");
  const skip = div("sp-skip", gate ? "" : "Click or press Esc to skip");
  const overlay = div("sp-overlay", div("sp-stage", svg, title, phase, bar, systems), skip);
  overlay.setAttribute("role", "status");
  overlay.setAttribute("aria-label", "Command Center is starting");
  if (gate) overlay.classList.add("gate");

  const mount = () => document.body.prepend(overlay);
  document.body ? mount() : document.addEventListener("DOMContentLoaded", mount, { once: true });

  // ---- sync checks (real, read-only GETs; each capped so a slow system can't hold the app) ----
  const getJson = (url, ms = 3500) => Promise.race([
    fetch(url, { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status)))),
    new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), ms)),
  ]);

  const CHECKS = [
    ["Outlook", async () => {
      for (let i = 0; i < 6; i++) {          // the watcher's first check can take a moment after launch
        const st = await getJson("/api/status");
        if (st.outlook) return st.outlook.ok ? "ok" : "warn";
        await new Promise((r) => setTimeout(r, 400));
      }
      return "warn";
    }],
    ["Calendar", async () => (Array.isArray((await getJson("/api/meetings?hours=12")).meetings) ? "ok" : "warn")],
    ["Teams", async () => { const t = (await getJson("/api/status")).teams; return t ? (t.ok ? "ok" : "warn") : "off"; }],
    ["Pulse", async () => { const p = await getJson("/api/pulse/status"); return p.configured ? (p.error || p.last_error ? "warn" : "ok") : "off"; }],
    ["Toolkit", async () => { const t = await getJson("/api/toolkit/settings"); return t.configured && t.password_saved ? "ok" : "off"; }],
    ["Asana", async () => ((await getJson("/api/status")).asana ? "ok" : "off")],
  ];
  const LABEL = { ok: "online", warn: "check", off: "not set up", err: "offline" };

  function runChecks() {
    let done = 0;
    return Promise.all(CHECKS.map(([name, check], i) => {
      const state = div("sp-sys-state", "…");
      const row = div("sp-sys pending", div("sp-sys-dot"), div("sp-sys-name", name), state);
      systems.append(row);
      return new Promise((r) => setTimeout(r, reduced ? 0 : i * 110))
        .then(check).catch(() => "err")
        .then((result) => {
          row.className = `sp-sys ${result}`;
          state.textContent = LABEL[result];
          fill.style.width = `${Math.round((++done / CHECKS.length) * 100)}%`;
        });
    }));
  }

  // ---- timeline ---------------------------------------------------------------------
  let finished = false;
  function finish() {
    if (finished) return;
    finished = true;
    const out = overlay.animate([{ opacity: 1 }, { opacity: 0 }], { duration: reduced ? 150 : 450, easing: "cubic-bezier(.4, 0, .2, 1)", fill: "forwards" });
    if (!reduced) {
      // The card lifts away softly while the app shows through.
      overlay.querySelector(".sp-stage").animate([{ transform: "scale(1)", filter: "blur(0)" }, { transform: "scale(1.05)", filter: "blur(6px)" }],
        { duration: 450, easing: "cubic-bezier(.4, 0, .2, 1)", fill: "forwards" });
    }
    out.onfinish = () => overlay.remove();
  }
  if (!gate) {
    overlay.addEventListener("click", finish);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" || e.key === "Enter") finish(); });
  }

  async function play() {
    if (reduced || signedIn) {
      overlay.classList.add("assembled");
    } else {
      await new Promise((r) => setTimeout(r, 80));
      overlay.classList.add("drawing");       // the mark's outline draws in, then fills (splash.css)
      await new Promise((r) => setTimeout(r, 1100));
      overlay.classList.add("assembled");     // the name appears
      await new Promise((r) => setTimeout(r, 450));
    }
    if (gate) {  // wait for Windows Hello; the desktop replaces the page once it's done
      phase.textContent = "Sign in";
      overlay.classList.add("waiting");
      return;
    }
    phase.textContent = "Checking your systems";
    overlay.classList.add("syncing");
    const started = Date.now();
    await runChecks();
    const minSync = reduced ? 300 : 900;      // let the sync read before the reveal
    await new Promise((r) => setTimeout(r, Math.max(0, minSync - (Date.now() - started))));
    phase.textContent = "Ready";
    overlay.classList.add("ready");
    await new Promise((r) => setTimeout(r, reduced ? 100 : 420));
    finish();
  }

  play();
  if (!gate) setTimeout(finish, 12000);        // safety net: never block the app
})();
