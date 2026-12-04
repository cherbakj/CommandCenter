// Calendar tab: the next 10 days as a time grid, a column per day with time running down from the top. Outlook meetings
// are the base, overlay calendars and private personal entries (stored only on this PC, in the personal vault, never
// sent to Outlook) sit alongside at their times; all-day items and dated follow-ups are in a strip above the hours.
// Personal entries and overlay calendars come back from the server only while the personal vault is unlocked
// and Privacy mode is off (privacy.js / vault.py); otherwise a compact "locked" bar offers to unlock.
(() => {
  const CC = window.CC;
  if (!CC) return;
  const { el, api, guarded } = CC;
  const DAYS = 10;

  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = "/static/planner.css";
  document.head.append(link);

  const pad = (n) => String(n).padStart(2, "0");
  const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const dayDate = (iso) => new Date(`${iso}T00:00`);
  const clock = (iso) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const hhmm = (t) => (t ? new Date(`2000-01-01T${t}`).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "");

  let section, grid, note, lockBar, nowLine = null, range = { start: 8, end: 17 }, shownDay = "", scrolled = false;
  let personalState = { available: false, set_up: false, unlocked: false, privacy: false, waiting: 0 };

  function personalTag() { return el("span", { class: "src src-personal", title: "Personal: only on this PC, in your personal vault (your passphrase), never sent to Outlook" }, "Personal"); }

  // Runs fn once personal data is available (asks to set up / unlock the vault first). Privacy mode: nothing.
  async function withPersonal(fn, why) {
    if (CC.privacy?.isPrivate()) {
      if (!await CC.confirmDialog("Privacy mode is on", "Personal items are hidden. Turn Privacy mode off and unlock your personal vault?", "Show personal")) return;
      await CC.privacy.setPrivacy(false);
      if (!CC.privacy.available() && !await CC.privacy.ensureUnlocked(why)) return;
      return fn();
    }
    if (CC.privacy && !await CC.privacy.ensureUnlocked(why)) return;
    return fn();
  }

  // The compact bar shown instead of personal items while they're unavailable.
  function renderLockBar(ps) {
    if (!lockBar) return;
    if (ps.available) { lockBar.hidden = true; lockBar.replaceChildren(); return; }
    const text = ps.privacy ? "Privacy mode on: personal calendars hidden"
      : !ps.set_up ? (ps.waiting ? `Personal calendars: set up your personal vault to see them (${ps.waiting} waiting to move in)` : "Personal calendars: set up your personal vault to add them")
      : "Personal calendars locked";
    const label = ps.privacy ? "Show" : !ps.set_up ? "Set up" : "Unlock";
    lockBar.hidden = false;
    lockBar.replaceChildren(
      el("span", { class: "pl-lock-ico", "aria-hidden": "true" }, "🔒"),
      el("span", {}, text),
      el("button", { type: "button", class: "small alt", onclick: () => withPersonal(() => load(), "Unlock to show your personal calendars.") }, label));
  }

  function meetingRow(m) {
    const now = new Date();
    const live = new Date(m.start) <= now && now < new Date(m.end);
    return el("li", { class: `pl-mtg ${m.canceled ? "canceled" : ""} ${live ? "live" : ""} ${new Date(m.end) <= now ? "past" : ""} ${m.status === "tentative" ? "tentative" : ""}` },
      el("div", { class: "pl-time" }, m.all_day ? "All day" : `${clock(m.start)}`),
      el("div", { class: "pl-body" },
        el("div", { class: "pl-title" }, m.subject),
        el("div", { class: "muted src-line" }, CC.srcTag(m.join_url ? "meeting" : "calendar", m.organizer ? `organizer ${m.organizer}` : ""),
          [m.canceled ? "Canceled" : "", m.all_day ? "" : `until ${clock(m.end)}`, m.location, m.status && m.status !== "busy" ? m.status : ""].filter(Boolean).join(" · "))),
      el("div", { class: "pl-acts" },
        m.join_url && new Date(m.end) > now && el("button", { class: "small primary", onclick: () => CC.joinMeeting(m.join_url) }, "Join"),
        !m.all_day && CC.meetingActions ? CC.meetingActions(m, "planner") : null,
        el("button", { class: "small subtle", title: "Open in Outlook", onclick: () => guarded(() => api("/api/outlook/open", { id: m.id })) }, "Open")));
  }

  // An event from an overlay calendar (Google / iCloud), drawn in that calendar's color.
  function overlayTag(name, color) {
    const tag = el("span", { class: "src pl-ovl-tag", title: `${name}: read-only overlay calendar` }, name);
    tag.style.color = color;
    return tag;
  }

  function overlayRow(e) {
    const now = new Date();
    const live = !e.all_day && new Date(e.start) <= now && now < new Date(e.end);
    const li = el("li", { class: `pl-ovl ${live ? "live" : ""} ${!e.all_day && new Date(e.end) <= now ? "past" : ""} ${e.busy ? "pl-ovl-busy" : ""}` },
      el("div", { class: "pl-time" }, e.all_day ? "All day" : clock(e.start)),
      el("div", { class: "pl-body" },
        el("div", { class: "pl-title" }, e.busy ? "Busy" : e.title),
        el("div", { class: "muted src-line" }, overlayTag(e.calendar, e.color),
          [e.all_day ? "" : `until ${clock(e.end)}`, e.location].filter(Boolean).join(" · "))));
    li.style.borderLeftColor = e.color;
    li.style.setProperty("--ovl", e.color);
    return li;
  }

  const ITEM_LABEL = { task: "Due", flag: "Due",  // the source tag already says To Do / Flagged
    snooze: "Snooze ends", "reply-watch": "Reply check" };
  const shortDay = (iso) => dayDate(iso).toLocaleDateString([], { month: "short", day: "numeric" });

  // The real due date: overdue items are listed on today, so look the original date up in Today's data.
  function dueOf(x) {
    const t = CC.todayData;
    if (x.kind === "task") return (t?.tasks?.items || []).find((i) => i.id === x.id)?.due || (x.overdue ? null : x.day);
    if (x.kind === "flag") return (t?.followups?.flagged || []).find((i) => i.id === x.id)?.due || (x.overdue ? null : x.day);
    return null;
  }

  function itemRow(x) {
    const open = () => {
      if (x.url) return CC.openExternal(x.url);
      if (x.source === "todo") return guarded(() => api("/api/outlook/open", { id: x.id }));  // To Do task
      if (x.id && x.source !== "asana") return CC.showMail(x.id);  // flagged / snoozed / reply-check email itself
      CC.openTab("mail");
    };
    // What kind of date this is ("Due Oct 22", "Flag due Oct 24", "Reply check 3:00 PM") is a tag in the
    // meta line; only items with a clock time use the time column.
    const due = dueOf(x);
    const label = ITEM_LABEL[x.kind] || "";
    const when = x.time ? hhmm(x.time) : due ? shortDay(due) : "";
    return el("li", { class: `pl-item ${x.overdue ? "overdue" : ""} ${x.time ? "" : "no-time"}` },
      x.time ? el("div", { class: "pl-time" }, hhmm(x.time)) : null,
      el("div", { class: "pl-body" },
        el("div", { class: "pl-title" }, x.title || "(untitled)", x.overdue && el("span", { class: "tag overdue" }, "Overdue")),
        el("div", { class: "muted src-line" }, CC.srcTag(x.source),
          label && el("span", { class: `pl-due ${x.overdue ? "late" : ""}` }, [label, when].filter(Boolean).join(" ")),
          x.who ? ` ${x.who}` : "")),
      el("div", { class: "pl-acts" }, el("button", { class: "small subtle", onclick: open }, "Open")));
  }

  function personalRow(p) {
    return el("li", { class: "pl-personal", tabindex: "0", role: "button", title: "Edit personal entry",
      onclick: () => personalDialog(p), onkeydown: (e) => { if (e.key === "Enter") personalDialog(p); } },
      el("div", { class: "pl-time" }, p.all_day ? "All day" : hhmm(p.start)),
      el("div", { class: "pl-body" },
        el("div", { class: "pl-title" }, p.title),
        el("div", { class: "muted src-line" }, personalTag(), p.all_day ? "" : `until ${hhmm(p.end)}`, p.notes ? ` · ${p.notes.slice(0, 80)}` : "")));
  }

  // ---- the time grid ------------------------------------------------------------------------------------
  const LONG_HOURS = 12;  // a timed event longer than this (a multi-day hold) goes in the strip, with the all-day ones
  const hourLabel = (h) => new Date(2000, 0, 1, h).toLocaleTimeString([], { hour: "numeric" });
  const KIND_LABEL = { meeting: "Teams meeting", calendar: "Outlook", personal: "Personal", lunch: "Lunch block (not a meeting)", canceled: "Canceled (not a meeting)" };

  // A click on anything but a personal entry: its full row (Join, Notes, Open) in a dialog.
  const detail = (row) => CC.showDialog(el("ul", { class: "pl-list" }, row), el("div", { class: "row" }, el("button", { value: "cancel", class: "subtle" }, "Close")));

  // Everything on a day in one shape. cls pl-ovl and pl-b-personal are what Privacy mode and a vault lock remove
  // (privacy.js, privacy.css, dropPersonal below), so overlay and personal items must always carry them.
  function dayEvents(d) {
    const out = [];
    for (const m of d.meetings) out.push({ kind: m.lunch ? "lunch" : m.canceled ? "canceled" : m.join_url ? "meeting" : "calendar", allDay: m.all_day, start: new Date(m.start), end: new Date(m.end),
      title: m.subject, where: m.location, m, cls: m.status === "tentative" ? "tentative" : "", open: () => detail(meetingRow(m)) });
    for (const e of d.overlays || []) out.push({ kind: "overlay", allDay: e.all_day, start: new Date(e.start), end: new Date(e.end),
      title: e.busy ? "Busy" : e.title, where: e.location, calendar: e.calendar, color: e.color, cls: `pl-ovl ${e.busy ? "pl-ovl-busy" : ""}`, open: () => detail(overlayRow(e)) });
    for (const p of d.personal) out.push({ kind: "personal", allDay: p.all_day || !p.start, start: new Date(`${d.date}T${p.start || "00:00"}`), end: new Date(`${d.date}T${p.end || p.start || "00:00"}`),
      title: p.title, cls: "pl-b-personal", open: () => personalDialog(p) });
    return out.filter((e) => !Number.isNaN(e.start.getTime()));
  }

  const colored = (node, color) => { if (color) { node.style.setProperty("--ev", color); node.style.setProperty("--ovl", color); } return node; };

  function eventBlock(ev, startH, now) {
    const past = ev.end <= now, live = ev.start <= now && now < ev.end, short = ev.e - ev.s <= 0.5, brief = ev.e - ev.s < 1;
    const tip = [`${clock(ev.start)} – ${clock(ev.end)}`, ev.title, ev.where, ev.kind === "overlay" ? ev.calendar : KIND_LABEL[ev.kind]].filter(Boolean).join(" · ");
    const node = el("div", { class: `dc-ev k-${ev.kind} ${past ? "past" : ""} ${live ? "live" : ""} ${short ? "short" : ""} ${brief ? "brief" : ""} ${ev.cls}` },
      el("button", { type: "button", class: "dc-main", title: tip, "aria-label": tip, onclick: ev.open },
        el("span", { class: "dc-title" }, ev.kind === "lunch" ? "🍽 Lunch" : ev.title),
        el("span", { class: "dc-time" }, clock(ev.start), !short && el("span", { class: "pl-ev-end" }, ` – ${clock(ev.end)}`))),
      ev.m?.join_url && !past && el("button", { type: "button", class: "small primary dc-join", title: "Join the Teams meeting", "aria-label": `Join ${ev.title}`,
        onclick: () => CC.joinMeeting(ev.m.join_url) }, "Join"));
    node.style.setProperty("--t", String(ev.s - startH));
    node.style.setProperty("--h", String(Math.max(ev.e - ev.s, 0.25)));
    node.style.setProperty("--col", String(ev.col));
    node.style.setProperty("--cols", String(ev.cols));
    return colored(node, ev.color);
  }

  const stripEvent = (ev) => colored(el("button", { type: "button", class: `pl-tag k-${ev.kind} ${ev.cls}`,
    title: [ev.title, ev.where, ev.kind === "overlay" ? ev.calendar : KIND_LABEL[ev.kind]].filter(Boolean).join(" · "), onclick: ev.open }, ev.title), ev.color);

  const stripItem = (x) => el("button", { type: "button", class: `pl-tag k-fu ${x.overdue ? "overdue" : ""}`,
    title: [ITEM_LABEL[x.kind], x.title, x.who, x.overdue ? "Overdue" : ""].filter(Boolean).join(" · "), onclick: () => detail(itemRow(x)) },
    x.time ? `${hhmm(x.time)} ` : "", x.title || "(untitled)");

  function dayHead(d, isToday, weekend) {
    const date = dayDate(d.date), overlays = d.overlays || [], meetings = d.meetings.filter((m) => !m.lunch && !m.canceled).length;
    return el("div", { class: `pl-head ${isToday ? "today" : ""}` },
      el("div", { class: "pl-head-day" },
        el("div", { class: "pl-dow" }, isToday ? "Today" : date.toLocaleDateString([], { weekday: "short" })),
        el("div", { class: "pl-date" }, date.toLocaleDateString([], { month: "short", day: "numeric" }))),
      el("div", { class: "pl-counts" },
        meetings ? el("span", { class: "chip", title: "Outlook meetings" }, `${meetings} mtg`) : null,
        overlays.length ? el("span", { class: "chip pl-chip-ovl", title: "Events from your other calendars" }, `${overlays.length} other`) : null,
        d.items.length ? el("span", { class: "chip pl-chip-fu", title: "Follow-ups" }, `${d.items.length} f/u`) : null),
      el("button", { class: "icon subtle pl-add-personal", title: "Add a personal entry (personal vault, this PC only)", "aria-label": `Add personal entry on ${d.date}`,
        onclick: () => withPersonal(() => personalDialog({ day: d.date, all_day: true }), "Unlock to add a personal entry.") }, "+"));
  }

  function moveNow() {
    if (!nowLine) return;
    const now = new Date();
    const h = now.getHours() + now.getMinutes() / 60;
    nowLine.hidden = h < range.start || h > range.end;
    nowLine.style.setProperty("--t", String(h - range.start));
    nowLine.title = `Now ${clock(now)}`;
  }

  function renderGrid(days) {
    const now = new Date(), today = isoDay(now), wd = CC.workday || { start: 8, end: 17 };
    const parsed = days.map((d) => {
      const date = dayDate(d.date), dayStart = date.getTime();
      const hoursOf = (t) => Math.min(24, Math.max(0, (t.getTime() - dayStart) / 3600000));
      const all = dayEvents(d);
      const inStrip = (ev) => ev.allDay || ev.end - ev.start > LONG_HOURS * 3600000;
      const timed = all.filter((ev) => !inStrip(ev)).map((ev) => ({ ...ev, s: hoursOf(ev.start), e: Math.max(hoursOf(ev.end), hoursOf(ev.start)) }));
      return { d, timed, strip: all.filter(inStrip), isToday: d.date === today, weekend: [0, 6].includes(date.getDay()) };
    });

    // The same hours for every column: the workday at least, stretched to fit what's on.
    let startH = Math.floor(wd.start), endH = Math.ceil(wd.end);
    for (const p of parsed) for (const ev of p.timed) { startH = Math.min(startH, Math.floor(ev.s)); endH = Math.max(endH, Math.ceil(ev.e)); }
    endH = Math.max(endH, startH + 1);
    range = { start: startH, end: endH };
    const hours = [];
    for (let h = startH; h < endH; h++) hours.push(h);

    nowLine = null;
    const bodies = parsed.map((p) => {
      CC.calendarColumns(p.timed);
      const line = p.isToday ? el("div", { class: "dc-now", "aria-hidden": "true" }) : null;
      if (line) nowLine = line;
      return el("div", { class: `pl-col ${p.isToday ? "today" : ""}`, role: "group", "aria-label": dayDate(p.d.date).toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" }) },
        hours.map((h) => el("div", { class: `dc-hour ${p.weekend || h < wd.start || h >= wd.end ? "off" : ""}` })),
        el("div", { class: "dc-events" }, p.timed.map((ev) => eventBlock(ev, startH, now))),
        line);
    });
    const anyStrip = parsed.some((p) => p.strip.length || p.d.items.length);
    // Days with nothing timed on a weekend give their width to the working days.
    const track = (p) => (p.weekend && !p.timed.length ? "minmax(6rem, .6fr)" : "minmax(var(--pl-col), 1fr)");
    grid.classList.toggle("no-strip", !anyStrip);
    grid.style.setProperty("--hours", String(hours.length));
    grid.style.gridTemplateColumns = `3.4rem ${parsed.map(track).join(" ")}`;
    grid.replaceChildren(
      el("div", { class: "pl-corner" }),
      ...parsed.map((p) => dayHead(p.d, p.isToday, p.weekend)),
      ...(anyStrip ? [el("div", { class: "pl-strip-label" }, "All day"),
        ...parsed.map((p) => el("div", { class: `pl-strip ${p.isToday ? "today" : ""}` }, p.strip.map(stripEvent), p.d.items.map(stripItem)))] : []),
      el("div", { class: "pl-gutter", "aria-hidden": "true" }, hours.map((h) => el("span", {}, hourLabel(h)))),
      ...bodies);
    shownDay = today;
    moveNow();

    // First draw: if the current time is below the fold, bring it into view. Later reloads keep the scroll position.
    if (!scrolled && grid.clientHeight) {
      scrolled = true;
      if (nowLine && !nowLine.hidden) {
        const top = nowLine.getBoundingClientRect().top - grid.getBoundingClientRect().top;
        if (top > grid.clientHeight - 40) grid.scrollTop = top - grid.clientHeight / 3;
      }
    }
  }

  function personalDialog(p) {
    const title = el("input", { id: "pl-title", placeholder: "e.g. Dentist, school pickup, gym", value: p.title || "", maxlength: "200" });
    const day = el("input", { id: "pl-day", type: "date", value: p.day || isoDay(new Date()) });
    const allDay = el("input", { id: "pl-allday", type: "checkbox" });
    allDay.checked = p.all_day !== false;
    const start = el("input", { id: "pl-start", type: "time", value: p.start || "09:00" });
    const end = el("input", { id: "pl-end", type: "time", value: p.end || "10:00" });
    const notes = el("textarea", { id: "pl-notes", placeholder: "Notes (optional)", maxlength: "4000" });
    notes.value = p.notes || "";
    const times = el("div", { class: "pl-times" }, el("label", { class: "field-label", for: "pl-start" }, "Start"), start,
      el("label", { class: "field-label", for: "pl-end" }, "End"), end);
    const sync = () => { times.hidden = allDay.checked; };
    allDay.addEventListener("change", sync);
    sync();
    const err = el("p", { class: "err", hidden: true });
    const save = () => guarded(async () => {
      try {
        await api("/api/planner/personal", { id: p.id ?? null, day: day.value, title: title.value, notes: notes.value,
          all_day: allDay.checked, start: allDay.checked ? null : start.value, end: allDay.checked ? null : end.value });
      } catch (e) { err.textContent = e.message; err.hidden = false; return; }
      document.querySelector("#dialog").close();
      load();
    });
    const remove = () => guarded(async () => {
      if (!await CC.confirmDialog("Delete personal entry", `Delete "${p.title}"?`, "Delete")) return;
      await api("/api/planner/personal/delete", { id: p.id });
      load();
    });
    CC.showDialog(el("h3", {}, p.id ? "Edit personal entry" : "New personal entry"),
      el("p", { class: "muted" }, "Private: saved only on this PC in your personal vault (encrypted with your own passphrase), never sent to Outlook."),
      el("label", { class: "field-label", for: "pl-title" }, "Title"), title,
      el("label", { class: "field-label", for: "pl-day" }, "Date"), day,
      el("label", { class: "pl-check" }, allDay, "All day"), times,
      el("label", { class: "field-label", for: "pl-notes" }, "Notes"), notes, err,
      el("div", { class: "row" },
        p.id && el("button", { type: "button", class: "subtle", onclick: remove }, "Delete"),
        el("button", { value: "cancel", class: "subtle" }, "Cancel"),
        el("button", { type: "button", class: "primary", onclick: save }, "Save")));
    title.focus();
  }

  // ---- overlay calendars (Google / iCloud iCal links) ----------------------------------------------
  let calendars = [], palette = [];
  let legendCals;
  const DETAIL_LABEL = { full: "Full details (title, time, place)", titles: "Titles only (title + time)", busy: "Busy only (no title)" };
  const detailSelect = (value, attrs = {}) => {
    const sel = el("select", attrs, Object.entries(DETAIL_LABEL).map(([k, label]) => el("option", { value: k }, label)));
    sel.value = value || "titles";
    return sel;
  };

  function renderLegend() {
    legendCals.replaceChildren(...calendars.map((c) => {
      const chip = el("button", { type: "button", class: `pl-cal-chip ${c.enabled ? "" : "off"}`, "aria-pressed": String(!!c.enabled),
        title: `${c.enabled ? "Hide" : "Show"} ${c.name}${c.error ? ` (problem: ${c.error})` : ""}`,
        onclick: () => guarded(async () => { await api("/api/feeds/update", { id: c.id, enabled: !c.enabled }); await load(); }) },
        el("i", {}), c.name, c.error ? el("span", { class: "pl-cal-warn" }, "!") : null);
      chip.querySelector("i").style.background = c.color;
      return chip;
    }));
  }

  function calendarsDialog() {
    const name = el("input", { id: "cal-name", placeholder: "e.g. Family (Google), Kids (iCloud)", maxlength: "40" });
    const color = el("input", { id: "cal-color", type: "color", value: palette[calendars.length % (palette.length || 1)] || "#ff9f43" });
    const url = el("input", { id: "cal-url", type: "password", placeholder: "Paste the private iCal link (https://… or webcal://…)", autocomplete: "off", spellcheck: "false" });
    const detail = detailSelect("titles", { id: "cal-detail" });
    const err = el("p", { class: "err", hidden: true });
    const list = el("ul", { class: "list pl-cal-list" });
    const fill = () => list.replaceChildren(...(calendars.length ? calendars.map((c) => {
      const swatch = el("input", { type: "color", value: c.color, title: "Change color", "aria-label": `Color for ${c.name}` });
      swatch.addEventListener("change", () => guarded(async () => { await api("/api/feeds/update", { id: c.id, color: swatch.value }); await refreshList(); }));
      const on = el("input", { type: "checkbox", title: "Show on the calendar", "aria-label": `Show ${c.name}` });
      on.checked = !!c.enabled;
      on.addEventListener("change", () => guarded(async () => { await api("/api/feeds/update", { id: c.id, enabled: on.checked }); await refreshList(); }));
      const level = detailSelect(c.detail, { class: "pl-detail", title: "How much of each event Console keeps and shows", "aria-label": `Detail level for ${c.name}` });
      level.addEventListener("change", () => guarded(async () => { await api("/api/feeds/update", { id: c.id, detail: level.value }); await refreshList(); }));
      return el("li", {},
        swatch,
        el("div", { class: "grow" },
          el("div", { class: "title" }, c.name, el("span", { class: "tag" }, c.kind)),
          el("div", { class: c.error ? "err" : "muted" }, c.error || (c.count != null ? `${c.count} upcoming event(s) · checked ${c.fetched ? CC.when(c.fetched) : "—"}` : "Not checked yet"))),
        level,
        el("label", { class: "pl-check" }, on, "Show"),
        el("button", { type: "button", class: "small subtle", onclick: () => guarded(async () => {
          if (!await CC.confirmDialog("Remove calendar", `Remove "${c.name}" from Console? (Nothing changes in the calendar itself.)`, "Remove")) return calendarsDialog();
          await api("/api/feeds/delete", { id: c.id });
          await refreshList(true);
          calendarsDialog();
        }) }, "Remove"));
    }) : [el("li", { class: "empty" }, "No overlay calendars yet. Add one below.")]));
    const refreshList = async (silent) => {
      const data = await api("/api/feeds");
      calendars = data.feeds; palette = data.colors;
      fill(); renderLegend();
      if (!silent) load();
    };
    const add = () => guarded(async () => {
      err.hidden = true;
      if (!name.value.trim() || !url.value.trim()) { err.textContent = "Enter a name and paste the calendar's iCal link."; err.hidden = false; return; }
      try {
        const r = await api("/api/feeds", { name: name.value, url: url.value, color: color.value, detail: detail.value });
        url.value = ""; name.value = "";
        CC.showMessage("Calendar added", `${r.feed.name} is on your calendar (${r.upcoming} event(s) in the next two weeks).`);
        await refreshList(true);
        load();
      } catch (e) { err.textContent = e.message; err.hidden = false; }
    });
    fill();
    CC.wideDialog(el("h3", {}, "Overlay calendars"),
      el("p", { class: "muted" }, "Read-only: Console only reads these calendars. Nothing is added to them or copied to Outlook. Links are kept in your personal vault (your passphrase); events stay in memory, reduced to the detail level you pick."),
      list,
      el("div", { class: "panel-label gap" }, "Add a calendar"),
      el("div", { class: "pl-cal-add" },
        el("label", { class: "field-label", for: "cal-name" }, "Name"), name,
        el("label", { class: "field-label", for: "cal-color" }, "Color"), color,
        el("label", { class: "field-label", for: "cal-detail" }, "Detail"), detail,
        el("label", { class: "field-label", for: "cal-url" }, "Private iCal link"), url),
      el("p", { class: "muted pl-cal-hosts" }, "Google Calendar (calendar.google.com) and iCloud (icloud.com) links only."),
      el("details", { class: "pl-help" },
        el("summary", {}, "Where do I find the link?"),
        el("p", {}, el("b", {}, "Google Calendar (Gmail): "), "On a computer open calendar.google.com → Settings (gear) → under \"Settings for my calendars\" pick the calendar → Integrate calendar → copy \"Secret address in iCal format\". Repeat for each calendar you want (e.g. family calendars Skylight shows)."),
        el("p", {}, el("b", {}, "iCloud: "), "In the Calendar app (iPhone: Calendars → ⓘ next to the calendar) turn on \"Public Calendar\" and copy the link (starts with webcal://). Note: anyone with that link can view the calendar, so keep it private."),
        el("p", {}, el("b", {}, "Skylight: "), "Skylight shows calendars that live in Google or iCloud. Add those same calendars here.")),
      err,
      el("div", { class: "row" }, el("button", { value: "cancel", class: "subtle" }, "Close"),
        el("button", { type: "button", class: "primary", onclick: add }, "Add calendar")));
    name.focus();
  }

  function render(section) {
    note = el("div", { class: "muted pl-note" });
    lockBar = el("div", { class: "pl-lockbar", hidden: true, role: "status" });
    grid = el("div", { class: "pl-cal", tabindex: "0", "aria-label": "The next 10 days" }, el("div", { class: "muted pl-loading" }, "Loading the next 10 days…"));
    legendCals = el("span", { class: "pl-legend pl-legend-cals" });
    section.replaceChildren(
      el("div", { class: "toolbar pl-toolbar" },
        el("span", { class: "panel-label" }, `Next ${DAYS} days`),
        el("span", { class: "pl-legend" }, CC.srcTag("calendar"), CC.srcTag("meeting"), CC.srcTag("todo"), CC.srcTag("flagged"), personalTag()),
        legendCals,
        el("span", { class: "spacer" }),
        el("button", { class: "small alt pl-personal-btn", onclick: () => withPersonal(calendarsDialog, "Unlock to manage your overlay calendars.") }, "Calendars"),
        el("button", { class: "small pl-personal-btn", onclick: () => withPersonal(() => personalDialog({ day: isoDay(new Date()), all_day: true }), "Unlock to add a personal entry.") }, "+ Personal"),
        el("button", { class: "small", onclick: () => load() }, "↻ Refresh")),
      lockBar, note, grid);
  }

  let loadSeq = 0;
  async function load() {
    if (!grid) return;
    const seq = ++loadSeq;
    await guarded(async () => {
      const [data, cals] = await Promise.all([api(`/api/planner?days=${DAYS}`), api("/api/feeds")]);
      if (seq !== loadSeq) return;  // the privacy state changed meanwhile; a newer load is on its way
      calendars = cals.feeds; palette = cals.colors;
      personalState = data.personal_state || personalState;
      renderLegend();
      renderLockBar(personalState);
      const problems = (data.calendars || []).filter((c) => c.error)
        .map((c) => `${(calendars.find((x) => x.id === c.id) || {}).name || "Calendar"}: ${c.error}`);
      note.textContent = [data.outlook_error ? `Outlook: ${data.outlook_error}` : "", ...problems].filter(Boolean).join(" · ");
      renderGrid(data.days);
    });
  }

  // Privacy mode / vault lock: personal items leave the page at once, then the view reloads.
  function dropPersonal() {
    loadSeq++;
    calendars = [];
    legendCals?.replaceChildren();
    grid?.querySelectorAll(".pl-b-personal, .pl-ovl, .pl-chip-ovl").forEach((n) => n.remove());
    renderLockBar({ ...personalState, ...(CC.privacy?.state || {}), available: false });
  }
  document.addEventListener("cc:privacy", (e) => {
    const st = e.detail || {};
    if (!st.available) dropPersonal();
    if (st.available !== personalState.available || st.privacy !== personalState.privacy) {
      personalState = { ...personalState, ...st };
      if (section?.classList.contains("active")) load();
    }
  });

  // Each minute while it's on show: the line moves; a new day reloads.
  setInterval(() => {
    if (!section?.classList.contains("active") || !shownDay) return;
    if (isoDay(new Date()) !== shownDay) load();
    else moveNow();
  }, 60000);

  function mount() {
    section = document.querySelector("#tab-calendar");
    if (!section) return;
    render(section);
    CC.loaders.calendar = load;
    if (section.classList.contains("active")) load();
  }

  CC.openCalendars = () => withPersonal(calendarsDialog, "Unlock to manage your overlay calendars.");
  CC.addPaletteSource(() => [
    ...(CC.privacy?.isPrivate() ? [] : [
      { group: "Commands", label: "Add personal calendar entry", hint: "personal vault, this PC only", run: () => withPersonal(() => personalDialog({ day: isoDay(new Date()), all_day: true }), "Unlock to add a personal entry.") },
      { group: "Commands", label: "Add a Google / iCloud calendar", hint: "read-only overlay", run: () => { CC.openTab("calendar"); CC.openCalendars(); } }]),
    { group: "Commands", label: "Calendar: next 10 days", hint: "", run: () => CC.openTab("calendar") },
  ]);
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", mount, { once: true }) : mount();
})();
