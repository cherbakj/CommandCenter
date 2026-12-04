"""FastAPI app: JSON API + the dashboard page. Listens on 127.0.0.1 only."""
import asyncio
import hashlib
import importlib
import json
import logging
import os
import re
import secrets
import sys
import time
import traceback
import urllib.parse
from contextlib import asynccontextmanager
from datetime import date, datetime
from pathlib import Path

from fastapi import Body, FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles

from . import alerts, config, db, orders, security, today
from . import profile as user_profile
from .connectors import asana, outlook, teams, web, webimages

log = logging.getLogger(__name__)
STATIC = Path(__file__).parent / "static"


def _load_feature_modules():
    """Optional feature modules (each in its own file) that add API routes and background jobs."""
    found = []
    for name in ("security", "toolkit", "pulse", "terminal", "vscode", "planner", "profile", "feeds", "daily", "vault", "privacy",
                 "spam", "offhours", "reminders", "snip", "hoxhunt", "meetingpop", "websites", "keeplive", "voice", "donta", "health", "appicons"):
        try:
            found.append(importlib.import_module(f".{name}", __package__))
        except ModuleNotFoundError as e:
            if e.name != f"{__package__}.{name}":
                raise  # a real import error inside the module
    return found


FEATURE_MODULES = _load_feature_modules()


def _mark_old_start_alerts_read():
    """One-time clean-up (idempotent): the unread "Command Center / Started" alerts earlier versions raised.
    Titles are encrypted, so they are compared after decrypting."""
    with db._lock:
        rows = db._db().execute("SELECT id, title FROM alerts WHERE source = 'Command Center' AND read = 0").fetchall()
        ids = [r["id"] for r in rows if db.unseal_or(r["title"]) == "Started"]
        for i in ids:
            db._db().execute("UPDATE alerts SET read = 1 WHERE id = ?", (i,))
        db._db().commit()
    if ids:
        log.info("Marked %d old 'Started' alerts read", len(ids))


def frames(exc: BaseException, limit: int = 12) -> str:
    """Where an exception happened, as "file:line function" frames (innermost last), plus the type names of the
    exceptions it was raised from. Never the messages: those can quote data (a pyodbc error can include row
    values, an Outlook error a subject)."""
    parts, seen, e = [], set(), exc
    while e is not None and id(e) not in seen and len(seen) < 4:
        seen.add(id(e))
        tb = traceback.extract_tb(e.__traceback__)[-limit:]
        where = " > ".join(f"{os.path.basename(f.filename)}:{f.lineno} {f.name}" for f in tb)
        parts.append(f"{type(e).__name__} [{where}]" if e is not exc else f"[{where}]")
        e = e.__cause__ or e.__context__
    return " from ".join(parts)


MAINTENANCE_SECONDS = 24 * 3600


def maintenance() -> dict:
    """Encrypts plaintext left by older versions, enforces retention (config `retention:`), and VACUUMs when
    rows were sealed or deleted (or every retention.vacuum_days). Each step is its own verified transaction, so
    a failed step changes nothing and doesn't stop the others. Counts only are logged. Meeting notes are
    encrypted by daily.py itself and kept until deleted."""
    r = db.retention_settings()
    sealed, deleted, failed = {}, {}, []

    def step(name, fn, into):
        try:
            result = fn()
            into.update(result) if isinstance(result, dict) else into.__setitem__(name, result)
        except Exception as e:
            failed.append(name)
            log.error("Data maintenance step failed: %s (nothing was changed by it): %s at %s", name,
                      type(e).__name__, frames(e))

    try:
        from . import toolkit
    except ModuleNotFoundError:
        toolkit = None
    try:
        from . import offhours
    except ModuleNotFoundError:
        offhours = None
    vacuumed = False
    # The rollback journal of these steps holds the old plaintext pages: it is overwritten afterwards, not just
    # deleted (db.scrubbed_journal).
    with db.scrubbed_journal():
        step("seal", db.seal_existing, sealed)
        step("retention", lambda: db.enforce_retention(r), deleted)
        step("dismissed_followups", today.prune_dismissed, deleted)
        if toolkit:
            step("toolkit_changes", toolkit.seal_log, sealed)
            step("toolkit_changes", lambda: toolkit.prune_log(r["toolkit_changes_days"]), deleted)
        if offhours:
            step("offhours", lambda: offhours.prune(r["offhours_days"]), deleted)
        changed = any(sealed.values()) or any(deleted.values())
        try:
            vacuumed = db.vacuum(force=changed, every_days=r["vacuum_days"])
        except Exception as e:
            failed.append("vacuum")
            log.error("Data maintenance step failed: vacuum (%s)", type(e).__name__)
    log.info("Data maintenance: sealed %s, deleted %s, vacuum %s%s", sealed, deleted,
             "done" if vacuumed else "not needed", f", failed: {failed}" if failed else "")
    return {"sealed": sealed, "deleted": deleted, "vacuumed": vacuumed, "failed": failed}


