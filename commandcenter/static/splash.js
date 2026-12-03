// Launch screen of Sonance Console (Joe's calls 2026-11-30: the Sonance look, then "a new 3d load screen that mimics
// sound coming and going"; was a neon jigsaw puzzle). A 3D field of sound fills the screen: a wide plane of wave
// lines in perspective, Sonance blue to Foundation green, with its source under the card. While the Sonance Beam mark
// draws itself in, ripples come in from the far edges and converge on the source (sound coming); once "Sonance
// Console" shows they radiate out and breathe while a sync pass checks each connected system (sound going); at Ready
// the field settles flat and the app is revealed. The field is a 2D canvas with its own perspective projection (no
// WebGL, nothing loaded), drawn only while the screen is up; reduced motion: one still frame. Plays every time the dashboard
// loads (launch, restart, unlock); click or Esc skips it.
// Gate mode (window.CC_GATE, set by the desktop's start-up page, desktop.py _gate_page): the same mark draws in
// behind the Windows Hello prompt, then it waits ("Sign in"); no API calls, nothing to skip. After Hello the
// dashboard opens at /#signed-in and its splash starts drawn and goes straight to the sync pass.
// Built only with DOM/SVG APIs (no innerHTML, no inline style attributes) so it works under the app's CSP.
// Pop-ups wait for it (Joe's call 2026-12-03: "load completely before show any missing reminders or any popups"):
// window.CC_LAUNCHED resolves (and CC_LAUNCH_DONE turns true) once the screen has faded out and a moment after, or at
// once when there's no launch screen (side window, Launch animation off); CC.afterLaunch in app.js wraps it.
(() => {
  let launched;
  window.CC_LAUNCH_DONE = false;
  window.CC_LAUNCHED = new Promise((r) => { launched = r; }).then(() => { window.CC_LAUNCH_DONE = true; });
  const SVG = "http://www.w3.org/2000/svg";
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const gate = window.CC_GATE === true;
  const signedIn = !gate && location.hash === "#signed-in";
  if (signedIn) history.replaceState(null, "", location.pathname + location.search);
  if (!gate) {
    // The side window (/?view=side) never plays it: it would cover its Teams and Outlook views as they come up.
    if (new URLSearchParams(location.search).get("view") === "side") { launched(); return; }
    try {
      if (localStorage.getItem("cc-splash-off")) { launched(); return; }  // Profile > Launch animation off
    } catch { /* storage blocked: play it */ }
  }

  const svgEl = (tag, attrs = {}, ...kids) => {
    const n = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    kids.forEach((k) => n.append(k));
    return n;
  };
  const div = (cls, ...kids) => { const n = document.createElement("div"); n.className = cls; kids.forEach((k) => n.append(k)); return n; };

  // ---- the Sonance Console mark (static/console-logo.svg): a power button whose line is the Sonance Beam ----------
  // The ring draws itself in, then the Beam fades up through its opening.
  const BEAM = "M583.26,450.92h-68.73l-116.01-252.86-116.65,252.86h-66.2L371.09,118.1h56.74l155.43,332.81Z";
  const svg = svgEl("svg", { viewBox: "0 0 64 64", class: "sp-mark", "aria-hidden": "true" },
    svgEl("path", { d: "M43 13.95A22 22 0 1 1 21 13.95", class: "sp-mark-line", pathLength: "1" }),
    svgEl("path", { d: BEAM, transform: "translate(17.81 7) scale(.07407) translate(-208 -110)", class: "sp-mark-fill" }));

  const title = div("sp-title", div("sp-brand", "Sonance"), div("sp-name", "Console"));
  const phase = div("sp-phase", "Starting");
  const fill = div("sp-bar-fill");
  const bar = div("sp-bar", fill);
  const systems = div("sp-systems");
  const skip = div("sp-skip", gate ? "" : "Click or press Esc to skip");
  const field = document.createElement("canvas");
  field.className = "sp-field";
  field.setAttribute("aria-hidden", "true");
  const overlay = div("sp-overlay", field, div("sp-stage", svg, title, phase, bar, systems), skip);
  overlay.setAttribute("role", "status");
  overlay.setAttribute("aria-label", "Sonance Console is starting");
  if (gate) overlay.classList.add("gate");

  // ---- the 3D field of sound ---------------------------------------------------------------------------------------
  // A plane of ROWS lines (far to near) of world points (x, z); each point's height is the sum of an incoming wave
  // (sin(k·r + ω·t): rings travelling in to the source) and an outgoing one (sin(k·r − ω·t): rings travelling out),
  // each with its own amplitude that eases toward a target set by the timeline (sound.in / sound.out), damped with
  // distance from the source and faded at the plane's edges. Perspective: camera CAM_H above the plane, horizon at
  // HORIZON of the height, focal length FOCAL of the height. Lines are stroked twice (a wide soft pass for glow, a
  // thin bright one), coloured across the screen teal - blue - teal, fading with depth.
  const sound = { in: 0, out: 0, wantIn: 0, wantOut: 0, t0: 0, raf: 0 };
  const ROWS = 46, CAM_H = 1.55, HORIZON = 0.32, FOCAL = 0.95, SOURCE_Z = 4.2, Z_NEAR = 0.7, Z_FAR = 10;
  const K = 2.6, OMEGA = 2.4;
  let ctx = null, W = 0, H = 0, dpr = 1, halfX = 6, cols = 160, gradient = null;
  function fieldSize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    field.width = Math.round(W * dpr); field.height = Math.round(H * dpr);
    ctx = field.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Wide enough that the far rows still reach the screen's sides (the 49" 32:9 too).
    halfX = Math.max(6, (W / 2) * (Z_FAR + 1) / (FOCAL * H) * 1.08);
    cols = Math.round(Math.min(260, Math.max(110, W / 14)));
    gradient = ctx.createLinearGradient(0, 0, W, 0);
    gradient.addColorStop(0, "rgb(0 178 169)");
    gradient.addColorStop(0.5, "rgb(0 163 225)");
    gradient.addColorStop(1, "rgb(0 178 169)");
  }
  function height(x, z, t) {
    const dx = x, dz = (z - SOURCE_Z) * 1.15;
    const r = Math.sqrt(dx * dx + dz * dz);
    const damp = 1 / (1 + r * 0.42);
    const edge = Math.min(1, (halfX - Math.abs(x)) / 2.5) * Math.min(1, (Z_FAR - z) / 2);
    const breathe = 0.78 + 0.22 * Math.sin(t * 1.25);   // the outgoing sound swells and eases
    return (sound.in * Math.sin(K * r + OMEGA * t) + sound.out * breathe * Math.sin(K * r - OMEGA * t)) * 0.42 * damp * Math.max(0, edge);
  }
  function drawField(now) {
    if (!ctx) return;
    const t = (now - sound.t0) / 1000;
    sound.in += (sound.wantIn - sound.in) * 0.05;
    sound.out += (sound.wantOut - sound.out) * 0.05;
    ctx.clearRect(0, 0, W, H);
    const cx = W / 2, hy = H * HORIZON, f = H * FOCAL;
    ctx.lineJoin = "round";
    for (let i = 0; i < ROWS; i++) {
      const u = i / (ROWS - 1);
      const z = Z_FAR - (Z_FAR - Z_NEAR) * Math.pow(u, 1.35);   // far rows first, closer together near the horizon
      const d = z + 1;
      ctx.beginPath();
      for (let j = 0; j <= cols; j++) {
        const x = -halfX + (2 * halfX * j) / cols;
        const sx = cx + (x * f) / d;
        const sy = hy + ((CAM_H - height(x, z, t)) * f) / d;
        j ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy);
      }
      const near = 1 - (z - Z_NEAR) / (Z_FAR - Z_NEAR);        // 0 at the horizon, 1 in front
      ctx.strokeStyle = gradient;
      ctx.globalAlpha = 0.05 + near * 0.12;
      ctx.lineWidth = 1 + near * 5;
      ctx.stroke();
      ctx.globalAlpha = 0.12 + near * 0.5;
      ctx.lineWidth = 0.6 + near * 1.1;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  function animate(now) {
    drawField(now);
    if (overlay.isConnected) sound.raf = requestAnimationFrame(animate);
  }
  function startField() {
    fieldSize();
    window.addEventListener("resize", fieldSize);
    sound.t0 = performance.now();
    if (reduced) {   // one still frame: the outgoing rings, mid-swell
      sound.in = sound.wantIn = 0; sound.out = sound.wantOut = 0.8;
      drawField(sound.t0 + 1300);
      return;
    }
    sound.raf = requestAnimationFrame(animate);
  }
  const stopField = () => { cancelAnimationFrame(sound.raf); window.removeEventListener("resize", fieldSize); };

  const mount = () => { document.body.prepend(overlay); startField(); };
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
    sound.wantIn = 0; sound.wantOut = 0;                   // the sound settles as the screen fades
    setTimeout(launched, 2000);                            // safety net if the fade's finish never fires
    out.onfinish = () => {
      stopField();
      overlay.remove();
      setTimeout(launched, 400);              // the dashboard is on screen a moment before any pop-up
    };
  }
  if (!gate) {
    overlay.addEventListener("click", finish);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" || e.key === "Enter") finish(); });
  }

  async function play() {
    if (reduced || signedIn) {
      overlay.classList.add("assembled");
      sound.wantOut = 1;
    } else {
      sound.wantIn = 1;                       // sound coming: rings converge on the source
      await new Promise((r) => setTimeout(r, 80));
      overlay.classList.add("drawing");       // the mark's outline draws in, then fills (splash.css)
      await new Promise((r) => setTimeout(r, 1100));
      overlay.classList.add("assembled");     // the name appears
      sound.wantIn = 0; sound.wantOut = 1;    // sound going: rings radiate out from the source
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
    sound.wantOut = 0.25;                     // easing off before the fade
    await new Promise((r) => setTimeout(r, reduced ? 100 : 420));
    finish();
  }

  play();
  if (!gate) setTimeout(finish, 12000);        // safety net: never block the app
})();
