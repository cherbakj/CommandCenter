// Window zoom (Joe's call 2026-12-03: "scale up or down the view on the application for utilizing more space on a
// smaller screen"). Ctrl + / Ctrl - / Ctrl 0 and Ctrl + mouse wheel, Tools ▾ > Zoom, Ctrl+K "Zoom in / out / 100%"
// and Profile > Zoom scale the whole window, as a browser's zoom does: text, icons, the rail and spacing, and the
// layouts see a wider or narrower window. The desktop app keeps it per screen (desktop.set_zoom, kv window:zoom), so
// the laptop screen can sit at 80% while the ultrawide stays at 100%. In a browser (serve mode) its own zoom does it.
(() => {
  const CC = window.CC;
  if (!CC) return;
  const { el, api, toast } = CC;
  let st = { available: false, zoom: 100, steps: [] };
  const listeners = new Set();

  const changed = () => listeners.forEach((fn) => { try { fn(st); } catch { /* a closed panel */ } });

  async function send(body, say = true) {
    try {
      const r = await api("/api/window/zoom", body);
      if (!r || !r.available) return;
      const before = st.zoom;
      st = { ...st, ...r };
      changed();
      if (say && (r.zoom !== before || body.step)) toast(`Zoom ${r.zoom}% on this screen`);
    } catch (e) { toast(`Zoom: ${e.message}`); }
  }
  const zoomIn = () => send({ step: 1 });
  const zoomOut = () => send({ step: -1 });
  const reset = () => send({ zoom: 100 });

  // Keys: only in the desktop app (a browser's own zoom handles them there).
  document.addEventListener("keydown", (e) => {
    if (!st.available || !e.ctrlKey || e.altKey || e.metaKey) return;
    const k = e.key;
    if (k === "=" || k === "+" || e.code === "NumpadAdd") { e.preventDefault(); zoomIn(); }
    else if (k === "-" || k === "_" || e.code === "NumpadSubtract") { e.preventDefault(); zoomOut(); }
    else if ((k === "0" || e.code === "Numpad0") && !e.shiftKey) { e.preventDefault(); reset(); }
  }, true);
  // Ctrl + wheel: one step per notch, however fast the wheel turns.
  let wheelAt = 0;
  document.addEventListener("wheel", (e) => {
    if (!st.available || !e.ctrlKey) return;
    e.preventDefault();
    const now = Date.now();
    if (now - wheelAt < 150 || !e.deltaY) return;
    wheelAt = now;
    (e.deltaY < 0 ? zoomIn : zoomOut)();
  }, { passive: false, capture: true });

  // − 90% + (Profile > Zoom, Tools ▾).
  function control() {
    const out = el("span", { class: "zm-out", "aria-live": "polite" });
    const minus = el("button", { type: "button", class: "small subtle", title: "Zoom out (Ctrl -)", "aria-label": "Zoom out", onclick: (e) => { e.stopPropagation(); zoomOut(); } }, "−");
    const plus = el("button", { type: "button", class: "small subtle", title: "Zoom in (Ctrl +)", "aria-label": "Zoom in", onclick: (e) => { e.stopPropagation(); zoomIn(); } }, "+");
    const back = el("button", { type: "button", class: "small subtle", title: "Back to 100% (Ctrl 0)", onclick: (e) => { e.stopPropagation(); reset(); } }, "100%");
    const box = el("div", { class: "zm-control" }, minus, out, plus, back);
    const show = () => {
      out.textContent = `${st.zoom}%`;
      minus.disabled = st.zoom <= (st.steps[0] ?? 50);
      plus.disabled = st.zoom >= (st.steps[st.steps.length - 1] ?? 150);
      back.hidden = st.zoom === 100;
    };
    const fn = () => { if (!box.isConnected && box.dataset.shown) { listeners.delete(fn); return; } box.dataset.shown = "1"; show(); };
    listeners.add(fn);
    show();
    return box;
  }

  CC.zoom = {
    get: () => ({ ...st }),
    in: zoomIn, out: zoomOut, reset,
    control,  // − 90% + 100%: Profile uses it
  };
  CC.addPaletteSource(() => st.available ? [
    { group: "Commands", label: "Zoom in", hint: `Ctrl + · now ${st.zoom}% on this screen`, run: zoomIn },
    { group: "Commands", label: "Zoom out", hint: `Ctrl - · now ${st.zoom}% on this screen`, run: zoomOut },
    { group: "Commands", label: "Zoom: back to 100%", hint: "Ctrl 0", run: reset },
  ] : []);

  // This screen's zoom again on every page load (WebView2 may start it at 100%), and the state for the controls.
  send({}, false);
})();
