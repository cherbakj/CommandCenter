// The day's timeline and the next meeting, in the top strip between the left edge and the buttons on the right, on
// every tab (Joe's calls 2026-11-02 and 2026-12-03: "the timeline rail should be at the top where the current
// reminder is for the next meeting"; "as it passes the next meeting gets closer and closer turning green - yellow and
// red: +15 minutes out green, -15 yellow and at time red").
//   - The chip: the meeting on now, else the next one: when ("In 42m", "Now · ends in 13m", "Tomorrow 9:00 AM"),
//     subject, times and Join (Teams meetings, on the day). Green more than 15 minutes out, amber within 15, red once
//     it's started, grey on another day. Click: the Prep card.
//   - The rail: today as a line (the workday, stretched to fit the day's meetings) with each timed meeting as a block,
//     the part of the day gone shaded and a red now marker. The chip's meeting is coloured on it the same way; past
//     ones are dim, lunch hatched. A click on a block opens its Prep card.
// GET /api/meetings/next gives both (`meetings` to come, `day` for the rail) in one Outlook read a minute; the countdown,
// colours and now marker move in the page. How much shows follows the room (style.css "next meeting"): the rail goes
// first, then the times, then the subject; with no meeting today or to come, nothing shows.
(function () {
  "use strict";
  if (!window.CC) return;
  const { el, api, timeOf, duration, $ } = CC;

  const SOON_MIN = 15;    // amber from here on, the first of the meeting reminders
  const SWITCH_MIN = 5;   // a meeting still running gives way to the next one this close to its start
  const POLL_MS = 60000, TICK_MS = 15000;

  const box = $("#next-meeting");
  let meetings = [], day = [], shown = null, busy = false, railKey = "";

  const parts = {
    when: el("span", { class: "nm-when" }),
    subject: el("span", { class: "nm-subject" }),
    time: el("span", { class: "nm-time" }),
    then: el("span", { class: "nm-then" }),
  };
  const dot = el("span", { class: "nm-dot", "aria-hidden": "true" });
  const main = el("button", { type: "button", class: "nm-main", onclick: () => shown && CC.prepDialog(shown.id, shown) },
    dot, parts.when, parts.subject, parts.time, parts.then);
  const join = el("button", { type: "button", class: "small primary nm-join", onclick: () => shown?.join_url && CC.joinMeeting(shown.join_url) }, "Join");
  const chip = el("div", { class: "nm-chip" }, main, join);
  const track = el("div", { class: "nm-track" });
  const ticks = el("div", { class: "nm-ticks", "aria-hidden": "true" });
  const rail = el("div", { class: "nm-rail", role: "group", "aria-label": "Today's meetings" }, track, ticks);
  box.append(chip, rail);

  function pick(now) {
    const open = meetings.filter((m) => new Date(m.end) > now);
    const coming = open.filter((m) => new Date(m.start) > now), live = open.filter((m) => new Date(m.start) <= now);
    const nearly = coming[0] && new Date(coming[0].start) - now <= SWITCH_MIN * 60000;
    return live.length && !nearly ? { m: live[live.length - 1], then: coming[0] } : { m: coming[0] };
  }

  function dayName(d, now) {
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    return d.toDateString() === tomorrow.toDateString() ? "Tomorrow" : d.toLocaleDateString([], { weekday: "short" });
  }

  // nm-go: more than 15 minutes out (green); nm-soon: within 15 (amber); nm-live: started (red); nm-later: another day.
  function describe(m, then, now) {
    const start = new Date(m.start), end = new Date(m.end);
    const range = `${timeOf(m.start)} – ${timeOf(m.end)}`;
    if (start <= now) return { kind: "nm-live", when: "Now", time: `ends in ${duration(Math.max(1, Math.ceil((end - now) / 60000)))}`,
      then: then && new Date(then.start).toDateString() === now.toDateString() ? `then ${timeOf(then.start)}` : "", today: true };
    if (start.toDateString() !== now.toDateString()) return { kind: "nm-later", when: `${dayName(start, now)} ${timeOf(m.start)}`, time: "", then: "", today: false };
    const mins = Math.ceil((start - now) / 60000);
    return { kind: mins <= SOON_MIN ? "nm-soon" : "nm-go", when: mins <= 1 ? "Starting" : `In ${duration(mins)}`, time: range, then: "", today: true };
  }

  // ---- the rail ----------------------------------------------------------------------------------------------------
  const hourLabel = (h) => new Date(2000, 0, 1, h).toLocaleTimeString([], { hour: "numeric" }).replace(/:00|\s/g, "").toLowerCase();
  const setStyle = (node, v) => { if (node.getAttribute("style") !== v) node.setAttribute("style", v); };
  const setClass = (node, v) => { if (node.className !== v) node.className = v; };

  function drawRail(now, focus, kind) {
    const items = day.map((m) => ({ m, s: new Date(m.start), e: new Date(m.end) }))
      .filter((x) => !Number.isNaN(+x.s) && !Number.isNaN(+x.e)).sort((a, b) => a.s - b.s);
    const midnight = new Date(now); midnight.setHours(0, 0, 0, 0);
    const hourOf = (d) => Math.min(24, Math.max(0, (d - midnight) / 3600e3));
    const wd = CC.workday || { start: 8, end: 17 };
    const weekday = now.getDay() % 6 !== 0;
    let from = weekday ? Math.floor(wd.start) : 24, to = weekday ? Math.ceil(wd.end) : 0;
    for (const x of items) { from = Math.min(from, Math.floor(hourOf(x.s))); to = Math.max(to, Math.ceil(hourOf(x.e))); }
    if (from >= to) { rail.hidden = true; return; }  // a weekend with nothing on
    rail.hidden = false;
    const pct = (h) => Math.min(100, Math.max(0, ((h - from) / (to - from)) * 100));

    // Blocks and ticks are rebuilt only when the day or the range changes; colours and the now marker move in place.
    const key = `${from}-${to}|${items.map((x) => `${x.m.id}@${x.m.start}-${x.m.end}:${x.m.subject}`).join("|")}`;
    if (key !== railKey) {
      railKey = key;
      track.replaceChildren(el("span", { class: "nm-done" }), ...items.map((x) => el("button", {
        type: "button", class: "nm-ev",
        style: `left:${pct(hourOf(x.s))}%;width:${Math.max(0.8, pct(hourOf(x.e)) - pct(hourOf(x.s)))}%`,
        title: `${timeOf(x.m.start)} – ${timeOf(x.m.end)} · ${x.m.lunch ? "Lunch" : x.m.subject || "(no subject)"}${x.m.location ? ` · ${x.m.location}` : ""}`,
        "aria-label": `${x.m.lunch ? "Lunch" : x.m.subject || "Meeting"}, ${timeOf(x.m.start)} to ${timeOf(x.m.end)}`,
        onclick: () => { if (!x.m.lunch) CC.prepDialog(x.m.id, x.m); },
      }, el("span", { class: "nm-ev-t" }, x.m.lunch ? "Lunch" : x.m.subject || "Meeting"))), el("span", { class: "nm-now" }));
      const labels = [];
      const step = to - from > 12 ? 3 : to - from > 7 ? 2 : 1;
      for (let h = from; h <= to; h += step) labels.push(el("span", { class: "nm-tick", style: `left:${pct(h)}%` }, hourLabel(h % 24)));
      ticks.replaceChildren(...labels);
    }
    const nowPct = pct(hourOf(now)).toFixed(1);
    const inDay = hourOf(now) >= from && hourOf(now) <= to;
    setStyle(track.querySelector(".nm-now"), inDay ? `left:${nowPct}%` : "display:none");
    setStyle(track.querySelector(".nm-done"), `width:${hourOf(now) < from ? 0 : nowPct}%`);
    track.querySelectorAll(".nm-ev").forEach((b, i) => {
      const x = items[i];
      if (!x) return;
      const on = focus && x.m.id === focus.id && x.m.start === focus.start;
      setClass(b, `nm-ev${x.e <= now ? " past" : ""}${x.m.lunch ? " lunch" : ""}${on ? ` focus ${kind}` : ""}`);
    });
  }

  function render() {
    const now = new Date();
    const { m, then } = pick(now);
    shown = m || null;
    const show = !!m || day.length > 0;
    if (box.hidden !== !show) box.hidden = !show;
    if (!show) return;
    if (chip.hidden !== !m) chip.hidden = !m;
    let kind = "";
    if (m) {
      const d = describe(m, then, now);
      kind = d.kind;
      // Only what changed, so the button keeps the keyboard focus and the native views aren't re-checked for nothing.
      for (const k of ["when", "time", "then"]) if (parts[k].textContent !== d[k]) parts[k].textContent = d[k];
      if (parts.subject.textContent !== m.subject) parts.subject.textContent = m.subject;
      setClass(chip, `nm-chip ${d.kind}`);
      const canJoin = !!m.join_url && d.today;
      if (join.hidden === canJoin) join.hidden = !canJoin;
      const label = `${m.subject}, ${new Date(m.start).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })} ${timeOf(m.start)} – ${timeOf(m.end)}${m.location ? `, ${m.location}` : ""}. Click for attendees and recent mail.`;
      if (main.title !== label) { main.title = label; main.setAttribute("aria-label", label); }
    }
    drawRail(now, m && kind !== "nm-later" ? m : null, kind);
  }

  async function load() {
    if (busy || document.hidden) return;
    busy = true;
    try {
      const r = await api("/api/meetings/next");
      if (Array.isArray(r.meetings)) meetings = r.meetings;  // an Outlook problem keeps what's there
      if (Array.isArray(r.day)) day = r.day.filter((m) => !m.all_day);
    } catch { /* server away for a moment: same */ } finally { busy = false; }
    render();
  }

  load();
  setInterval(load, POLL_MS);
  setInterval(render, TICK_MS);
  document.addEventListener("visibilitychange", load);
  document.addEventListener("cc:today", load);  // Today has just re-read the calendar (a block was added, Rescan)
})();