async def maintenance_loop():
    """At start and then daily (see maintenance())."""
    while True:
        try:
            await asyncio.to_thread(maintenance)
        except Exception:
            log.exception("Data maintenance failed")
        await asyncio.sleep(MAINTENANCE_SECONDS)


@asynccontextmanager
async def lifespan(app: FastAPI):
    jobs = [("maintenance", maintenance_loop),  # encryption of legacy rows + retention, at start and daily
            ("outlook", outlook.watch_loop), ("websites", web.watch_loop), ("briefing", today.briefing_loop),
            ("teams", teams.watch_loop), ("orders", orders.clipboard_loop)]
    for module in FEATURE_MODULES:
        for job in getattr(module, "background", []):
            jobs.append((f"{module.__name__.rsplit('.', 1)[-1]}.{job.__name__}", job))
    tasks = []
    health = sys.modules.get(f"{__package__}.health")
    for name, job in jobs:
        task = asyncio.create_task(job(), name=name)
        if health:
            health.watch_task(task, name)  # one that stops while CC runs shows on the health light
        tasks.append(task)
    # A start is logged, not raised as an alert (each restart and test copy used to add an unread one).
    log.info("Command Center started; watching Outlook and websites")
    try:
        _mark_old_start_alerts_read()
    except Exception:
        log.exception("Couldn't mark old 'Started' alerts read")
    try:
        await asyncio.to_thread(security.folder_alert)  # once per launch, if a folder above the app is unsafe
    except Exception:
        log.exception("Couldn't check the folders above the app")
    yield
    for t in tasks:
        t.cancel()
    try:
        await asyncio.wait_for(teams.shutdown(), 20)  # the background Teams browser stays open between checks
    except Exception:
        log.exception("Couldn't close the Teams browser")


