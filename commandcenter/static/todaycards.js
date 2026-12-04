// Today's own cards (Joe's call 2026-12-03: "Pulse tickets count and monkey with me list"). The day's timeline that
// was here moved to the top strip the same day (nextmeeting.js: "the timeline rail should be at the top where the
// current reminder is for the next meeting").
//   - Pulse (#today-pulse): the open tickets' count and the ones with you (the monkey with the Pulse team, `with`
//     "Pulse team" from GET /api/pulse/tickets), oldest first; a row opens the ticket in the Pulse tab.
// Text is built with CC.el only.
(() => {
  const CC = window.CC;
  if (!CC) return;
  const { el, api } = CC;

  // ---- Pulse: open tickets and the ones with you -----------------------------------------------------------------
  let pulseSeq = 0, pulseAt = 0;
  async function loadPulse(force = false) {
    const box = document.querySelector("#today-pulse");
    if (!box || (!force && Date.now() - pulseAt < 60000)) return;
    pulseAt = Date.now();
    const seq = ++pulseSeq;
    let r;
    try { r = await api("/api/pulse/tickets?status=open&limit=200"); } catch (e) {
      if (seq === pulseSeq) box.replaceChildren(head(null, null), el("div", { class: "t-body" }, el("div", { class: "err" }, e.message)));
      return;
    }
    if (seq !== pulseSeq) return;
    if (!r.configured) {
      box.replaceChildren(head(null, null), el("div", { class: "t-body muted" }, "Pulse isn't set up. ",
        el("button", { type: "button", class: "small", onclick: () => CC.openTab("pulse-feedback") }, "Set it up")));
      return;
    }
    const open = (r.tickets || []).filter((t) => t.status !== "Resolved");
    const mine = open.filter((t) => t.with === "Pulse team")
      .sort((a, b) => String(a.updated_at || a.created_at).localeCompare(String(b.updated_at || b.created_at)));
    const rows = mine.map((t) => {
      const age = t.age_days ?? null;
      const li = el("li", { class: `pt-row${t.aging === "overdue" ? " overdue" : t.aging === "warn" ? " warn" : ""}`, tabindex: "0",
        title: [t.title, t.requester && `from ${t.requester}`, t.where].filter(Boolean).join(" · ") },
        el("span", { class: "pt-no" }, t.ticket_no ? `#${t.ticket_no}` : ""),
        el("span", { class: "pt-title" }, t.title || "(no headline)"),
        el("span", { class: "pt-who" }, t.requester || ""),
        el("span", { class: "pt-age" }, age !== null ? `${age}d` : ""));
      const go = () => (t.url && CC.pulseSite?.open ? CC.pulseSite.open(t.url) : CC.openTab("pulse-feedback"));
      li.addEventListener("click", go);
      li.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
      return li;
    });
    box.replaceChildren(head(open.length, mine.length),
      el("div", { class: "t-body" }, el("div", { class: "pt-sub" }, "With you"),
        rows.length ? el("ul", { class: "list pt-list" }, rows) : el("div", { class: "muted pt-empty" }, "Nothing with you. 🎉")));
  }
  function head(openN, mineN) {
    return el("div", { class: "t-head" },
      el("span", { class: "panel-label" }, "PULSE"),
      openN === null ? null : el("span", { class: "chip", title: "Open tickets" }, `${openN} open`),
      mineN ? el("span", { class: "tw-urgent pt-mine", title: "Tickets with you" }, `${mineN} with you`) : null,
      el("span", { class: "t-tools" }, el("button", { type: "button", class: "small subtle", onclick: () => CC.openTab("pulse-feedback") }, "Pulse ›")));
  }
  document.addEventListener("cc:today", () => loadPulse());
  loadPulse(true);
})();
