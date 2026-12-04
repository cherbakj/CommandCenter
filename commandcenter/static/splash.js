// Launch screen of Sonance Console (Joe's calls: 2026-11-30 the Sonance look and "a new 3d load screen that mimics
// sound coming and going"; 2026-12-03 "sounds waves crashing inward into the logo and back out. Speaker / Ocean Wave
// combo", about 5 seconds so every system shows online). Rings of sound shaped like ocean waves (a bright breaking lip,
// foam spilling ahead of it, a soft body behind) on flattened ellipses round the Sonance Console mark, so they read as
// both water and a speaker's arcs. While the mark draws itself in they roll in from the screen's edges, steepen and
// crash on it (spray, the mark thumps like a speaker cone); after the last, biggest crash "Sonance Console" shows and
// the mark pumps waves back out on a beat while the sync pass checks each connected system, and each system's answer
// goes out as a ring of its own colour. At Ready the beat softens and the screen fades. Two 2D canvases (no WebGL,
// nothing loaded): the field under the glass card, and the part of the waves that meets the mark crisp above it.
// Drawn only while the screen is up; reduced motion: one still frame. Plays every time the dashboard loads (launch,
// restart, unlock); click or Esc skips it.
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
  // About 5 s from the page starting to the fade (Joe's call 2026-12-03: long enough to see the animation and every
  // system come online). Systems still waking up are looked at again until then; a click, Esc or Enter skips it.
  const LAUNCH_MS = 5000, READY_MS = 420, RETRY_MS = 600;
  const t0 = Date.now();
  const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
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
  const canvas = (cls) => { const c = document.createElement("canvas"); c.className = cls; c.setAttribute("aria-hidden", "true"); return c; };
  const field = canvas("sp-field");       // under the glass card
  const surf = canvas("sp-field sp-surf"); // over it: the waves where they meet the mark, and the spray
  const overlay = div("sp-overlay", field, div("sp-stage", svg, title, phase, bar, systems), surf, skip);
  overlay.setAttribute("role", "status");
  overlay.setAttribute("aria-label", "Sonance Console is starting");
  if (gate) overlay.classList.add("gate");

  // ---- sound waves crashing in on the mark and going back out --------------------------------------------------
  // Each wave is a ring round the mark's centre (crests[]: dir -1 coming in, +1 going out), on an ellipse flattened to
  // EY so it lies like water seen at an angle. Coming in it accelerates and steepens (higher lip, more foam) and
  // crashes at the mark's ring: spray, a flash, the mark thumps. Going out the mark pushes one out each beat (BEAT s),
  // fast at first, then spreading and fading. Strokes are brightest at the sides (a conic gradient), like a speaker's
  // arcs. sound.wantIn / wantOut (set by the timeline) start and stop them; sound.out sets the beat's strength.
  const TAU = Math.PI * 2, EY = 0.58, T_IN = 1.25, EVERY_IN = 0.3, T_OUT = 2.8, BEAT = 0.55;
  const sound = { in: 0, out: 0, wantIn: 0, wantOut: 0, t0: 0, raf: 0, flash: 0, lastIn: -9, lastOut: -9, t: 0 };
  const crests = [], spray = [];
  const COLOURS = { wave: [0, 163, 225], ok: [92, 184, 46], warn: [232, 184, 75] };   // Sonance Blue, Pulse --pos / --warn
  let fctx = null, sctx = null, W = 0, H = 0, dpr = 1;
  let cx = 0, cy = 0, r0 = 30, rMax = 1000, clipY = 0, conics = {};
  const rand = (lo, hi) => lo + Math.random() * (hi - lo);

  function fieldSize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    for (const c of [field, surf]) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    fctx = field.getContext("2d"); sctx = surf.getContext("2d");
    for (const g of [fctx, sctx]) { g.setTransform(dpr, 0, 0, dpr, 0, 0); g.lineJoin = "round"; g.lineCap = "round"; }
  }
  let measuredAt = -1, conicAt = "";
  function measure(frame = 0) {   // the mark's ring (console-logo.svg: centre 32,33, radius 22 of 64) and where the title starts
    if (frame && frame - measuredAt < 12) return;   // the card settles in its first half second; no need every frame
    measuredAt = frame;
    const m = svg.getBoundingClientRect();
    if (!m.width) { cx = W / 2; cy = H * 0.4; r0 = 30; } else {
      cx = m.left + m.width * 32 / 64; cy = m.top + m.height * 33 / 64; r0 = m.width * 22 / 64 * 1.08;
    }
    clipY = title.getBoundingClientRect().top - 6 || cy + r0 * 1.6;
    let far = 0;
    for (const [x, y] of [[0, 0], [W, 0], [0, H], [W, H]]) far = Math.max(far, Math.hypot(x - cx, (y - cy) / EY));
    rMax = far + 60;
    const key = `${Math.round(cx)},${Math.round(cy)},${W},${H}`;
    if (key === conicAt) return;
    conicAt = key;
    for (const [k, [r, g, b]] of Object.entries(COLOURS)) {   // brightest at the sides, like a speaker's arcs
      const pair = [];
      for (const ctx of [fctx, sctx]) {
        const grad = ctx.createConicGradient(0, cx, cy);
        const side = `rgb(${r} ${g} ${b})`, rim = k === "wave" ? "rgb(0 178 169 / .16)" : `rgb(${r} ${g} ${b} / .25)`;
        grad.addColorStop(0, side); grad.addColorStop(0.25, rim); grad.addColorStop(0.5, side); grad.addColorStop(0.75, rim);
        grad.addColorStop(1, side);
        pair.push(grad);
      }
      conics[k] = pair;
    }
  }

  function addCrest(dir, t, opts = {}) {
    const foam = [];
    const n = opts.thin ? 0 : opts.big ? 220 : 130;
    for (let i = 0; i < n; i++) {
      foam.push({ th: Math.random() * TAU, off: Math.random(), sz: rand(0.6, 1.9), sp: rand(2, 6), ph: Math.random() * TAU });
    }
    crests.push({ dir, born: t, T: opts.T || (dir < 0 ? T_IN : T_OUT), amp: opts.amp ?? 1, big: !!opts.big, thin: !!opts.thin, tint: opts.tint || "wave",
      p: [Math.random() * TAU, Math.random() * TAU, Math.random() * TAU], foam });
  }
  function state(c, t) {   // radius, height of the wave (0-1), visibility (0-1); null once it's done
    const s = (t - c.born) / c.T;
    if (s >= 1) return null;
    const u = Math.max(0, s);
    if (c.dir < 0) {
      return { s: u, r: r0 + (rMax - r0) * (1 - Math.pow(u, 1.7)), a: (0.35 + 0.65 * Math.pow(u, 1.2)) * c.amp, vis: Math.min(1, u * 5) };
    }
    return { s: u, r: r0 + (rMax - r0) * (1 - Math.pow(1 - u, 2.2)), a: c.amp * Math.pow(1 - u, 0.6), vis: Math.pow(1 - u, 0.75) * Math.min(1, u * 12 + 0.2) };
  }
  const wobble = (c, th, t) => 0.55 * Math.sin(3 * th + c.p[0] + 0.9 * t) + 0.3 * Math.sin(7 * th + c.p[1] - 1.6 * t)
    + 0.15 * Math.sin(16 * th + c.p[2] + 2.7 * t);
  function ring(g, c, r, a, t, off) {
    const n = Math.max(56, Math.min(160, Math.round(r * 0.18)));
    const chop = Math.min(r * 0.04, 12) * a;
    g.beginPath();
    for (let i = 0; i <= n; i++) {
      const th = (i / n) * TAU;
      const rr = r + wobble(c, th, t) * chop + off;
      const x = cx + rr * Math.cos(th), y = cy + rr * Math.sin(th) * EY;
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
  }
  function drawCrest(g, which, c, st, t, alpha) {
    const { r, a } = st;
    const vis = st.vis * alpha;
    if (vis <= 0.01) return;
    const back = -c.dir, body = 6 + 16 * a;
    g.strokeStyle = conics[c.tint][which];
    g.globalAlpha = (c.thin ? 0.1 : 0.26) * a * vis;   // the wave's body, behind its lip
    g.lineWidth = body * 1.6;
    ring(g, c, r, a, t, back * body * 0.85);
    g.stroke();
    g.globalAlpha = Math.min(1, 0.6 + 0.4 * a) * vis;   // the lip
    g.lineWidth = c.thin ? 1 + 1.2 * a : 1.8 + 3 * a;
    ring(g, c, r, a, t, 0);
    g.stroke();
    g.strokeStyle = "rgb(235 248 255)";         // light catching the lip
    g.globalAlpha = 0.45 * a * vis;
    g.lineWidth = 0.8;
    ring(g, c, r, a, t, c.dir * 1.5);
    g.stroke();
    if (a > 0.4) {                              // foam spilling ahead of the lip
      g.fillStyle = "rgb(235 248 255)";
      g.globalAlpha = Math.min(1, (a - 0.3) * 1.2) * vis;
      g.beginPath();
      const chop = Math.min(r * 0.04, 12) * a;
      for (const f of c.foam) {
        const side = 0.25 + 0.75 * Math.abs(Math.cos(f.th));
        if (f.off > side) continue;
        const trail = f.ph > 3.6 && a > 0.55;   // about 4 in 10: whitewater left behind the breaking lip
        const along = trail ? -c.dir * (4 + body * 1.3 * f.off) : c.dir * (2 + 11 * a * f.off);
        const rr = r + wobble(c, f.th, t) * chop + along + Math.sin(t * f.sp + f.ph) * 2.5;
        const x = cx + rr * Math.cos(f.th), y = cy + rr * Math.sin(f.th) * EY;
        const sz = f.sz * (0.5 + a * 0.8);
        g.moveTo(x + sz, y); g.arc(x, y, sz, 0, TAU);
      }
      g.fill();
    }
  }

  function thump(kind, strength = 1) {
    if (reduced || !svg.animate) return;
    const k = kind === "in"
      ? [{ transform: "scale(1)" }, { transform: `scale(${1 - 0.08 * strength})`, offset: 0.35 }, { transform: `scale(${1 + 0.035 * strength})`, offset: 0.7 }, { transform: "scale(1)" }]
      : [{ transform: "scale(1)" }, { transform: `scale(${1 + 0.06 * strength})`, offset: 0.22 }, { transform: "scale(1)" }];
    svg.animate(k, { duration: kind === "in" ? 380 : 480, easing: "cubic-bezier(.2, .8, .2, 1)" });
  }
  function crash(c) {
    const n = c.big ? 70 : 34;
    for (let i = 0; i < n; i++) {
      const th = Math.random() * TAU, sp = rand(70, c.big ? 320 : 230);
      spray.push({ x: cx + r0 * 1.1 * Math.cos(th), y: cy + r0 * 1.1 * Math.sin(th) * EY,
        vx: Math.cos(th) * sp, vy: Math.sin(th) * sp * EY - rand(60, c.big ? 300 : 210),
        life: rand(0.55, 1.05), age: 0, sz: rand(0.8, 2.5), foam: Math.random() < 0.6 });
    }
    sound.flash = c.big ? 1 : 0.6;
    thump("in", c.big ? 1.4 : 1);
  }
  function step(t, dt) {
    sound.in += (sound.wantIn - sound.in) * 0.08;
    sound.out += (sound.wantOut - sound.out) * 0.06;
    if (sound.wantIn > 0.5 && t - sound.lastIn >= EVERY_IN) { sound.lastIn = t; addCrest(-1, t); }
    if (sound.wantOut > 0.05 && t - sound.lastOut >= BEAT) {
      sound.lastOut = t;
      addCrest(1, t, { amp: Math.max(0.3, sound.out) });
      thump("out", Math.max(0.3, sound.out));
    }
    for (let i = crests.length - 1; i >= 0; i--) {
      const c = crests[i];
      if (t - c.born >= c.T) { crests.splice(i, 1); if (c.dir < 0) crash(c); }
    }
    for (let i = spray.length - 1; i >= 0; i--) {
      const d = spray[i];
      d.age += dt; d.vy += 520 * dt; d.x += d.vx * dt; d.y += d.vy * dt;
      if (d.age >= d.life) spray.splice(i, 1);
    }
    sound.flash = Math.max(0, sound.flash - dt * 2.6);
  }
  function drawField(t) {
    if (!fctx) return;
    fctx.clearRect(0, 0, W, H);
    sctx.clearRect(0, 0, W, H);
    if (sound.flash > 0) {                       // the crash lights the water round the mark
      const glow = fctx.createRadialGradient(cx, cy, 0, cx, cy, r0 * 5);
      glow.addColorStop(0, `rgb(0 163 225 / ${0.45 * sound.flash})`);
      glow.addColorStop(1, "rgb(0 163 225 / 0)");
      fctx.globalAlpha = 1; fctx.fillStyle = glow;
      fctx.fillRect(cx - r0 * 5, cy - r0 * 5, r0 * 10, r0 * 10);
    }
    const near = r0 * 3.2;
    sctx.save();
    sctx.beginPath(); sctx.rect(0, 0, W, clipY); sctx.clip();   // never over the title or the checks
    for (const c of crests) {
      const st = state(c, t);
      if (!st) continue;
      drawCrest(fctx, 0, c, st, t, 1);
      if (st.r < near) drawCrest(sctx, 1, c, st, t, Math.min(1, (near - st.r) / (near * 0.45)));
    }
    for (const d of spray) {
      const k = 1 - d.age / d.life;
      sctx.globalAlpha = k * (d.foam ? 0.9 : 0.75);
      sctx.fillStyle = d.foam ? "rgb(235 248 255)" : "rgb(0 163 225)";
      sctx.beginPath(); sctx.arc(d.x, d.y, d.sz * (0.6 + 0.4 * k), 0, TAU); sctx.fill();
    }
    sctx.restore();
    fctx.globalAlpha = 1; sctx.globalAlpha = 1;
  }
  let last = 0, frame = 0;
  function animate(now) {
    const t = (now - sound.t0) / 1000;
    const dt = Math.min(0.05, Math.max(0, t - last)); last = t; sound.t = t;
    measure(++frame);
    step(t, dt);
    drawField(t);
    if (overlay.isConnected) sound.raf = requestAnimationFrame(animate);
  }
  function pulse(result) {   // a system's answer goes out as a ring of its own colour
    if (reduced || finished) return;
    const tint = result === "ok" ? "ok" : result === "off" ? null : "warn";
    if (tint) addCrest(1, sound.t, { amp: 0.7, tint, thin: true, T: T_OUT * 0.55 });
  }
  function startField() {
    fieldSize();
    window.addEventListener("resize", fieldSize);
    sound.t0 = performance.now();
    measure();
    if (reduced) {   // one still frame: waves going out from the mark
      for (const s0 of [0.12, 0.3, 0.5, 0.72]) addCrest(1, -s0 * T_OUT, { amp: 0.9 });
      drawField(0);
      return;
    }
    if (!signedIn && !gate) {   // waves already on their way in, so the first crashes come as the mark starts drawing
      for (const s0 of [0.8, 0.56, 0.32, 0.08]) addCrest(-1, -s0 * T_IN);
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
    ["Outlook", async () => { const o = (await getJson("/api/status")).outlook; return o && o.ok ? "ok" : "warn"; }],
    ["Calendar", async () => (Array.isArray((await getJson("/api/meetings?hours=12")).meetings) ? "ok" : "warn")],
    ["Teams", async () => { const t = (await getJson("/api/status")).teams; return t ? (t.ok ? "ok" : "warn") : "off"; }],
    ["Pulse", async () => { const p = await getJson("/api/pulse/status"); return p.configured ? (p.error || p.last_error ? "warn" : "ok") : "off"; }],
    ["Toolkit", async () => { const t = await getJson("/api/toolkit/settings"); return t.configured && t.password_saved ? "ok" : "off"; }],
    ["Asana", async () => ((await getJson("/api/status")).asana ? "ok" : "off")],
  ];
  const LABEL = { ok: "online", warn: "check", off: "not set up", err: "offline" };

  function runChecks(deadline) {
    let done = 0;
    const attempt = (check) => Promise.resolve().then(check).catch(() => "err");
    return Promise.all(CHECKS.map(([name, check], i) => {
      const state = div("sp-sys-state", "…");
      const row = div("sp-sys pending", div("sp-sys-dot"), div("sp-sys-name", name), state);
      systems.append(row);
      return sleep(reduced ? 0 : i * 110).then(async () => {
        let result = await attempt(check);
        // Not up yet (Outlook's first read after a start, a reader still loading): look again until the launch is due.
        while ((result === "warn" || result === "err") && Date.now() + RETRY_MS < deadline) {
          state.textContent = "connecting…";
          await sleep(RETRY_MS);
          result = await attempt(check);
        }
        row.className = `sp-sys ${result}`;
        state.textContent = LABEL[result];
        pulse(result);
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
      sound.wantIn = 1;                       // sound coming: waves roll in and crash on the mark
      await sleep(80);
      overlay.classList.add("drawing");       // the mark's outline draws in, then fills (splash.css)
      await sleep(620);
      sound.wantIn = 0;                       // the last wave in is the big one
      const lastIn = crests.filter((c) => c.dir < 0).pop();
      if (lastIn) { lastIn.big = true; lastIn.amp = 1.3; }
      await sleep(Math.max(0, (lastIn ? (lastIn.born + T_IN) * 1000 : 0) - (performance.now() - sound.t0)) + 40);
      overlay.classList.add("assembled");     // the name appears as it crashes
      sound.wantOut = 1; sound.out = 1; sound.lastOut = -9;  // sound going: the mark pumps waves back out on a beat
      await sleep(350);
    }
    if (gate) {  // wait for Windows Hello; the desktop replaces the page once it's done
      phase.textContent = "Sign in";
      overlay.classList.add("waiting");
      return;
    }
    phase.textContent = "Checking your systems";
    overlay.classList.add("syncing");
    const readyAt = t0 + LAUNCH_MS - READY_MS;
    await runChecks(readyAt);
    await sleep(Math.max(readyAt - Date.now(), 300));   // the whole launch takes about LAUNCH_MS; the sync reads first
    if (finished) return;
    phase.textContent = "Ready";
    overlay.classList.add("ready");
    sound.wantOut = 0.25;                     // easing off before the fade
    await sleep(READY_MS);
    finish();
  }

  play();
  if (!gate) setTimeout(finish, 12000);        // safety net: never block the app
})();
