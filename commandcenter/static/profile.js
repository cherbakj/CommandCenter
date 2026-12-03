// User profile: an initials avatar at the foot of the rail opens a panel to set name/initials, the look (Glass or
// Classic, as Pulse's switch: skin-pulse.css + shell.css, and skin-glass.css for Glass), the colors, text size,
// density and animations. Saved server-side (/api/profile) and applied immediately.
(() => {
  const CC = window.CC;
  if (!CC) return;
  const { el, api, guarded } = CC;

  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = "/static/profile.css";
  document.head.append(link);

  // The look from the last load, so the page doesn't paint in the wrong one while the profile loads (index.html
  // starts in Glass). Both looks are the Pulse skin; Glass adds data-glass. An old "cc" (retired neon) means Glass.
  const setLook = (look) => {
    const root = document.documentElement;
    root.dataset.skin = "pulse";
    root.toggleAttribute("data-glass", look !== "pulse");
  };
  try { const s = localStorage.getItem("cc-skin"); if (s) setLook(s); } catch { /* per-viewer convenience only */ }

  let profile = null, presets = {}, skins = {};
  let panelClose = null;  // aborts the open panel's "close" listener when the panel is rebuilt
  const avatar = el("button", { class: "pf-avatar", title: "Profile and appearance", "aria-label": "Profile and appearance", onclick: () => openPanel() }, "JC");

  const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return `${n >> 16} ${(n >> 8) & 255} ${n & 255}`; };
  // Text on an accent fill: dark on a light accent, white on a dark custom one (whichever contrasts more).
  const onAccent = (hex) => {
    const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    const [r, g, b] = rgb(hex).split(" ").map(Number);
    const lum = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    return lum > 0.18 ? "#031400" : "#ffffff";
  };

  function apply(p) {
    const root = document.documentElement;
    root.style.setProperty("--accent", p.accent);
    root.style.setProperty("--accent-rgb", rgb(p.accent));
    root.style.setProperty("--accent-2", p.accent2);
    root.style.setProperty("--accent-2-rgb", rgb(p.accent2));
    root.style.setProperty("--on-accent", onAccent(p.accent));
    root.style.setProperty("--pf-scale", String(p.text_scale / 100));
    root.classList.toggle("pf-compact", p.density === "compact");
    // The neon look's effects (glow, frosted panels, background motion, dot grid) are gone with it (2026-11-30).
    setLook(p.skin);
    for (const c of ["pf-no-glow", "pf-no-glass", "pf-no-aurora", "pf-no-grid"]) root.classList.add(c);
    root.classList.toggle("pf-no-motion", !p.animations);
    avatar.textContent = p.initials || "JC";
    avatar.title = `${p.name} · profile and appearance`;
    const me = document.querySelector("#rail-me-name");
    if (me) me.textContent = p.name || "";
    try {
      localStorage.setItem("cc-splash-off", p.splash ? "" : "1");
      localStorage.setItem("cc-skin", p.skin === "pulse" ? "pulse" : "glass");
    } catch { /* per-viewer convenience only */ }
  }

  function placeAvatar() {
    const slot = document.querySelector("#profile-slot") || document.querySelector(".header-right") || document.querySelector("header");
    if (slot && !avatar.isConnected) slot.id === "profile-slot" ? slot.append(avatar) : slot.prepend(avatar);
  }

  async function load() {
    const data = await api("/api/profile");
    profile = data.profile; presets = data.presets; skins = data.skins || {};
    apply(profile);
  }

  function openPanel() {
    if (!profile) return;
    const draft = { ...profile };
    const field = (label, input) => el("label", { class: "pf-field" }, el("span", { class: "field-label" }, label), input);
    const name = el("input", { id: "pf-name", value: draft.name, maxlength: "60" });
    const initials = el("input", { id: "pf-initials", value: draft.initials, maxlength: "3" });
    const accent = el("input", { id: "pf-accent", type: "color", value: draft.accent });
    const accent2 = el("input", { id: "pf-accent2", type: "color", value: draft.accent2 });
    const scale = el("input", { id: "pf-scale", type: "range", min: "70", max: "140", step: "5", value: String(draft.text_scale) });
    const scaleOut = el("span", { class: "pf-scale-out" }, `${draft.text_scale}%`);
    const density = el("select", { id: "pf-density" }, el("option", { value: "comfortable" }, "Comfortable"), el("option", { value: "compact" }, "Compact"));
    density.value = draft.density;
    const boxes = {};
    const toggle = (key, label) => {
      const box = boxes[key] = el("input", { type: "checkbox", id: `pf-${key}` });
      box.checked = !!draft[key];
      box.addEventListener("change", () => { draft[key] = box.checked; preview(); });
      return el("label", { class: "pf-toggle" }, box, label);
    };
    const lookNote = el("p", { class: "muted" }, "Glass and Classic are Pulse's own two looks: Glass is see-through over a soft Sonance blue glow, Classic is flat charcoal.");
    const err = el("p", { class: "err", hidden: true });

    const swatches = el("div", { class: "pf-presets" }, [...Object.entries(presets), ["custom", { label: "Custom" }]].map(([key, pr]) => {
      const b = el("button", { type: "button", class: `pf-preset ${draft.preset === key ? "on" : ""}`, "data-key": key,
        "aria-pressed": String(draft.preset === key), title: pr.label,
        onclick: () => {
          draft.preset = key;
          if (pr.accent) { draft.accent = pr.accent; draft.accent2 = pr.accent2; accent.value = pr.accent; accent2.value = pr.accent2; }
          markPreset(key);
          preview();
        } },
        el("span", { class: "pf-sw" }, el("i", {}), el("i", {})), pr.label);
      const [a, c] = b.querySelectorAll(".pf-sw i");
      a.style.background = pr.accent || draft.accent;
      c.style.background = pr.accent2 || draft.accent2;
      return b;
    }));
    function markPreset(key) {
      swatches.querySelectorAll(".pf-preset").forEach((x) => {
        x.classList.toggle("on", x.dataset.key === key);
        x.setAttribute("aria-pressed", String(x.dataset.key === key));
      });
    }
    const markCustom = () => { draft.preset = "custom"; markPreset("custom"); };

    // Look: Glass or Classic (both Sonance Blue unless the colors are custom).
    const skinPicker = el("div", { class: "pf-skins", role: "group", "aria-label": "Look" }, Object.entries(skins).map(([key, sk]) =>
      el("button", { type: "button", class: `pf-skin pf-skin-${key}`, "data-key": key, "aria-pressed": String((draft.skin || "glass") === key),
        onclick: () => {
          draft.skin = key;
          const pr = presets[sk.preset];
          if (pr && draft.preset !== "custom") {
            draft.preset = sk.preset; draft.accent = pr.accent; draft.accent2 = pr.accent2;
            accent.value = pr.accent; accent2.value = pr.accent2; markPreset(sk.preset);
          }
          skinPicker.querySelectorAll(".pf-skin").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.key === key)));
          preview();
        } },
        el("span", { class: "pf-skin-art", "aria-hidden": "true" }, el("i", {}), el("i", {}), el("i", {})),
        el("span", { class: "pf-skin-name" }, sk.label))));
    accent.addEventListener("input", () => { draft.accent = accent.value; markCustom(); preview(); });
    accent2.addEventListener("input", () => { draft.accent2 = accent2.value; markCustom(); preview(); });
    scale.addEventListener("input", () => { draft.text_scale = Number(scale.value); scaleOut.textContent = `${scale.value}%`; preview(); });
    density.addEventListener("change", () => { draft.density = density.value; preview(); });
    initials.addEventListener("input", () => { avatar.textContent = initials.value.toUpperCase() || "JC"; });

    function preview() { apply({ ...draft, initials: initials.value.toUpperCase() || draft.initials, name: name.value || draft.name }); }

    const dialog = document.querySelector("#dialog");
    let saved = false;
    panelClose?.abort();
    panelClose = new AbortController();
    dialog.addEventListener("close", () => { if (!saved) apply(profile); }, { once: true, signal: panelClose.signal });  // cancel = revert preview

    const save = () => guarded(async () => {
      try {
        const res = await api("/api/profile", { profile: { ...draft, name: name.value, initials: initials.value } });
        profile = res.profile;
      } catch (e) { err.textContent = e.message; err.hidden = false; return; }
      saved = true;
      apply(profile);
      dialog.close();
    });
    // The reset confirm sits inside the panel (a separate dialog would replace the panel, and cancelling
    // it would close everything). After a reset the panel reopens with the default values.
    const buttons = () => [
      el("button", { type: "button", class: "subtle", onclick: askReset }, "Reset to default"),
      el("button", { value: "cancel", class: "subtle" }, "Cancel"),
      el("button", { type: "button", class: "primary", onclick: save }, "Save profile")];
    const row = el("div", { class: "row pf-actions" }, buttons());
    function askReset() {
      const keep = el("button", { type: "button", class: "subtle", onclick: () => { row.classList.remove("pf-confirm"); row.replaceChildren(...buttons()); } }, "Keep my look");
      row.classList.add("pf-confirm");
      row.replaceChildren(
        el("span", { class: "pf-confirm-text", role: "alert" }, "Reset the look, colors, text size and animations to the default (Glass, Sonance Blue)?"),
        keep,
        el("button", { type: "button", class: "danger-solid", onclick: doReset }, "Reset"));
      keep.focus();
    }
    const doReset = () => guarded(async () => {
      try {
        profile = (await api("/api/profile/reset", {})).profile;
      } catch (e) { err.textContent = e.message; err.hidden = false; return; }
      saved = true;
      apply(profile);
      openPanel();  // same dialog, rebuilt with the reset values
    });

    const toggles = el("div", { class: "pf-toggles" }, toggle("animations", "Animations"), toggle("splash", "Launch animation"));
    CC.wideDialog(
      el("h3", {}, "Profile"),
      el("div", { class: "pf-grid" },
        el("section", {},
          el("div", { class: "panel-label" }, "You"),
          el("div", { class: "pf-row" }, field("Name", name), field("Initials", initials)),
          el("div", { class: "panel-label gap" }, "Look"), skinPicker, lookNote,
          el("div", { class: "panel-label gap" }, "Theme"), swatches,
          el("div", { class: "pf-row" }, field("Accent", accent), field("Second accent", accent2))),
        el("section", {},
          el("div", { class: "panel-label" }, "Style"),
          field("Text size", el("div", { class: "pf-scale" }, scale, scaleOut)),
          // (a div, not field()'s label: a click on a label's text would press its first button)
          CC.zoom?.get().available && el("div", { class: "pf-field" }, el("span", { class: "field-label" }, "Zoom (this screen)"), CC.zoom.control()),
          field("Spacing", density),
          toggles,
          el("p", { class: "muted" }, "Changes preview live. Saved only on this PC."))),
      err, row);
  }

  CC.addPaletteSource(() => [{ group: "Commands", label: "Profile and appearance", hint: "look, colors, text size", run: openPanel }]);
  CC.openProfile = openPanel;

  const start = () => { placeAvatar(); guarded(load); };
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", start, { once: true }) : start();
})();