app = FastAPI(title="Sonance Console", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
app.mount("/static", StaticFiles(directory=STATIC), name="static")


@app.middleware("http")
async def local_only(request: Request, call_next):
    # The access rules live in security.py: foreign Host (DNS rebinding), cross-site fetches,
    # X-CommandCenter + Origin on non-GET (CSRF), same Windows user, session cookie.
    # security.guard() enforces them before the app is reached; this re-checks anything that
    # arrives without passing through it (e.g. the app served some other way).
    denied = security.http_denied(request)
    if denied is not None:
        return denied
    response = await call_next(request)
    if not request.scope.get("cc.guarded"):
        for name, value in security.response_headers(request.url.path):
            response.headers[name.decode()] = value.decode()
    return response


@app.exception_handler(Exception)
async def errors(request: Request, exc: Exception):
    # The log gets the exception type, the path and the code locations only (see frames()), never str(exc).
    log.error("Request failed: %s %s: %s %s", request.method, request.url.path, type(exc).__name__, frames(exc))
    return JSONResponse({"error": str(exc).splitlines()[0] if str(exc) else type(exc).__name__}, status_code=500)


_STATIC_REF = re.compile(r'(src|href)="/static/([A-Za-z0-9_./-]+)"')


def _versioned(m: re.Match) -> str:
    """/static/app.js -> /static/app.js?v=<mtime>: a changed file is a new URL, so the window never pairs a new
    index.html with an older cached script (that left window.CC undefined after a restart)."""
    try:
        v = (STATIC / m.group(2)).stat().st_mtime_ns // 1_000_000
    except OSError:
        return m.group(0)
    return f'{m.group(1)}="/static/{m.group(2)}?v={v}"'


@app.get("/")
async def index():
    page = (STATIC / "index.html").read_text(encoding="utf-8")
    return HTMLResponse(_STATIC_REF.sub(_versioned, page))


# ---- alerts / status ---------------------------------------------------------

@app.get("/api/alerts")
async def get_alerts(unread_only: bool = False):
    return {"alerts": db.list_alerts(unread_only=unread_only), "unread": db.unread_count()}


@app.post("/api/alerts/read")
async def read_alerts(id: int | None = Body(None, embed=True)):
    db.mark_read(id)
    return {"ok": True}


@app.post("/api/alerts/read-mail")
async def read_mail_alerts(id: str = Body(..., embed=True)):
    """An email was opened in Command Center (already read in Outlook): its alerts are read too."""
    return {"ok": True, "alerts_read": await asyncio.to_thread(db.mark_mail_alerts_read, id)}


@app.post("/api/alerts/clear")
async def clear_alerts():
    db.clear_alerts()
    return {"ok": True}


@app.get("/api/status")
async def status():
    t = config.section("today", {})
    return {
        "outlook": db.kv_get("outlook:status"),
        "websites": {m["name"]: db.kv_get(f"web:{m['name']}") for m in web.monitors() if m.get("enabled", True)},
        "teams": db.kv_get("teams:state") if teams.is_set_up() else None,
        "asana": await asyncio.to_thread(asana.connected),
        "focus": alerts.focus_state(),
        "ui": {"accent": user_profile.get()["accent"],
               "capture_hotkey": _capture_hotkey(),
               "workday": [t.get("workday_start", "08:00"), t.get("workday_end", "17:00")]},
        "desktop": hasattr(app.state, "show_window"),
        "config_path": str(config.CONFIG_PATH),
        "folder_security": {k: v for k, v in (await asyncio.to_thread(security.folder_security)).items()
                            if k in ("ok", "unsafe", "fix")},
        "health": await _health_summary(),
        "online_since": _online_since(),
    }


_ONLINE = {}


def _logon_time():
    """When this Windows session signed in (WTSQuerySessionInformation, WTSSessionInfo LogonTime), local, naive."""
    if "logon" in _ONLINE:
        return _ONLINE["logon"]
    import ctypes
    from ctypes import wintypes
    from datetime import datetime, timedelta, timezone

    class WTSINFOW(ctypes.Structure):
        _fields_ = [("State", wintypes.DWORD), ("SessionId", wintypes.DWORD)] +             [(n, wintypes.DWORD) for n in ("InB", "OutB", "InF", "OutF", "InC", "OutC")] +             [("WinStationName", wintypes.WCHAR * 32), ("Domain", wintypes.WCHAR * 17), ("UserName", wintypes.WCHAR * 21)] +             [(n, ctypes.c_longlong) for n in ("ConnectTime", "DisconnectTime", "LastInputTime", "LogonTime", "CurrentTime")]
    when = None
    try:
        wts = ctypes.windll.wtsapi32
        buf, size = ctypes.c_void_p(), wintypes.DWORD()
        if wts.WTSQuerySessionInformationW(None, wintypes.DWORD(0xFFFFFFFF), 24, ctypes.byref(buf), ctypes.byref(size)):
            try:
                if size.value >= ctypes.sizeof(WTSINFOW):
                    ticks = WTSINFOW.from_address(buf.value).LogonTime
                    if ticks > 0:
                        when = (datetime(1601, 1, 1, tzinfo=timezone.utc) + timedelta(microseconds=ticks // 10)).astimezone().replace(tzinfo=None)
            finally:
                wts.WTSFreeMemory(buf)
    except Exception:
        when = None
    _ONLINE["logon"] = when
    return when


def _online_since() -> str | None:
    """Today's "Online since": the earlier of today's Windows sign-in and the first keyboard / mouse input today
    (offhours.first_active_today, kept across Console restarts). None if neither is from today."""
    from datetime import date
    from . import offhours
    today = date.today()
    seen = [t for t in (_logon_time(), offhours.first_active_today(today)) if t and t.date() == today]
    return min(seen).isoformat(timespec="seconds") if seen else None


def _capture_hotkey() -> str:
    """The quick-capture hotkey as configured (desktop.py registers it), for the ? sheet; "" when it's off."""
    raw = str(config.section("ui", {}).get("capture_hotkey", "Ctrl+Alt+Space") or "").strip()
    return "" if raw.lower() in ("", "off", "none", "false") else raw


async def _health_summary():
    health = sys.modules.get(f"{__package__}.health")
    if not health:
        return None
    try:
        return await asyncio.to_thread(health.summary)
    except Exception as e:
        log.warning("Health summary failed: %s", type(e).__name__)
        return None


@app.post("/api/focus")
async def focus(minutes: int = Body(..., embed=True)):
    alerts.set_focus(minutes)
    return alerts.focus_state()


@app.post("/api/window/show")
async def show_window():
    """Used by a second launch of the app to bring the running window forward."""
    show = getattr(app.state, "show_window", None)
    if show:  # off the event loop: showing waits on the window's thread, and the server must keep answering meanwhile
        await asyncio.to_thread(show)
    else:
        alerts.open_dashboard()  # serve mode: a fresh one-time sign-in link
    return {"ok": True}


@app.post("/api/open")
async def open_external(url: str = Body(..., embed=True)):
    """Opens a link with Windows (default browser, or the Teams app for msteams: links)."""
    parts = urllib.parse.urlsplit(url)
    scheme = parts.scheme.lower()
    if (scheme not in ("http", "https", "msteams") or (scheme != "msteams" and not parts.netloc)
            or len(url) > 4000 or any(ord(c) < 32 or c == '"' for c in url)):
        raise HTTPException(400, "Only web and Teams links can be opened")
    await asyncio.to_thread(os.startfile, url)
    return {"ok": True}


@app.get("/api/weather")
async def get_weather(zip: str | None = None):
    from .connectors import weather
    if zip and zip not in [p["zip"] for p in weather.locations()]:
        raise HTTPException(400, "Unknown weather location")
    return await asyncio.to_thread(weather.current, zip)


@app.post("/api/weather/select")
async def select_weather(zip: str = Body(..., embed=True)):
    from .connectors import weather
    try:
        weather.select(zip)
    except ValueError as e:
        raise HTTPException(400, str(e))
    return await asyncio.to_thread(weather.current, zip)


# Ctrl+K search. Two scopes so the page can show the quick ones while Outlook's text search runs (~3 s):
#   scope=mail:  Inbox and Sent Items by subject, people and text (the Mail tab's search), newest 15.
#   scope=other: Teams' Recent DMs and mentions (the background read, memory only), Pulse tickets (subject, note,
#                number; only when set up) and meetings in the next 14 days (subject, place, organizer; the list is
#                read from Outlook at most once a minute).
SEARCH_MAIL_MAX = 15
_meeting_cache: dict = {}


async def _search_meetings(words: list[str]) -> list[dict]:
    if time.time() - _meeting_cache.get("at", 0) > 60:
        _meeting_cache.update(items=await outlook.call(outlook.upcoming_meetings, 24 * 14), at=time.time())
    out = []
    for m in _meeting_cache.get("items") or []:
        text = " ".join(str(m.get(k) or "") for k in ("subject", "location", "organizer")).lower()
        if all(w in text for w in words) and not m.get("lunch"):
            out.append({k: m.get(k) for k in ("id", "subject", "start", "end", "location", "join_url")})
    return out[:10]


def _search_teams(words: list[str]) -> list[dict]:
    out = []
    for r in teams.details()["recent"]:
        text = " ".join(str(r.get(k) or "") for k in ("who", "where", "preview")).lower()
        if all(w in text for w in words):
            out.append({k: r.get(k) for k in ("kind", "who", "where", "preview", "time", "unread", "link")})
    return out[:8]


async def _search_pulse(q: str) -> list[dict]:
    pulse = sys.modules.get(f"{__package__}.pulse")
    if not pulse or not pulse.is_configured():
        return []
    rows = await asyncio.to_thread(pulse.fetch, status="all", search=q, limit=8)
    return [{k: r.get(k) for k in ("ticket_no", "title", "status", "url", "mine", "updated_at")} for r in rows]


@app.get("/api/search")
async def search(q: str, scope: str = "mail"):
    q = q.strip()[:100]
    if len(q) < 3:
        return {"mail": [], "teams": [], "pulse": [], "meetings": []}
    if scope == "mail":
        found = await outlook.call(outlook.mail_view, SEARCH_MAIL_MAX, False, q, "inbox")
        return {"mail": found.get("mail", [])[:SEARCH_MAIL_MAX]}
    words = q.lower().split()
    out = {"teams": _search_teams(words), "pulse": [], "meetings": [], "errors": []}
    for key, job in (("meetings", _search_meetings(words)), ("pulse", _search_pulse(q))):
        try:
            out[key] = await job
        except Exception as e:  # one source failing (Outlook closed, VPN down) never hides the others
            log.info("Search: %s not searched (%s)", key, type(e).__name__)
            out["errors"].append(key)
    return out


@app.post("/api/reload")
async def reload_config():
    config.load()
    return {"ok": True}


# ---- today: agenda, tasks, follow-ups ----------------------------------------

@app.get("/api/today")
async def get_today(refresh: bool = False):
    return await today.build(refresh)


@app.post("/api/tasks")
async def create_task(source: str = Body(...), subject: str = Body(...), due: str | None = Body(None),
                      notes: str = Body(""), priority: str = Body("normal")):
    if not subject.strip():
        raise HTTPException(400, "Task needs a title")
    if priority not in today.PRIORITIES:
        raise HTTPException(400, "Priority is high, normal or low")
    if source == "asana":
        task_id = await asyncio.to_thread(asana.create_task, subject.strip(), due or None, notes)
        if priority != "normal":
            await asyncio.to_thread(today.set_local_priority, "asana", task_id, priority)
    else:
        task_id = await outlook.call(outlook.create_task, subject.strip(), due or None, notes, priority)
    return {"ok": True, "id": task_id}


@app.post("/api/tasks/priority")
async def task_priority(source: str = Body(...), id: str = Body(...), priority: str = Body(...)):
    """High / Normal / Low. Outlook tasks: Outlook's own Importance; Asana: kept locally (today.set_local_priority)."""
    if priority not in today.PRIORITIES:
        raise HTTPException(400, "Priority is high, normal or low")
    if source == "asana":
        if not (isinstance(id, str) and id.isascii() and id.isdigit() and len(id) <= 30):
            raise HTTPException(400, "That isn't an Asana task id")
        await asyncio.to_thread(today.set_local_priority, "asana", id, priority)
    elif source == "outlook":
        try:
            await outlook.call(outlook.set_task_priority, id, priority)
        except ValueError as e:
            raise HTTPException(400, str(e))
    else:
        raise HTTPException(400, "Unknown task source")
    return {"ok": True, "priority": priority}


_DAY = re.compile(r"\d{4}-\d{2}-\d{2}")


@app.post("/api/carryover")
async def carryover(mail: list = Body([]), tasks: list = Body([]), until: str = Body(...), day: str = Body(...),
                    tickets: int = Body(0)):
    """End-of-day carry over (the wrap-up's dialog): what Joe ticked, snoozed / moved to the next workday."""
    if not _DAY.fullmatch(day) or not until.startswith(day) or day <= date.today().isoformat():
        raise HTTPException(400, "Pick a day after today")
    try:
        datetime.fromisoformat(until)
    except ValueError:
        raise HTTPException(400, "That time doesn't look right")
    mail = [{"id": str(m.get("id")), "subject": str(m.get("subject", ""))[:300], "who": str(m.get("who", ""))[:200]}
            for m in mail if isinstance(m, dict) and m.get("id")]
    tasks = [{"source": "asana" if t.get("source") == "asana" else "outlook", "id": str(t.get("id")),
              "subject": str(t.get("subject", ""))[:300]} for t in tasks if isinstance(t, dict) and t.get("id")]
    return await today.carry_over(mail, tasks, until, day, tickets)


@app.post("/api/tasks/complete")
async def complete_task(source: str = Body(...), id: str = Body(...)):
    if source == "asana":
        await asyncio.to_thread(asana.complete, id)
    else:
        await outlook.call(outlook.complete_item, id)
    today._followup_cache.clear()  # a completed flag leaves the Flagged follow-ups at once
    return {"ok": True}


@app.post("/api/followups/dismiss")
async def dismiss_followup(id: str = Body(..., embed=True)):
    today.dismiss(id)
    return {"ok": True}


@app.post("/api/followups/undismiss")
async def undismiss_followup(id: str = Body(..., embed=True)):
    """Undo of Dismiss: the item is back in Follow-ups."""
    today.undismiss(id)
    return {"ok": True}


@app.get("/api/followups/muted")
async def muted_senders():
    return {"muted": today.muted()}


@app.post("/api/followups/mute")
async def mute_sender(sender: str = Body(..., embed=True)):
    today.mute(sender)
    return {"ok": True}


@app.post("/api/followups/unmute")
async def unmute_sender(sender: str = Body(..., embed=True)):
    today.unmute(sender)
    return {"ok": True}


@app.get("/api/followups/urgent")
async def get_urgent_people():
    from . import people
    return {"people": people.urgent_people(), "from_config": config.section("followups", {}).get("urgent_people") or [],
            "internal_domains": people.internal_domains()}


@app.post("/api/followups/urgent")
async def save_urgent_people(people_list: list = Body(..., embed=True, alias="people")):
    from . import people
    try:
        saved = people.set_urgent_people(people_list)
    except ValueError as e:
        raise HTTPException(400, str(e))
    today._followup_cache.clear()  # re-sort follow-ups with the new list
    return {"people": saved}


# Important senders (people.py): GET lists them; POST replaces the app list (`senders`, the manage dialog) or
# changes one email's entries (`add` one address / @domain, `remove` some), so two quick marks don't overwrite
# each other. Entries from config.yaml (the "VIP sender" rule) come back read-only in `from_config`.
_important_lock = asyncio.Lock()


def _important_state() -> dict:
    from . import people
    return {"senders": people.app_important_senders(), "from_config": people.config_important_senders(),
            "internal_domains": people.internal_domains(), "shared_providers": people.shared_providers(),
            "max": people.MAX_IMPORTANT}


@app.get("/api/people/important")
async def get_important_senders():
    return _important_state()


@app.post("/api/people/important")
async def save_important_senders(senders: list | None = Body(None), add: str | None = Body(None),
                                 remove: list | None = Body(None)):
    from . import people
    if senders is None and add is None and remove is None:
        raise HTTPException(400, "Nothing to change")
    async with _important_lock:
        current = people.app_important_senders() if senders is None else list(senders)
        if remove:
            drop = {str(r).strip().lower() for r in remove}
            current = [p for p in current if str(p).strip().lower() not in drop]
        if add is not None:
            current.append(add)
        try:
            saved = people.set_important_senders(current)
        except ValueError as e:
            raise HTTPException(400, str(e))
    today._followup_cache.clear()  # the "Important senders" group is rescanned with the new list
    log.info("Important senders saved: %d in the app list", len(saved))
    return _important_state()


@app.post("/api/asana/token")
async def asana_token(token: str = Body(..., embed=True)):
    return {"ok": True, "name": await asyncio.to_thread(asana.set_token, token)}


@app.post("/api/asana/disconnect")
async def asana_disconnect():
    await asyncio.to_thread(asana.disconnect)
    return {"ok": True}


# ---- teams -------------------------------------------------------------------

@app.get("/api/teams")
async def teams_info():
    try:
        activity = await outlook.call(outlook.teams_activity)
    except Exception as e:
        activity = {"error": str(e)}
    # recent: unread / recent DMs and @mentions from the background read (names and previews, memory only)
    return {"set_up": teams.is_set_up(), "state": db.kv_get("teams:state"), "url": teams.url(), "activity": activity,
            **teams.details()}


@app.get("/api/teams/recent")
async def teams_recent():
    """Today's Teams panel: the background read's Recent list only (no Outlook call, unlike /api/teams)."""
    return {"set_up": teams.is_set_up(), "state": db.kv_get("teams:state"), **teams.details()}


@app.post("/api/teams/login")
async def teams_login():
    asyncio.create_task(teams.login())
    return {"ok": True}


@app.post("/api/teams/check")
async def teams_check():
    return await teams.check()


# ---- outlook -----------------------------------------------------------------

@app.get("/api/mail")
async def mail(unread_only: bool = False, limit: int = 50, q: str = "", folder: str = "inbox"):
    """The Mail tab: all unread on top plus the newest mail (folder=sent: the newest sent mail), or (q) a search of
    the Inbox and Sent Items."""
    q = " ".join(q.split())[:100]
    if q and (len(q) < 2 or any(ord(c) < 32 for c in q)):
        raise HTTPException(400, "Type at least 2 characters to search")
    if folder not in ("inbox", "sent"):
        raise HTTPException(400, "folder must be inbox or sent")
    view = await outlook.call(outlook.mail_view, min(max(limit, 1), 200), unread_only, q, folder)
    snoozed = today.active_snoozes()
    if snoozed and not q:  # snoozed mail (a whole snoozed conversation too) is out of the list until it's back (a search still finds it)
        hidden = today.snoozed_ids()
        view["mail"] = [m for m in view["mail"] if m["id"] not in hidden]
        view["snoozed"] = sum(1 for v in snoozed.values() if v.get("kind") != "task")
    return view


@app.get("/api/mail/item")
async def mail_item(id: str):
    return await outlook.call(outlook.get_message, id)


@app.get("/api/mail/image")
async def mail_image(id: str, n: int):
    """A picture carried inside an email (the `n` from /api/mail/item's parts). Held in memory only; no-store like every
    response here."""
    found = await outlook.call(outlook.mail_image, id, n)
    if not found:
        raise HTTPException(404, "no such picture")
    return Response(content=found[0], media_type=found[1])


_web_pictures = asyncio.Semaphore(4)


@app.get("/api/mail/webimage")
async def mail_web_image(id: str, w: int):
    """A picture the email links from the web (the `w` from /api/mail/item's parts), fetched only because Joe clicked
    Show pictures on that email: this is what tells the sender it was opened. The address is read from the email
    again here (never taken from the page) and checked by webimages (public addresses only, raster types, 5 MB)."""
    url = await outlook.call(outlook.mail_web_url, id, w)
    if not url:
        raise HTTPException(404, "no such picture")
    async with _web_pictures:
        try:
            data, kind = await asyncio.to_thread(webimages.fetch, url)
        except Exception as e:
            log.info("Web picture not shown: %s", type(e).__name__)
            raise HTTPException(404, "couldn't load that picture")
    return Response(content=data, media_type=kind)


# ---- verified sending: nothing is sent unless it was reviewed first ------------------------------
# /preview builds the reply as Outlook would send it and returns a single-use approval for exactly that
# text and those recipients. /reply with send=true only works with that approval (5-minute lifetime),
# and Outlook re-checks the recipients right before sending. Opening a draft (send=false) needs no approval
# because Joe presses Send in Outlook himself.
APPROVAL_SECONDS = 300
_approvals: dict[str, dict] = {}


MAX_RECIPIENTS = 100


def _approval_key(id, text, reply_all, fields=None) -> str:
    return hashlib.sha256(json.dumps([id, reply_all, text, fields], sort_keys=True).encode("utf-8")).hexdigest()


def _reply_fields(to, cc, bcc, subject, account) -> dict | None:
    """The reply form's From / To / Cc / Bcc / Subject (None: Outlook's own reply, as triage sends it)."""
    if to is None and cc is None and bcc is None and subject is None and not account:
        return None
    clean = lambda xs: [x.strip() for x in (xs or []) if isinstance(x, str) and x.strip()]
    f = {"to": clean(to), "cc": clean(cc), "bcc": clean(bcc), "subject": subject, "account": (account or "").strip()}
    people = f["to"] + f["cc"] + f["bcc"]
    if not people:
        raise HTTPException(400, "Add at least one recipient")
    if len(people) > MAX_RECIPIENTS:
        raise HTTPException(400, f"At most {MAX_RECIPIENTS} recipients")
    if any(len(x) > 320 or any(c in x for c in "\r\n;") for x in people):
        raise HTTPException(400, "One of the recipients isn't a valid name or address")
    if subject is not None and (len(subject) > 255 or "\n" in subject or "\r" in subject):
        raise HTTPException(400, "The subject is too long")
    if len(f["account"]) > 320:
        raise HTTPException(400, "Unknown From account")
    return f


@app.post("/api/mail/reply/info")
async def mail_reply_info(id: str = Body(...), reply_all: bool = Body(False)):
    """What the reply form starts with: Outlook's own reply (From, To, Cc, Bcc, subject) and the From accounts."""
    return await outlook.call(outlook.reply_info, id, reply_all)


@app.post("/api/mail/reply/preview")
async def mail_reply_preview(id: str = Body(...), text: str = Body(...), reply_all: bool = Body(False),
                             to: list[str] | None = Body(None), cc: list[str] | None = Body(None),
                             bcc: list[str] | None = Body(None), subject: str | None = Body(None),
                             account: str | None = Body(None)):
    if not text.strip():
        raise HTTPException(400, "Write a reply first")
    if len(text) > 20000:
        raise HTTPException(400, "Reply is too long")
    fields = _reply_fields(to, cc, bcc, subject, account)
    try:
        preview = await outlook.call(outlook.reply_preview, id, text, reply_all, fields)
    except ValueError as e:
        raise HTTPException(409, str(e))
    now = time.time()
    for k in [k for k, v in _approvals.items() if v["expires"] < now]:
        _approvals.pop(k)
    approval_id = secrets.token_urlsafe(18)
    _approvals[approval_id] = {"key": _approval_key(id, text, reply_all, fields), "signature": preview["signature"],
                               "expires": now + APPROVAL_SECONDS}
    return {"approval_id": approval_id, "subject": preview["subject"], "recipients": preview["recipients"],
            "account": preview["account"], "text": text, "expires_in": APPROVAL_SECONDS}


@app.post("/api/mail/reply")
async def mail_reply(id: str = Body(...), text: str = Body(...), reply_all: bool = Body(False), send: bool = Body(True),
                     remind_days: float = Body(0), approval_id: str | None = Body(None),
                     to: list[str] | None = Body(None), cc: list[str] | None = Body(None),
                     bcc: list[str] | None = Body(None), subject: str | None = Body(None),
                     account: str | None = Body(None)):
    fields = _reply_fields(to, cc, bcc, subject, account)
    signature = None
    if send:
        approval = _approvals.pop(approval_id or "", None)  # single use, even if it then fails
        if not approval or approval["expires"] < time.time():
            raise HTTPException(409, "Review the reply before sending (the review expired or was already used)")
        if approval["key"] != _approval_key(id, text, reply_all, fields):
            raise HTTPException(409, "The reply changed after you reviewed it. Review it again.")
        signature = approval["signature"]
    try:
        info = await outlook.call(outlook.reply, id, text, reply_all, send, signature, fields)
    except ValueError as e:
        raise HTTPException(409, str(e))
    if send:  # encrypted at rest (db.kv_set); entries older than retention.mail_sent_log_days are dropped
        cutoff = db._cutoff(db.retention_settings()["mail_sent_log_days"])
        sent = [e for e in db.kv_get("mail:sent_log", []) if str(e.get("ts", "")) >= cutoff]
        sent.insert(0, {"ts": db.now(), "subject": info["subject"], "to": info["recipients"][:20], "via": "Command Center"})
        db.kv_set("mail:sent_log", sent[:200])
        if remind_days > 0:
            today.watch_for_reply(info, remind_days, id)
        today.clear_back(id)  # replied: no longer "back from snooze"
        removed = await asyncio.to_thread(db.delete_mail_alerts, id)  # replied: its alerts are done with
        if removed:
            log.info("Reply sent: removed %d alert(s) for that email", removed)
        return {"ok": True, "alerts_removed": removed}
    return {"ok": True}


@app.get("/api/mail/sent-log")
async def mail_sent_log():
    """Replies sent from Command Center: when, subject and recipients (no message bodies)."""
    return {"sent": db.kv_get("mail:sent_log", [])}


@app.post("/api/mail/read")
async def mail_read(id: str = Body(...), read: bool = Body(True)):
    await outlook.call(outlook.set_read, id, read)
    # Reading an email closes its alerts too (they'd only point at what Joe has just seen).
    alerts_read = await asyncio.to_thread(db.mark_mail_alerts_read, id) if read else 0
    return {"ok": True, "alerts_read": alerts_read}


# Unflag hands back a token; flagging again with it (Undo) restores the flag as it was: dates and flagged-on time.
# Memory only, 10 minutes.
_flag_undo: dict[str, dict] = {}


@app.post("/api/mail/flag")
async def mail_flag(id: str = Body(...), flagged: bool = Body(True), restore: str = Body("")):
    now = time.time()
    for k in [k for k, v in _flag_undo.items() if v["expires"] < now]:
        _flag_undo.pop(k)
    saved = _flag_undo.pop(restore, None) if restore else None
    state = saved["state"] if saved and saved["id"] == id else None
    before = await outlook.call(outlook.set_flag, id, flagged, state)
    today._followup_cache.clear()  # the Flagged follow-ups change at once
    token = None
    if before is not None:
        token = secrets.token_urlsafe(16)
        _flag_undo[token] = {"id": id, "state": before, "expires": now + 600}
    return {"ok": True, "restore": token}


@app.post("/api/outlook/open")
async def outlook_open(id: str = Body(..., embed=True)):
    await outlook.call(outlook.open_item, id)
    return {"ok": True}


@app.get("/api/meetings")
async def meetings(hours: int = 24):
    return {"meetings": await outlook.call(outlook.upcoming_meetings, min(hours, 24 * 14))}


@app.get("/api/meetings/next")
async def next_meetings():
    """The header's timeline and next-meeting highlight (outlook.header_meetings: `meetings` to come, `day` for the
    day's rail). An Outlook problem leaves it as it was (meetings: null, day: null)."""
    try:
        return await outlook.call(outlook.header_meetings)
    except Exception as e:
        log.info("Next meetings: not read (%s)", type(e).__name__)
        return {"meetings": None, "day": None}


@app.get("/api/meetings/prep")
async def meeting_prep(id: str):
    return await outlook.call(outlook.meeting_prep, id)


@app.post("/api/calendar/block")
async def calendar_block(subject: str = Body(...), start: str = Body(...), minutes: int = Body(60), notes: str = Body("")):
    if not 5 <= minutes <= 600:
        raise HTTPException(400, "Pick a length between 5 minutes and 10 hours")
    return {"ok": True, "id": await outlook.call(outlook.create_block, subject, start, minutes, notes)}


# ---- snooze / reminders --------------------------------------------------------

@app.get("/api/snoozes")
async def get_snoozes():
    return {"snoozes": today.active_snoozes(), "reply_watches": today.reply_watches()}


@app.post("/api/snooze")
async def snooze(id: str = Body(...), until: str = Body(...), subject: str = Body(""), who: str = Body(""), kind: str = Body("mail"),
                 also: list[str] = Body([])):
    """also: the other emails of a conversation snoozed as one (the Mail tab's conversation rows)."""
    today.snooze(id, until, {"subject": subject, "who": who, "kind": kind, "also": also[:100]})
    return {"ok": True}


@app.post("/api/unsnooze")
async def unsnooze(id: str = Body(..., embed=True)):
    today.unsnooze(id)
    return {"ok": True}


@app.post("/api/reply-watch")
async def reply_watch(id: str = Body(...), days: float = Body(2)):
    info = await outlook.call(outlook.conversation_of, id)
    today.watch_for_reply(info, days, id)
    return {"ok": True}


@app.post("/api/reply-watch/cancel")
async def cancel_reply_watch(conversation: str = Body(..., embed=True)):
    today.cancel_reply_watch(conversation)
    return {"ok": True}


# ---- orders --------------------------------------------------------------------

@app.get("/api/orders/lookup")
async def order_lookup(number: str):
    if not number.isdigit():
        raise HTTPException(400, "Order numbers are digits only")
    return await asyncio.to_thread(orders.lookup, number)


@app.get("/api/orders/status")
async def order_status():
    return {"problem": await asyncio.to_thread(orders.ready),
            "pattern": orders.settings().get("pattern", orders.DEFAULT_PATTERN)}


# ---- websites ----------------------------------------------------------------

@app.get("/api/websites")
async def websites():
    return {"monitors": [{**m, "state": db.kv_get(f"web:{m['name']}")} for m in web.monitors()]}


@app.post("/api/websites/check")
async def website_check(name: str = Body(..., embed=True)):
    m = web.find(name)
    if not m:
        raise HTTPException(404, f"No monitor named {name!r}")
    return await web.check(m)


@app.post("/api/websites/login")
async def website_login(name: str = Body(..., embed=True)):
    m = web.find(name)
    if not m:
        raise HTTPException(404, f"No monitor named {name!r}")
    asyncio.create_task(web.login(m.get("profile", "public"), m.get("login_url") or m["url"]))
    return {"ok": True}


# (The SQL tab is the docked SSMS only, Joe's call 2026-10-28: the old "CC queries" view and its /api/sql routes
#  (saved queries, connections, table browser) are gone. The order lookup (orders.py) still uses connectors/sql.py;
#  a SQL password is set with `run.cmd setpass <connection>`.)

# ---- projects (Claude Code) ------------------------------------------------------

@app.get("/api/projects")
async def get_projects():
    from . import projects
    return {"projects": await asyncio.to_thread(projects.list_projects), "claude": await asyncio.to_thread(projects.claude_path),
            "roots": [str(r) for r in projects.roots()]}


@app.post("/api/projects/launch")
async def launch_project(path: str = Body(...), resume: bool = Body(False), prompt: str = Body(""),
                         allow_unsafe: bool = Body(False)):
    from . import projects
    try:
        await asyncio.to_thread(projects.launch, path, resume, prompt, allow_unsafe)
    except projects.UnsafeFolder as e:
        return JSONResponse({"error": str(e), "unsafe_folder": True}, status_code=409)
    except ValueError as e:  # not a project / bad prompt: a 400, not a logged server error
        return JSONResponse({"error": str(e)}, status_code=400)
    return {"ok": True}


@app.post("/api/projects/folder")
async def open_project_folder(path: str = Body(..., embed=True)):
    from . import projects
    await asyncio.to_thread(projects.open_folder, path)
    return {"ok": True}


@app.post("/api/projects/new")
async def new_project(name: str = Body(..., embed=True)):
    from . import projects
    return await asyncio.to_thread(projects.create, name)


for _module in FEATURE_MODULES:
    if hasattr(_module, "router"):
        app.include_router(_module.router)
