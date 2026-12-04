// Today's own cards (Joe's calls 2026-12-03: "across top is the day's timeline so as it passes the next meeting gets
// closer and closer turning green - yellow and red: +15 minutes out green, -15 yellow and at time red", and "Pulse
// tickets count and monkey with me list"):
//   - the timeline (#today-line): the workday as a line, stretched to fit the day's meetings, with every timed meeting
//     on it, a now marker, and the next meeting (or the one on now) coloured: green more than 15 minutes out, amber
//     within 15, red once it's started. Its chip says when ("in 42m", "in 9m", "Now · ends in 20m") with Join and Prep.
//     Read from Today's data (cc:today), redrawn every 30 s; nothing new is fetched or stored.
//   - Pulse (#today-pulse): the open tickets' count and the ones with you (the monkey with the Pulse team, `with`
//     "Pulse team" from GET /api/pulse/tickets), oldest first; a row opens the ticket in the Pulse tab.
// Text is built with CC.el only.
(() => {
  const CC = window.CC;
  if (!CC) return;
  const { el, api } = CC;
  const SOON_MIN = 15;
  const hm = (d) => d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const hourLabel = (h) => new Date(2000, 0, 1, h).toLocaleTimeString([], { hour: "numeric" }).replace(":00", "");
  const minsText = (m) => (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`);

  // ---- the timeline ------------------------------------------------------------------------------------------
  let meetings = [];
  function readDay(d) {
    const agenda = Array.isArray(d?.agenda) ? d.agenda : [];
    meetings = agenda.filter((m) => !m.all_day && m.start && m.end)
      .map((m) => ({ ...m, s: new Date(m.start), e: new Date(m.end) }))
      .filter((m) => !Number.isNaN(+m.s) && !Number.isNaN(+m.e) && m.e - m.s < 12 * 3600e3)
      .sort((a, b) => a.s - b.s);
    drawLine();
  }
  // The meeting that matters now: the one on (not lunch), else the next to start today.
  function focusMeeting(now) {
    const real = meetings.filter((m) => !m.lunch);
    return real.find((m) => m.s <= now && m.e > now) || real.find((m) => m.s > now) || null;
  }
  function stateOf(m, now) {
    if (!m) return "";
    if (m.s <= now) return "now";
    return (m.s - now) / 60000 <= SOON_MIN ? "soon" : "later";
  }
  function drawLine() {
    const box = document.querySelector("#today-line");
    if (!box) return;
    const now = new Date();
    const wd = CC.workday || { start: 8, end: 17 };
    const dayStart = new Date(now); dayStart.setHours(0, 0, 0, 0);
    const hourOf = (d) => (d - dayStart) / 3600e3;
    let from = Math.floor(wd.start), to = Math.ceil(wd.end);
    for (const m of meetings) { from = Math.min(from, Math.floor(hourOf(m.s))); to = Math.max(to, Math.ceil(hourOf(m.e))); }
    from = Math.max(0, from); to = Math.min(24, Math.max(to, from + 1));
    const pos = (d) => `${Math.min(100, Math.max(0, ((hourOf(d) - from) / (to - from)) * 100))}%`;
    const span = (a, b) => `${Math.max(0.6, ((hourOf(b) - hourOf(a)) / (to - from)) * 100)}%`;
    const next = focusMeeting(now), state = stateOf(next, now);

    const ticks = [];
    for (let h = from; h <= to; h++) ticks.push(el("span", { class: "dl-tick", style: `left:${((h - from) / (to - from)) * 100}%` }, hourLabel(h)));
    const blocks = meetings.map((m) => {
      const past = m.e <= now, on = m === next;
      const b = el("button", {
        type: "button", class: `dl-ev${past ? " past" : ""}${m.lunch ? " lunch" : ""}${on ? ` focus ${state}` : ""}`,
        style: `left:${pos(m.s)};width:${span(m.s, m.e)}`,
        title: `${hm(m.s)} – ${hm(m.e)} · ${m.lunch ? "Lunch" : m.subject || "(no subject)"}${m.location ? ` · ${m.location}` : ""}`,
        "aria-label": `${m.lunch ? "Lunch" : m.subject || "Meeting"}, ${hm(m.s)} to ${hm(m.e)}`,
        onclick: () => (m.lunch ? null : CC.prepDialog?.(m.id, m)),
      }, el("span", { class: "dl-ev-t" }, m.lunch ? "Lunch" : m.subject || "Meeting"));
      return b;
    });
    const inDay = now >= new Date(dayStart.getTime() + from * 3600e3) && now <= new Date(dayStart.getTime() + to * 3600e3);
    const nowMark = inDay ? el("span", { class: "dl-now", style: `left:${pos(now)}`, title: `Now ${hm(now)}` }) : null;
    const done = inDay ? el("span", { class: "dl-done", style: `width:${pos(now)}` }) : null;

    let chip;
    if (next) {
      const mins = Math.max(0, Math.round((next.s - now) / 60000));
      const when = state === "now" ? `Now · ends in ${minsText(Math.max(0, Math.round((next.e - now) / 60000)))}` : `in ${minsText(mins)}`;
      chip = el("div", { class: `dl-next ${state}` },
        el("span", { class: "dl-dot", "aria-hidden": "true" }),
        el("span", { class: "dl-when" }, when),
        el("span", { class: "dl-subj", title: next.subject || "" }, next.subject || "Meeting"),
        el("span", { class: "dl-times" }, `${hm(next.s)} – ${hm(next.e)}`),
        next.join_url && next.e > now ? el("button", { type: "button", class: "small primary", onclick: () => CC.joinMeeting?.(next.join_url) }, "Join") : null,
        CC.prepDialog ? el("button", { type: "button", class: "small subtle", onclick: () => CC.prepDialog(next.id, next) }, "Prep") : null);
    } else {
      chip = el("div", { class: "dl-next none" }, el("span", { class: "dl-when" },
        meetings.some((m) => !m.lunch) ? "No more meetings today" : "No meetings today"));
    }
    box.replaceChildren(
      el("div", { class: "dl-head" }, el("span", { class: "panel-label" }, "Today"), chip),
      el("div", { class: "dl-track" }, el("div", { class: "dl-rail" }, done, blocks, nowMark), el("div", { class: "dl-ticks" }, ticks)));
  }
  document.addEventListener("cc:today", (e) => readDay(e.detail));
  if (CC.todayData) readDay(CC.todayData);
  setInterval(drawLine, 30000);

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
