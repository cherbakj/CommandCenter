// Launch screen of Sonance Console (Joe's calls: 2026-11-30 the Sonance look and "a new 3d load screen that mimics
// sound coming and going"; 2026-12-03 "sounds waves crashing inward into the logo and back out. Speaker / Ocean Wave
// combo", about 5 seconds so every system shows online; 2026-12-04 "sound waves coming in towards the logo crashing
// like an ocean wave then going back out"). The sea seen from the side, its surface a waveform through the Sonance
// Console mark. While the mark draws itself in, waves roll in from both sides, grow, curl over and crash on it (spray,
// the mark thumps like a speaker cone, whitewater washes back); after the last, biggest set "Sonance Console" shows and
// the mark pumps swells back out on a beat while the sync pass checks each connected system, and each system's answer
// goes out as a swell lit in its own colour. At Ready the beat softens and the screen fades. Two 2D canvases (no WebGL,
// nothing loaded): the sea's body under the glass card, and the waves crisp above it (off the title and checks).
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
  const stage = div("sp-stage", svg, title, phase, bar, systems);
  const overlay = div("sp-overlay", field, stage, surf, skip);
  overlay.setAttribute("role", "status");
  overlay.setAttribute("aria-label", "Sonance Console is starting");
  if (gate) overlay.classList.add("gate");

  // ---- ocean waves of sound: in from both sides, crashing on the mark, back out ----------------------------------
  // Seen from the side: the sea's surface is a line through the mark (the waterline, WL), drawn like a sound's
  // waveform, with the water under it. Each wave (crests[]: dir -1 coming in, +1 going out) is a pair, one from each
  // side. Coming in, a small swell with a train of ripples behind it (a sound wave) grows as it nears the mark, its
  // front steepens and its lip curls over toward the mark (the barrel under it), and it crashes on the mark: spray
  // thrown up, a flash, the mark thumps like a speaker cone, and whitewater washes back out. Going out, the mark pushes
  // a swell out to both sides each beat (BEAT s), spreading and fading. Two lower rows echo the surface, fainter, so it
  // reads as a sea. sound.wantIn / wantOut (set by the timeline) start and stop them; sound.out sets the beat's strength.
  const TAU = Math.PI * 2, T_IN = 1.3, COLLAPSE = 0.38, EVERY_IN = 0.42, T_OUT = 2.6, BEAT = 0.6, STEP = 5;
  const sound = { in: 0, out: 0, wantIn: 0, wantOut: 0, t0: 0, raf: 0, flash: 0, lastIn: -9, lastOut: -9, t: 0 };
  const crests = [], spray = [], wash = [];
  const COLOURS = { ok: [92, 184, 46], warn: [232, 184, 75] };   // Pulse --pos / --warn, for the systems' answers
  const ECHO = [[0.2, 0.5, 0.2, 0.09], [0.45, 0.38, 0.13, 0.18], [0.75, 0.3, 0.08, 0.27]];   // row: depth, size, alpha, delay
  let fctx = null, sctx = null, W = 0, H = 0, dpr = 1;
  let cx = 0, cy = 0, r0 = 30, WL = 0, reach = 1000, hMax = 60, clipY = 0, cardL = 0, cardR = 0;
  let ys = new Float32Array(0), ye = new Float32Array(0), grads = null;
  const rand = (lo, hi) => lo + Math.random() * (hi - lo);
  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const smooth = (a, b, v) => { const x = clamp01((v - a) / (b - a)); return x * x * (3 - 2 * x); };

  function fieldSize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    for (const c of [field, surf]) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    fctx = field.getContext("2d"); sctx = surf.getContext("2d");
    for (const g of [fctx, sctx]) { g.setTransform(dpr, 0, 0, dpr, 0, 0); g.lineJoin = "round"; g.lineCap = "round"; }
    const n = Math.ceil(W / STEP) + 2;
    ys = new Float32Array(n); ye = new Float32Array(n);
    measuredAt = -1;
  }
  let measuredAt = -1, gradAt = "";
  function measure(frame = 0) {   // the mark's ring (console-logo.svg: centre 32,33, radius 22 of 64) and where the title starts
    if (frame && frame - measuredAt < 12) return;   // the card settles in its first half second; no need every frame
    measuredAt = frame;
    const m = svg.getBoundingClientRect();
    if (!m.width) { cx = W / 2; cy = H * 0.4; r0 = 28; } else {
      cx = m.left + m.width * 32 / 64; cy = m.top + m.height * 33 / 64; r0 = m.width * 22 / 64;
    }
    WL = cy + r0 * 0.72;                     // the mark stands in the water a little below its middle
    clipY = title.getBoundingClientRect().top - 6 || cy + r0 * 1.6;
    const card = stage.getBoundingClientRect();
    cardL = card.width ? card.left : cx - r0 * 8; cardR = card.width ? card.right : cx + r0 * 8;
    reach = Math.max(cx, W - cx) + 60;
    hMax = Math.max(60, Math.min(230, r0 * 3.2));
    const key = `${Math.round(cx)},${Math.round(WL)},${W},${H}`;
    if (key === gradAt) return;
    gradAt = key;
    const top = WL - hMax * 1.45;
    const body = fctx.createLinearGradient(0, top, 0, H);   // sunlit crests, the sea darkening below
    const at = (y) => clamp01((y - top) / (H - top));
    body.addColorStop(0, "rgb(130 220 248 / .5)");
    body.addColorStop(at(WL), "rgb(0 150 215 / .24)");
    body.addColorStop(at(WL + (H - WL) * 0.45), "rgb(0 95 150 / .09)");
    body.addColorStop(1, "rgb(0 50 90 / .02)");
    const crest = sctx.createLinearGradient(0, top, 0, WL);  // over the card: only the water above the waterline
    crest.addColorStop(0, "rgb(130 220 248 / .7)");
    crest.addColorStop(1, "rgb(0 150 215 / 0)");
    grads = { body, crest };
  }

  function addCrest(dir, t, opts = {}) {
    const seeds = [];
    for (let i = 0; i < 44; i++) seeds.push({ o: Math.random(), j: Math.random(), sz: rand(0.7, 2), ph: Math.random() * TAU });
    crests.push({ dir, born: t, T: opts.T || (dir < 0 ? T_IN : T_OUT), amp: opts.amp ?? 1, big: !!opts.big, thin: !!opts.thin,
      tint: opts.tint || null, side: [rand(0.86, 1), rand(0.86, 1)], seeds, st: null });
  }
  // Where the crest is (D, from the mark's centre), how tall (h), its front and back widths, how far its lip has curled
  // (k) and how much of it is left (vis); null once it's done. A wave coming in reaches the point where its lip lands
  // on the mark at its T, then collapses into whitewater for COLLAPSE s.
  const dEnd = () => r0 * 0.95 + hMax * 0.8;
  function state(c, t) {
    const s = (t - c.born) / c.T;
    if (c.dir < 0) {
      const u = Math.max(0, Math.min(1, s)), de = dEnd();
      const st = { u, D: de + (reach - de) * Math.pow(1 - u, 1.15), h: c.amp * hMax * (0.1 + 0.9 * Math.pow(u, 1.5)),
        wf: hMax * (0.28 + 0.9 * (1 - u)), wb: hMax * (0.9 + 1.1 * (1 - u)), k: smooth(0.45, 1, u), vis: 1 };
      if (s <= 1) return st;
      const v = (s - 1) * c.T / COLLAPSE;        // collapsing: it slumps forward onto the mark and spreads
      if (v >= 1) return null;
      st.D = de + (r0 * 1.05 - de) * Math.min(1, v * 1.6);
      st.h *= Math.pow(1 - v, 1.8); st.wf *= 1 + v; st.vis = 1 - v;
      return st;
    }
    if (s >= 1) return null;
    const u = Math.max(0, s), d0 = r0 * 1.1;
    return { u, D: d0 + (reach - d0) * (1 - Math.pow(1 - u, 1.7)), h: c.amp * hMax * (c.thin ? 0.24 : 0.42) * Math.pow(1 - u, 0.9),
      wf: hMax * (0.45 + 0.9 * u), wb: hMax * (0.45 + 0.9 * u), k: 0, vis: Math.pow(1 - u, 0.5) * Math.min(1, u * 10 + 0.3) };
  }
  function lift(c, st, e) {   // the wave's height at e from the mark's centre (one side): a crest with ripples behind it
    const a = c.dir < 0 ? st.D - e : e - st.D;     // > 0: ahead of the crest, in the way it's going
    let h;
    if (a >= 0) {
      const q = a / st.wf;
      h = Math.exp(-q * q) - 0.1 * Math.exp(-(q - 1.5) * (q - 1.5));   // the steep face, the water drawn down before it
    } else {
      const q = a / st.wb;
      h = Math.exp(-q * q) + 0.4 * Math.sin(TAU * a / (st.wb * 1.6)) * Math.exp(a / (st.wb * 1.8));   // the sound's train
    }
    if (c.dir < 0) h *= clamp01((e + r0 * 0.1) / (r0 * 0.5));
    else h *= clamp01(e / (r0 * 0.9));               // still at the mark itself
    return h * st.h;
  }
  function surface(out, tt, base, size) {   // the water's height across the screen at time tt
    const live = [];
    for (const c of crests) { const st = tt === sound.t ? c.st : state(c, tt); if (st) live.push([c, st]); }
    for (let i = 0; i < out.length; i++) {
      const dx = i * STEP - cx, e = Math.abs(dx), sideIx = dx < 0 ? 0 : 1;
      let y = 0;
      for (const [c, st] of live) {
        const a = c.dir < 0 ? st.D - e : e - st.D;
        if (a > st.wf * 3.2 || a < -st.wb * 5) continue;   // too far from this wave to matter
        y += lift(c, st, e) * c.side[sideIx];
      }
      out[i] = base - y * size;
    }
  }
  const yAt = (x) => {
    const f = Math.max(0, Math.min(ys.length - 1.001, x / STEP)), i = Math.floor(f);
    return ys[i] + (ys[i + 1] - ys[i]) * (f - i);
  };
  function linePath(g, arr, from = 0, to = arr.length - 1) {
    g.beginPath();
    g.moveTo(from * STEP, arr[from]);
    for (let i = from + 1; i <= to; i++) g.lineTo(i * STEP, arr[i]);
  }
  function stroke(g, glow) {   // the waterline: a soft glow under a bright core, like a waveform
    g.strokeStyle = "rgb(0 163 225)"; g.globalAlpha = 0.2 * glow; g.lineWidth = 7; g.stroke();
    g.strokeStyle = "rgb(110 212 248)"; g.globalAlpha = 0.95 * glow; g.lineWidth = 1.7; g.stroke();
  }

  const bez = (p0, p1, p2, p3, u) => { const v = 1 - u; return v * v * v * p0 + 3 * v * v * u * p1 + 3 * v * u * u * p2 + u * u * u * p3; };
  function lip(g, c, st, sgn) {   // the curl: the crest pitching forward over the mark, hooked at the tip, the barrel under it
    const a = c.side[sgn < 0 ? 0 : 1], k = st.k * st.vis, Hc = st.h * a;
    if (k <= 0.02 || Hc < 6) return;
    const xc = cx + sgn * st.D, fw = -sgn, top = yAt(xc);
    const len = Math.max(2, Math.min(Hc * (0.25 + 0.6 * k), st.D - r0 * 0.75));
    // outer edge: from the back of the crest, over the top, out and down to a tip that hooks back under
    const X = [xc - fw * Hc * 0.3, xc - fw * Hc * 0.02, xc + fw * len * 1.08, xc + fw * len * 0.82];
    const Y = [top + Hc * 0.2, top - Hc * 0.16 * k, top - Hc * 0.1 * k, top + Hc * (0.1 + 0.62 * k)];
    // underside (the barrel's roof): from the tip back into the face
    const U = [X[3], xc + fw * len * (0.5 + 0.1 * k), xc + fw * Hc * 0.16, xc + fw * Hc * 0.1];
    const V = [Y[3], top + Hc * (0.06 + 0.22 * k), top + Hc * 0.18, top + Hc * 0.55];
    g.beginPath();
    g.moveTo(X[0], Y[0]);
    g.bezierCurveTo(X[1], Y[1], X[2], Y[2], X[3], Y[3]);
    g.bezierCurveTo(U[1], V[1], U[2], V[2], U[3], V[3]);
    g.closePath();
    const fill = g.createLinearGradient(xc - fw * Hc * 0.2, top + Hc * 0.3, X[3], Y[3]);
    fill.addColorStop(0, "rgb(0 150 215 / .5)"); fill.addColorStop(0.55, "rgb(90 200 245 / .8)");
    fill.addColorStop(1, "rgb(235 249 255 / .95)");
    g.fillStyle = fill; g.globalAlpha = Math.min(1, k * 1.5); g.fill();
    g.beginPath();                               // light along the lip's back
    g.moveTo(X[0], Y[0]);
    g.bezierCurveTo(X[1], Y[1], X[2], Y[2], X[3], Y[3]);
    g.strokeStyle = "rgb(240 251 255)"; g.lineWidth = 1 + 1.2 * k; g.globalAlpha = 0.9 * k; g.stroke();
    g.fillStyle = "rgb(240 251 255)";            // foam: a fringe on the curling edge, spilling off the tip, down the face
    g.beginPath();
    for (const f of c.seeds) {
      let x, y;
      if (f.o < 0.4) {                           // along the outer edge, thicker toward the tip
        const u = 0.55 + 0.45 * Math.sqrt(f.j);
        x = bez(X[0], X[1], X[2], X[3], u) + Math.cos(f.ph) * 2.5; y = bez(Y[0], Y[1], Y[2], Y[3], u) + Math.sin(f.ph) * 2.5;
      } else if (f.o < 0.7) {                    // falling off the tip
        const r = f.j * Hc * 0.3 * k;
        x = X[3] + Math.cos(f.ph) * r * 0.5 + fw * r * 0.3; y = Y[3] + Math.abs(Math.sin(f.ph)) * r;
      } else {                                   // down the steep face
        x = xc + fw * (f.j * st.wf * 0.9); y = yAt(x) - f.o * 2.5;
      }
      const sz = f.sz * (0.45 + 0.6 * k);
      g.moveTo(x + sz, y); g.arc(x, y, sz, 0, TAU);
    }
    g.globalAlpha = 0.85 * k; g.fill();
  }
  function tints(g) {   // a system's answer: its swell lit in its colour
    for (const c of crests) {
      if (!c.tint || !c.st) continue;
      const st = c.st, [r, gg, b] = COLOURS[c.tint];
      for (const sgn of [-1, 1]) {
        const x0 = cx + sgn * (st.D - st.wb * 2.4), x1 = cx + sgn * (st.D + st.wf * 1.6);
        const i0 = Math.max(0, Math.floor(Math.min(x0, x1) / STEP)), i1 = Math.min(ys.length - 1, Math.ceil(Math.max(x0, x1) / STEP));
        if (i1 <= i0) continue;
        linePath(g, ys, i0, i1);
        g.strokeStyle = `rgb(${r} ${gg} ${b})`; g.lineWidth = 2.4; g.globalAlpha = 0.95 * st.vis; g.stroke();
      }
    }
  }
  function washDots(g) {   // whitewater riding back out on the surface
    g.fillStyle = "rgb(235 248 255)";
    for (const f of wash) {
      const k = 1 - f.age / f.life;
      g.globalAlpha = 0.8 * k;
      g.beginPath(); g.arc(f.x, yAt(f.x) - f.dy, f.sz * (0.5 + 0.5 * k), 0, TAU); g.fill();
    }
  }

  function thump(kind, strength = 1) {
    if (reduced || !svg.animate) return;
    const k = kind === "in"
      ? [{ transform: "scale(1)" }, { transform: `scale(${1 - 0.08 * strength})`, offset: 0.35 }, { transform: `scale(${1 + 0.035 * strength})`, offset: 0.7 }, { transform: "scale(1)" }]
      : [{ transform: "scale(1)" }, { transform: `scale(${1 + 0.06 * strength})`, offset: 0.22 }, { transform: "scale(1)" }];
    svg.animate(k, { duration: kind === "in" ? 380 : 480, easing: "cubic-bezier(.2, .8, .2, 1)" });
  }
  function crash(c, t) {   // both lips land on the mark: spray up and over it, whitewater washing back, a swell going out
    for (const sgn of [-1, 1]) {
      const a = c.side[sgn < 0 ? 0 : 1], Hc = c.amp * hMax * a;
      const n = c.big ? 80 : 34;
      for (let i = 0; i < n; i++) {
        spray.push({ x: cx + sgn * r0 * rand(0.85, 1.5), y: WL - Hc * rand(0.15, 0.7),
          vx: -sgn * rand(-70, c.big ? 260 : 180), vy: -rand(110, c.big ? 540 : 340),
          life: rand(0.5, 1.1), age: 0, sz: rand(0.8, 2.6), white: Math.random() < 0.65 });
      }
      for (let i = 0; i < (c.big ? 40 : 18); i++) {
        wash.push({ x: cx + sgn * r0 * rand(0.9, 2.2), vx: sgn * rand(40, 240), dy: rand(0, 3), life: rand(1, 2), age: 0, sz: rand(0.8, 2.2) });
      }
    }
    if (c.big) {                                 // the two meet over the mark: a plume
      for (let i = 0; i < 46; i++) {
        spray.push({ x: cx + rand(-0.6, 0.6) * r0, y: cy - r0 * rand(0.3, 0.9), vx: rand(-110, 110), vy: -rand(240, 620),
          life: rand(0.6, 1.2), age: 0, sz: rand(0.9, 2.8), white: Math.random() < 0.7 });
      }
    }
    addCrest(1, t, { amp: c.big ? 0.85 : 0.45 });   // the backwash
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
      if (c.dir < 0 && !c.crashed && t - c.born >= c.T) { c.crashed = true; crash(c, t); }
      if (t - c.born >= c.T + (c.dir < 0 ? COLLAPSE : 0)) crests.splice(i, 1);
    }
    for (let i = spray.length - 1; i >= 0; i--) {
      const d = spray[i];
      d.age += dt; d.vy += 640 * dt; d.x += d.vx * dt; d.y += d.vy * dt;
      if (d.age >= d.life) spray.splice(i, 1);
    }
    for (let i = wash.length - 1; i >= 0; i--) {
      const f = wash[i];
      f.age += dt; f.x += f.vx * dt; f.vx *= Math.max(0, 1 - 1.3 * dt);
      if (f.age >= f.life) wash.splice(i, 1);
    }
    sound.flash = Math.max(0, sound.flash - dt * 2.6);
  }
  function hole(g) {   // the mark stands clear of the waterline
    g.globalCompositeOperation = "destination-out";
    g.globalAlpha = 1; g.fillStyle = "rgb(0 0 0)";
    g.beginPath(); g.arc(cx, cy, r0 * 1.12, 0, TAU); g.fill();
    g.globalCompositeOperation = "source-over";
  }
  function drawField(t) {
    if (!fctx || !grads) return;
    sound.t = t;
    for (const c of crests) c.st = state(c, t);
    const g = fctx, s = sctx, last = ys.length - 1;
    g.clearRect(0, 0, W, H); s.clearRect(0, 0, W, H);
    g.globalAlpha = 1;
    if (sound.flash > 0) {                       // the crash lights the water round the mark
      const glow = g.createRadialGradient(cx, cy, 0, cx, cy, r0 * 5);
      glow.addColorStop(0, `rgb(0 163 225 / ${0.45 * sound.flash})`);
      glow.addColorStop(1, "rgb(0 163 225 / 0)");
      g.fillStyle = glow; g.fillRect(cx - r0 * 5, cy - r0 * 5, r0 * 10, r0 * 10);
    }
    for (const [depth, size, alpha, delay] of ECHO) {   // the rows nearer the viewer, fainter echoes of the surface
      surface(ye, t - delay, WL + (H - WL) * depth, size);
      linePath(g, ye);
      g.strokeStyle = "rgb(0 163 225)"; g.lineWidth = 1.2; g.globalAlpha = alpha; g.stroke();
    }
    surface(ys, t, WL, 1);
    linePath(g, ys); g.lineTo(W, H); g.lineTo(0, H); g.closePath();
    g.fillStyle = grads.body; g.globalAlpha = 1; g.fill();
    linePath(g, ys); stroke(g, 0.6);             // seen through the card's glass where the waves above stop
    hole(g);

    s.save();
    s.beginPath();                               // the waves themselves, crisp over everything but the title and checks
    s.rect(0, 0, W, clipY); s.rect(0, clipY, cardL, H - clipY); s.rect(cardR, clipY, W - cardR, H - clipY);
    s.clip();
    linePath(s, ys); s.lineTo(last * STEP, WL); s.lineTo(0, WL); s.closePath();
    s.fillStyle = grads.crest; s.globalAlpha = 1; s.fill();
    linePath(s, ys); stroke(s, 1);
    tints(s);
    washDots(s);
    hole(s);
    for (const c of crests) if (c.st && c.dir < 0) { lip(s, c, c.st, -1); lip(s, c, c.st, 1); }
    for (const d of spray) {
      const k = 1 - d.age / d.life;
      s.globalAlpha = k * (d.white ? 0.9 : 0.75);
      s.fillStyle = d.white ? "rgb(235 248 255)" : "rgb(0 163 225)";
      s.beginPath(); s.arc(d.x, d.y, d.sz * (0.6 + 0.4 * k), 0, TAU); s.fill();
    }
    s.restore();
    g.globalAlpha = 1; s.globalAlpha = 1;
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
      for (const s0 of [0.1, 0.32, 0.58]) addCrest(1, -s0 * T_OUT, { amp: 1 });
      drawField(0);
      return;
    }
    if (!signedIn && !gate) {   // waves already on their way in, so the first crashes come as the mark starts drawing
      for (const s0 of [0.68, 0.36, 0.04]) addCrest(-1, -s0 * T_IN);
      sound.lastIn = 0;           // the next set follows them, EVERY_IN apart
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
      stage.animate([{ transform: "scale(1)", filter: "blur(0)" }, { transform: "scale(1.05)", filter: "blur(6px)" }],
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
