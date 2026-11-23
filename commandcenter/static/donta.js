// Donta (donta.py), a test tab: Joe's mail, today's calendar and Teams chats read through Donta, side by side with
// what Command Center reads from Outlook and its Teams reader, plus Donta's catch-up. Read only: nothing here sends,
// drafts, moves or marks anything. Donta's text is other people's mail and chat, so it's only ever shown as text.
(() => {
  const CC = window.CC;
  if (!CC) return;
  const { el, api, guarded, confirmDialog, toast } = CC;

  const PARTS = [
    { id: "mail", title: "Mail", sub: "newest 25 in the Inbox", left: "Donta", right: "Outlook" },
    { id: "calendar", title: "Today's calendar", sub: "today's events", left: "Donta", right: "Outlook" },
    { id: "teams", title: "Teams chats", sub: "recent chats", left: "Donta", right: "CC's Teams reader" },
    { id: "catchup", title: "Donta catch-up", sub: "points from your email and Teams waiting on you" },
  ];
  const MARK = {
    both: { text: "✓", cls: "both", tip: "In both" },
    donta: { text: "D", cls: "donta", tip: "Only in Donta" },
    outlook: { text: "O", cls: "outlook", tip: "Only in Outlook / CC" },
    older: { text: "·", cls: "older", tip: "Past the other side's newest list, so not counted" },
  };

  let info = null;
  let poll = null;
  const results = {};
  const statusLine = el("p", { class: "dn-status", role: "status" }, "");
  const actions = el("div", { class: "dn-actions" });
  const cards = el("div", { class: "dn-grid" });
  const say = (t) => { statusLine.textContent = t; };

  const time = (iso) => {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(+d)) return "";
    const today = new Date().toDateString() === d.toDateString();
    return today ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
      : d.toLocaleDateString([], { month: "short", day: "numeric" }) + " " + d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  };

  function renderActions() {
    const s = info?.signin;
    const waiting = s && ["starting", "browser"].includes(s.step);
    const kids = [];
    if (!info) { actions.replaceChildren(); return; }
    if (!info.signed_in) {
      kids.push(el("button", { type: "button", class: "small", disabled: waiting, onclick: signin }, waiting ? "Waiting for the browser…" : "Sign in to Donta"));
      if (waiting) kids.push(el("button", { type: "button", class: "small subtle", onclick: () => guarded(() => api("/api/donta/signin/cancel", {})) }, "Cancel"));
    } else {
      kids.push(el("button", { type: "button", class: "small", onclick: () => loadAll(true) }, "↻ Compare again"));
      kids.push(el("button", { type: "button", class: "small subtle", onclick: () => api("/api/open", { url: info.approvals_url }).catch(() => {}) }, "Donta Approvals"));
      kids.push(el("button", { type: "button", class: "small subtle", onclick: signout }, "Sign out"));
    }
    actions.replaceChildren(...kids);
    if (s?.step === "failed" && s.error && !info.signed_in) say(s.error);
    else if (waiting) say("Finish signing in in your browser. Command Center is waiting (5 minutes at most).");
    else if (!info.signed_in) say("Not signed in. Command Center signs in to Donta as its own app; after that, turn on Outlook and Teams for “Command Center” in Donta's Approvals.");
  }

  async function signin() {
    await guarded(async () => {
      await api("/api/donta/signin", {});
      info = { ...info, signin: { step: "starting" } };
      renderActions();
      clearInterval(poll);
      poll = setInterval(async () => {
        info = await api("/api/donta").catch(() => info);
        const step = info?.signin?.step;
        if (!["starting", "browser"].includes(step)) {
          clearInterval(poll);
          renderActions();
          if (info.signed_in) { toast("Signed in to Donta"); loadAll(true); }
        } else renderActions();
      }, 1500);
    });
  }

  async function signout() {
    if (!await confirmDialog("Sign out of Donta?", "Command Center's Donta sign-in is deleted from Credential Manager. Donta itself and your other apps aren't touched.")) return;
    await guarded(async () => { await api("/api/donta/disconnect", {}); await load(); });
  }

  function counts(r, part) {
    const c = r.counts || {};
    const bits = [`${c.both || 0} in both`];
    if (c.donta) bits.push(`${c.donta} only in Donta`);
    if (c.outlook) bits.push(`${c.outlook} only in ${part.right}`);
    if (c.older) bits.push(`${c.older} past the other's list`);
    return bits.join(" · ") + `  (Donta ${r.donta_total ?? 0}, ${part.right} ${r.outlook_total ?? 0})`;
  }

  function card(part) {
    const r = results[part.id];
    const head = el("div", { class: "dn-head" }, el("h3", {}, part.title), el("span", { class: "muted" }, part.sub));
    const body = [];
    if (!r) body.push(el("p", { class: "muted" }, info?.signed_in ? "Reading…" : "Sign in to compare."));
    else if (r.error) {
      body.push(el("p", { class: `dn-error ${r.error}` }, r.message || "Couldn't read it."));
      if (r.error === "not_approved") body.push(el("button", { type: "button", class: "small", onclick: () => api("/api/open", { url: info.approvals_url }).catch(() => {}) }, "Open Donta Approvals"));
    } else if (part.id === "catchup") {
      body.push(el("p", { class: "dn-sum" }, `${r.total} point${r.total === 1 ? "" : "s"} waiting`));
      body.push(el("ul", { class: "dn-points" }, ...(r.points || []).map((p) => el("li", {},
        el("div", { class: "dn-text" }, p.text),
        el("div", { class: "muted dn-meta" }, [p.who, p.where, p.project].filter(Boolean).join(" · "))))));
      if (!r.points?.length && r.fields?.length) body.push(el("p", { class: "muted" }, `Donta's fields: ${r.fields.join(", ")}`));
    } else {
      body.push(el("p", { class: "dn-sum" }, counts(r, part)));
      if (part.id === "mail") {
        if (r.lacks?.length) body.push(el("p", { class: "dn-gap" }, `Donta doesn't give: ${r.lacks.join(", ")}`));
        if (r.has?.length) body.push(el("p", { class: "muted" }, `Donta gives: ${r.has.join(", ")}`));
      }
      if (part.id === "teams" && !r.reader_at) body.push(el("p", { class: "muted" }, "CC's Teams reader hasn't read yet since the start."));
      body.push(el("ol", { class: "dn-rows" }, ...(r.rows || []).map((row) => {
        const m = MARK[row.match] || MARK.older;
        return el("li", { class: `dn-row ${m.cls}` },
          el("span", { class: `dn-mark ${m.cls}`, title: m.tip, "aria-label": m.tip }, m.text),
          el("span", { class: "dn-time", title: row.at || "" }, time(row.at)),
          el("span", { class: "dn-who" }, row.who || ""),
          el("span", { class: "dn-subj", title: row.extra || "" }, row.subject || ""));
      })));
      if (r.fields?.length) body.push(el("details", { class: "dn-fields" }, el("summary", {}, "Fields Donta returned"), el("p", { class: "muted" }, r.fields.join(", "))));
    }
    if (r?.read_at) body.push(el("p", { class: "muted dn-at" }, `Read ${time(r.read_at)}`));
    return el("section", { class: "dn-card", "data-part": part.id }, head, ...body);
  }

  function renderCards() { cards.replaceChildren(...PARTS.map(card)); }

  async function loadAll(fresh = false) {
    if (!info?.signed_in) { renderCards(); return; }
    say(fresh ? "Comparing…" : "");
    await Promise.all(PARTS.map(async (p) => {
      try { results[p.id] = await api(`/api/donta/compare?part=${p.id}${fresh ? "&fresh=1" : ""}`); }
      catch { results[p.id] = { error: "failed", message: "That couldn't be read right now." }; }
      renderCards();
    }));
    const blocked = PARTS.filter((p) => results[p.id]?.error === "not_approved").length;
    say(blocked ? "Some parts need your OK in Donta's Approvals (turn on Outlook and Teams for “Command Center”), then Compare again." : "Read only: nothing is sent, drafted, moved or marked.");
  }

  async function load() {
    info = await api("/api/donta");
    renderActions();
    for (const k of Object.keys(results)) if (!info.signed_in) delete results[k];
    await loadAll(false);
  }

  function render(section) {
    section.append(el("div", { class: "dn-wrap" },
      el("div", { class: "dn-top" },
        el("h2", {}, "Donta ", el("span", { class: "tag" }, "test")),
        actions),
      el("p", { class: "muted" }, "Your mail, today's calendar and Teams chats as Donta reads them (Microsoft Graph, through donta.io), next to what Command Center reads from Outlook and its Teams reader. ✓ in both, D only in Donta, O only in Outlook / CC."),
      statusLine,
      cards));
    load().catch(() => say("Couldn't load the Donta tab."));
  }

  CC.registerTab({ id: "donta", label: "Donta", pane: "comms", render, onShow: () => load().catch(() => {}) });
  CC.addPaletteSource(() => [
    { group: "Commands", label: "Donta (test)", hint: "compare Donta with Outlook", run: () => CC.openTab("donta") },
  ]);
})();
