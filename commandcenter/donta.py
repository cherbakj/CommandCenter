"""Donta (test tab, Joe's call 2026-11-23): Joe's mail, calendar and Teams read through Donta (donta.io), shown next
to what Command Center reads from Outlook and the Teams reader, to see whether Donta could stand in for Outlook.

Read only by construction: the only Donta tools called are in READ_TOOLS (search mail, list events, list chats,
catch-up inbox, notifications); nothing is sent, drafted, moved or marked. Results are held in memory for a minute and
never stored. Donta's text is other people's mail and chat: the page shows it as text only.

Sign-in: Donta is an MCP server (https://donta.io/mcp) behind OAuth 2.1 (its authorization server is a Supabase
project, found from Donta's own metadata). Command Center registers itself once as a client ("Command Center",
public client, PKCE) with a loopback redirect on a port of its own (kept in kv donta:client), opens the sign-in in the
default browser, and a one-shot listener on 127.0.0.1 takes the code back (state checked). The refresh token lives in
Windows Credential Manager (CommandCenter-Donta); the access token in memory only. Logs carry tool names, counts and
HTTP status codes, never tokens, Donta's text or its error messages.
"""
import asyncio
import base64
import hashlib
import http.server
import json
import logging
import os
import re
import secrets
import socket
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta

import keyring
import keyring.errors
from fastapi import APIRouter, Body, HTTPException

from . import config, db
from .connectors import outlook, teams

log = logging.getLogger(__name__)
router = APIRouter(prefix="/api/donta")

DEFAULT_URL = "https://donta.io/mcp"
KEYRING_SERVICE = "CommandCenter-Donta"
KV_CLIENT = "donta:client"
APPROVALS_URL = "https://donta.io/dashboard/approvals"
CLIENT_NAME = "Command Center"
SCOPES = "openid email profile offline_access"
PROTOCOL = "2025-06-18"
MAX_BYTES = 4_000_000
TIMEOUT = 30
SIGNIN_SECONDS = 300
CACHE_SECONDS = 60
MAIL_COUNT = 25
READ_TOOLS = {"outlook__search_messages", "outlook__list_events", "teams__list_chats", "donta__catch_up_inbox",
              "donta__notifications"}
PARTS = ("mail", "calendar", "teams", "catchup")


class DontaError(Exception):
    """A message fit for the tab (never Donta's or the auth server's own text, except a tool's refusal, below)."""


class NotApproved(DontaError):
    """Donta answered that this app isn't allowed to read that account yet (Approvals on donta.io)."""


# ---- settings and stored state --------------------------------------------------------------------------------

def _url() -> str:
    url = str(config.section("donta", {}).get("url") or DEFAULT_URL)
    p = urllib.parse.urlsplit(url)
    if p.scheme != "https" or not p.hostname or p.username or p.password or (p.port or 443) != 443:
        raise DontaError("donta.url in config.yaml must be an https address")
    return url


def _client() -> dict | None:
    c = db.kv_get(KV_CLIENT)
    return c if isinstance(c, dict) and c.get("client_id") and c.get("port") else None


def _refresh_token():
    try:
        return keyring.get_password(KEYRING_SERVICE, "refresh_token")
    except keyring.errors.KeyringError:
        return None


def _save_refresh(token: str | None):
    if token:
        keyring.set_password(KEYRING_SERVICE, "refresh_token", token)


def _forget():
    _state.update(access=None, expires=0, session=None)
    _cache.clear()
    try:
        keyring.delete_password(KEYRING_SERVICE, "refresh_token")
    except keyring.errors.PasswordDeleteError:
        pass


def connected() -> bool:
    return _refresh_token() is not None


_state = {"access": None, "expires": 0.0, "session": None, "meta": None, "signin": None, "who": None}
_lock = threading.RLock()  # one token refresh / MCP session set-up at a time (refresh tokens rotate)
_cache: dict = {}  # part -> (time, result)


# ---- HTTP ----------------------------------------------------------------------------------------------------

def _request(url, data=None, headers=None, method=None) -> tuple[int, dict, bytes]:
    p = urllib.parse.urlsplit(url)
    if p.scheme != "https":
        raise DontaError("Donta's sign-in gave an address that isn't https")
    req = urllib.request.Request(url, data=data, method=method, headers={"User-Agent": "CommandCenter", **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
            return r.status, {k.lower(): v for k, v in r.headers.items()}, r.read(MAX_BYTES)
    except urllib.error.HTTPError as e:
        try:
            body = e.read(65536)
        except OSError:
            body = b""
        return e.code, {k.lower(): v for k, v in (e.headers or {}).items()}, body
    except OSError as e:
        log.warning("Donta: couldn't reach %s (%s)", p.hostname, type(e).__name__)
        raise DontaError("Couldn't reach Donta. Check the network or VPN.") from None


def _get_json(url) -> dict:
    status, _, body = _request(url, headers={"Accept": "application/json"})
    if status != 200:
        raise DontaError(f"Donta's sign-in details didn't load ({status}).")
    try:
        found = json.loads(body)
    except ValueError:
        raise DontaError("Donta's sign-in details weren't readable.") from None
    if not isinstance(found, dict):
        raise DontaError("Donta's sign-in details weren't readable.")
    return found


def _same_host(url: str, host: str) -> bool:
    p = urllib.parse.urlsplit(url or "")
    return p.scheme == "https" and p.hostname == host and (p.port or 443) == 443


def _metadata() -> dict:
    """The authorization server's endpoints, found as an MCP client does: the resource's protected-resource
    metadata names the issuer; its own metadata names the endpoints, which must be on the issuer's host."""
    if _state["meta"]:
        return _state["meta"]
    url = _url()
    p = urllib.parse.urlsplit(url)
    base = f"https://{p.hostname}"
    resource = _get_json(f"{base}/.well-known/oauth-protected-resource{p.path}")
    issuers = resource.get("authorization_servers") or []
    issuer = issuers[0] if issuers and isinstance(issuers[0], str) else ""
    ip = urllib.parse.urlsplit(issuer)
    if not _same_host(issuer, ip.hostname or ""):
        raise DontaError("Donta's sign-in server isn't an https address.")
    meta = None
    for where in (f"https://{ip.hostname}/.well-known/oauth-authorization-server{ip.path.rstrip('/')}",
                  f"{issuer.rstrip('/')}/.well-known/oauth-authorization-server",
                  f"{base}/.well-known/oauth-authorization-server"):
        try:
            found = _get_json(where)
        except DontaError:
            continue
        if found.get("issuer", "").rstrip("/") == issuer.rstrip("/"):
            meta = found
            break
    if not meta:
        raise DontaError("Donta's sign-in server details didn't load.")
    for key in ("authorization_endpoint", "token_endpoint", "registration_endpoint"):
        if not _same_host(meta.get(key), ip.hostname):
            raise DontaError("Donta's sign-in server gave an unexpected address.")
    if "S256" not in (meta.get("code_challenge_methods_supported") or []):
        raise DontaError("Donta's sign-in server doesn't offer PKCE.")
    _state["meta"] = {"resource": resource.get("resource") or url, "issuer": issuer,
                      **{k: meta[k] for k in ("authorization_endpoint", "token_endpoint", "registration_endpoint")}}
    return _state["meta"]


def _token_call(fields: dict) -> dict:
    meta = _metadata()
    status, _, body = _request(meta["token_endpoint"], data=urllib.parse.urlencode(fields).encode(), headers={
        "Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json"})
    try:
        found = json.loads(body)
    except ValueError:
        found = {}
    if status != 200 or not isinstance(found, dict) or not isinstance(found.get("access_token"), str):
        code = found.get("error") if isinstance(found, dict) and isinstance(found.get("error"), str) else ""
        log.warning("Donta: token call answered %d (%s)", status, code[:40] if re.fullmatch(r"[a-z_]{1,40}", code or "") else "no code")
        if code == "invalid_grant":
            raise DontaError("Donta's sign-in has ended. Sign in again.")
        raise DontaError(f"Donta's sign-in server refused it ({status}).")
    return found


def _take_tokens(found: dict):
    _state["access"] = found["access_token"]
    _state["expires"] = time.time() + max(60, int(found.get("expires_in") or 3600)) - 60
    _save_refresh(found.get("refresh_token"))


def _access() -> str:
    with _lock:
        if _state["access"] and time.time() < _state["expires"]:
            return _state["access"]
        refresh, client = _refresh_token(), _client()
        if not refresh or not client:
            raise DontaError("Not signed in to Donta.")
        try:
            found = _token_call({"grant_type": "refresh_token", "refresh_token": refresh, "client_id": client["client_id"],
                                 "resource": _metadata()["resource"]})
        except DontaError as e:
            if "ended" in str(e):
                _forget()
            raise
        _take_tokens(found)
        return _state["access"]


# ---- sign-in -------------------------------------------------------------------------------------------------

def _pkce() -> tuple[str, str]:
    verifier = base64.urlsafe_b64encode(secrets.token_bytes(48)).rstrip(b"=").decode()
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    return verifier, challenge


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _register() -> dict:
    """Registers Command Center with Donta's sign-in server once (dynamic client registration), with a fixed
    loopback port, so Donta's Approvals lists it as one app however often Joe signs in."""
    client = _client()
    if client:
        return client
    port = _free_port()
    meta = _metadata()
    body = json.dumps({"client_name": CLIENT_NAME, "redirect_uris": [f"http://127.0.0.1:{port}/callback"],
                       "grant_types": ["authorization_code", "refresh_token"], "response_types": ["code"],
                       "token_endpoint_auth_method": "none", "scope": SCOPES}).encode()
    status, _, raw = _request(meta["registration_endpoint"], data=body, headers={
        "Content-Type": "application/json", "Accept": "application/json"})
    try:
        found = json.loads(raw)
    except ValueError:
        found = {}
    if status not in (200, 201) or not isinstance(found, dict) or not isinstance(found.get("client_id"), str):
        log.warning("Donta: client registration answered %d", status)
        raise DontaError(f"Donta's sign-in server wouldn't register Command Center ({status}).")
    client = {"client_id": found["client_id"], "port": port, "issuer": meta["issuer"], "registered": db.now()}
    db.kv_set(KV_CLIENT, client)
    log.info("Donta: Command Center registered as a client")
    return client


class _Callback(http.server.BaseHTTPRequestHandler):
    server_version = "CommandCenter"
    sys_version = ""

    def log_message(self, *args):  # the query string carries the code: never logged
        pass

    def do_GET(self):
        flow = self.server.flow
        parts = urllib.parse.urlsplit(self.path)
        q = urllib.parse.parse_qs(parts.query)
        if parts.path != "/callback" or flow.get("result"):
            self.send_error(404)
            return
        state, code = (q.get("state") or [""])[0], (q.get("code") or [""])[0]
        if not secrets.compare_digest(state, flow["state"]):
            message, ok = "This sign-in link doesn't match the one Command Center started.", False
        elif not code:
            message, ok = "Donta's sign-in didn't finish (it was cancelled or refused).", False
        else:
            flow["code"] = code
            message, ok = "Signed in to Donta. You can close this tab and go back to Command Center.", True
        flow["result"] = "ok" if ok else "failed"
        page = (f"<!doctype html><meta charset=utf-8><title>Command Center</title><body style=\"font:16px system-ui;"
                f"margin:3rem\"><p>{message}</p></body>").encode()
        self.send_response(200 if ok else 400)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'")
        self.send_header("Referrer-Policy", "no-referrer")
        self.end_headers()
        self.wfile.write(page)
        threading.Thread(target=self.server.shutdown, daemon=True).start()


def _signin_flow(open_browser=os.startfile):
    """Runs in a thread: register (once), listen on the loopback port, open the sign-in, wait for the code (5 min),
    swap it for tokens. Its progress is in _state["signin"] for the tab."""
    flow = _state["signin"]
    server = None
    try:
        client = _register()
        meta = _metadata()
        verifier, challenge = _pkce()
        redirect = f"http://127.0.0.1:{client['port']}/callback"
        flow["state"] = secrets.token_urlsafe(24)
        try:
            server = http.server.ThreadingHTTPServer(("127.0.0.1", client["port"]), _Callback)
        except OSError:
            raise DontaError(f"Port {client['port']} on this PC is busy, so the sign-in can't come back. Try again in a minute.") from None
        server.flow = flow
        server.timeout = 1
        auth = meta["authorization_endpoint"] + "?" + urllib.parse.urlencode({
            "response_type": "code", "client_id": client["client_id"], "redirect_uri": redirect, "scope": SCOPES,
            "state": flow["state"], "code_challenge": challenge, "code_challenge_method": "S256",
            "resource": meta["resource"]})
        threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.5}, daemon=True).start()
        flow["step"] = "browser"
        open_browser(auth)
        deadline = time.time() + SIGNIN_SECONDS
        while not flow.get("result") and time.time() < deadline and not flow.get("cancel"):
            time.sleep(0.25)
        if flow.get("cancel"):
            raise DontaError("Sign-in cancelled.")
        if flow.get("result") != "ok":
            raise DontaError("Donta's sign-in didn't finish." if flow.get("result") else "The sign-in timed out (5 minutes).")
        with _lock:
            _take_tokens(_token_call({"grant_type": "authorization_code", "code": flow.pop("code"), "redirect_uri": redirect,
                                      "client_id": client["client_id"], "code_verifier": verifier, "resource": meta["resource"]}))
            _state["session"] = None
        _cache.clear()
        flow.update(step="done", error=None)
        log.info("Donta: signed in")
    except DontaError as e:
        flow.update(step="failed", error=str(e))
        log.warning("Donta: sign-in failed")
    except Exception as e:  # noqa: BLE001 - the tab must hear about it; the log gets the type only
        flow.update(step="failed", error="The sign-in failed.")
        log.warning("Donta: sign-in failed (%s)", type(e).__name__)
    finally:
        flow.pop("code", None)
        flow.pop("state", None)
        if server:
            server.shutdown()
            server.server_close()


# ---- MCP -----------------------------------------------------------------------------------------------------

def _events(body: bytes, content_type: str) -> list[dict]:
    """A JSON-RPC answer, as JSON or as server-sent events (Streamable HTTP)."""
    if "text/event-stream" in content_type:
        out, data = [], []
        for line in body.decode("utf-8", "replace").splitlines() + [""]:
            if line.startswith("data:"):
                data.append(line[5:].lstrip())
            elif not line.strip() and data:
                try:
                    out.append(json.loads("\n".join(data)))
                except ValueError:
                    pass
                data = []
        return [m for m in out if isinstance(m, dict)]
    try:
        found = json.loads(body)
    except ValueError:
        return []
    return [m for m in (found if isinstance(found, list) else [found]) if isinstance(m, dict)]


def _post(message: dict, retry=2) -> dict | None:
    """One JSON-RPC message. `retry`: how many more tries a refused token (401) or a forgotten session (404) gets."""
    headers = {"Authorization": f"Bearer {_access()}", "Content-Type": "application/json",
               "Accept": "application/json, text/event-stream", "MCP-Protocol-Version": PROTOCOL}
    if _state["session"] and message.get("method") != "initialize":
        headers["Mcp-Session-Id"] = _state["session"]
    status, head, body = _request(_url(), data=json.dumps(message).encode(), headers=headers, method="POST")
    if status == 401 and retry:
        _state.update(access=None, expires=0)
        return _post(message, retry - 1)
    if status == 404 and retry and _state["session"] is not None and message.get("method") != "initialize":
        _state["session"] = None  # the server forgot the session: start a new one
        _initialize()
        return _post(message, retry - 1)
    if status == 202:
        return None
    if status != 200:
        log.warning("Donta: MCP answered %d", status)
        raise DontaError("Donta's sign-in has ended. Sign in again." if status == 401 else f"Donta answered with error {status}.")
    if message.get("method") == "initialize" and head.get("mcp-session-id"):
        _state["session"] = head["mcp-session-id"]
    for m in _events(body, head.get("content-type", "")):
        if m.get("id") == message.get("id"):
            return m
    raise DontaError("Donta's answer wasn't readable.")


def _initialize():
    with _lock:
        if _state["session"] is not None:
            return
        found = _post({"jsonrpc": "2.0", "id": secrets.token_hex(4), "method": "initialize", "params": {
            "protocolVersion": PROTOCOL, "capabilities": {},
            "clientInfo": {"name": CLIENT_NAME, "version": "1"}}}, retry=1) or {}
        if "result" not in found:
            raise DontaError("Donta wouldn't start a session.")
        _state["session"] = _state["session"] or ""  # "" = the server doesn't use sessions
        _post({"jsonrpc": "2.0", "method": "notifications/initialized"}, retry=1)


def call_tool(name: str, args: dict):
    """One read-only Donta tool. Returns its result (JSON when the text is JSON, else the text)."""
    if name not in READ_TOOLS:
        raise DontaError("Not a read-only Donta tool")
    _initialize()
    found = _post({"jsonrpc": "2.0", "id": secrets.token_hex(4), "method": "tools/call",
                   "params": {"name": name, "arguments": args}}) or {}
    if "error" in found:
        log.warning("Donta: %s failed (JSON-RPC error)", name)
        raise DontaError("Donta couldn't do that.")
    result = found.get("result") or {}
    text = "\n".join(c.get("text", "") for c in result.get("content") or [] if isinstance(c, dict) and c.get("type") == "text")
    if result.get("isError"):
        if "isn't allowed" in text or "Approvals" in text:
            log.info("Donta: %s not approved yet", name)
            raise NotApproved(name)
        log.warning("Donta: %s answered with an error", name)
        raise DontaError("Donta couldn't read it.")
    if isinstance(result.get("structuredContent"), (dict, list)):
        return result["structuredContent"]
    try:
        return json.loads(text)
    except ValueError:
        return text


# ---- comparing with Outlook / the Teams reader ------------------------------------------------------------------

def _list_in(found, keys=("messages", "events", "chats", "items", "results", "value", "points", "waiting")) -> list[dict]:
    """The list of records in a tool's result, wherever it sits."""
    if isinstance(found, list):
        return [x for x in found if isinstance(x, dict)]
    if not isinstance(found, dict):
        return []
    for k in keys:
        if isinstance(found.get(k), list):
            return [x for x in found[k] if isinstance(x, dict)]
    for v in found.values():
        if isinstance(v, list) and v and all(isinstance(x, dict) for x in v):
            return v
    return []


def _pick(d: dict, *keys):
    for k in keys:
        v = d.get(k)
        if v not in (None, "", []):
            return v
    return None


def _person(v) -> tuple[str, str]:
    """(name, address) from a string or Graph-like {name, address} / {emailAddress: {...}}."""
    if isinstance(v, dict):
        inner = v.get("emailAddress") if isinstance(v.get("emailAddress"), dict) else v
        return str(inner.get("name") or ""), str(inner.get("address") or inner.get("email") or "").lower()
    s = str(v or "")
    m = re.search(r"<([^>]+@[^>]+)>", s)
    if m:
        return s[:m.start()].strip().strip('"'), m.group(1).lower()
    return ("", s.lower()) if "@" in s else (s, "")


def _when(v) -> datetime | None:
    """A time from Donta (ISO, usually UTC) or Outlook (local, naive), as local naive."""
    if isinstance(v, dict):
        v = v.get("dateTime") or v.get("date")
        # Graph's {dateTime, timeZone} without an offset is UTC when Donta asks for UTC
        if isinstance(v, str) and not re.search(r"(Z|[+-]\d\d:?\d\d)$", v):
            v += "Z"
    if not isinstance(v, str) or not v:
        return None
    try:
        t = datetime.fromisoformat(v.replace("Z", "+00:00"))
    except ValueError:
        return None
    return t.astimezone().replace(tzinfo=None) if t.tzinfo else t


def _norm(s) -> str:
    s = re.sub(r"^\s*((re|fw|fwd|aw|wg)\s*:\s*)+", "", str(s or ""), flags=re.I)
    return re.sub(r"\W+", " ", s).strip().lower()


def _iso(t: datetime | None):
    return t.isoformat(timespec="minutes") if t else None


def _fields(rows: list[dict]) -> list[str]:
    seen = []
    for r in rows:
        for k in r:
            if k not in seen:
                seen.append(k)
    return seen


def _pair(donta_rows, outlook_rows, minutes, older_than):
    """Matches by normalised subject and a time within `minutes`. Rows older than the other list's oldest aren't
    called missing (they're simply past the other side's newest-N)."""
    used = set()
    out = []
    for d in donta_rows:
        hit = None
        for i, o in enumerate(outlook_rows):
            if i in used or _norm(d["subject"]) != _norm(o["subject"]):
                continue
            if d["at"] and o["at"] and abs((d["at"] - o["at"]).total_seconds()) > minutes * 60:
                continue
            hit = i
            break
        if hit is not None:
            used.add(hit)
            out.append({"match": "both", **_row(d), "outlook_at": _iso(outlook_rows[hit]["at"])})
        else:
            out.append({"match": "donta" if not older_than or not d["at"] or d["at"] >= older_than else "older", **_row(d)})
    for i, o in enumerate(outlook_rows):
        if i not in used:
            out.append({"match": "outlook" if not older_than or not o["at"] or o["at"] >= older_than else "older", **_row(o)})
    out.sort(key=lambda r: r.get("at") or "", reverse=True)
    return out


def _row(r: dict) -> dict:
    return {"at": _iso(r["at"]), "who": r.get("who") or "", "subject": r.get("subject") or "", "extra": r.get("extra") or ""}


def _counts(rows) -> dict:
    c = {"both": 0, "donta": 0, "outlook": 0, "older": 0}
    for r in rows:
        c[r["match"]] += 1
    return c


MAIL_WANTED = {"unread": ("isRead", "is_read", "read", "unread"), "flag": ("flag", "flagged", "isFlagged"),
               "importance": ("importance", "high_importance"), "conversation": ("conversationId", "conversation_id", "thread_id"),
               "folder": ("folder", "parentFolderId", "folder_id"), "categories": ("categories",)}


async def _part(part: str) -> dict:
    hit = _cache.get(part)
    if hit and time.time() - hit[0] < CACHE_SECONDS:
        return hit[1]
    try:
        result = await _build(part)
    except NotApproved:
        result = {"error": "not_approved", "message": f"Donta hasn't been allowed to read your {'Teams' if part == 'teams' else 'Outlook'} "
                  f"for Command Center yet: turn it on in Donta's Approvals."}
    except DontaError as e:
        result = {"error": "donta", "message": str(e)}
    except Exception as e:  # noqa: BLE001 - Outlook closed, a shape we didn't expect...
        log.warning("Donta: %s comparison failed (%s)", part, type(e).__name__)
        result = {"error": "failed", "message": "That couldn't be compared right now."}
    result["read_at"] = db.now()
    if "error" not in result or result["error"] != "donta" or "Not signed in" not in result.get("message", ""):
        _cache[part] = (time.time(), result)
    return result


def _missing_fields(raw: list[dict]) -> tuple[list[str], list[str]]:
    keys = {k.lower() for k in _fields(raw)}
    has, lacks = [], []
    for label, names in MAIL_WANTED.items():
        (has if any(n.lower() in keys for n in names) else lacks).append(label)
    return has, lacks


async def _build(part: str) -> dict:
    if part == "mail":
        found = await asyncio.to_thread(call_tool, "outlook__search_messages", {"max_results": MAIL_COUNT, "query": ""})
        raw = _list_in(found)
        donta = []
        for m in raw:
            name, addr = _person(_pick(m, "from", "sender", "from_address"))
            donta.append({"subject": _pick(m, "subject", "title") or "(no subject)", "who": name or addr,
                          "at": _when(_pick(m, "date", "received", "receivedDateTime", "received_at", "sent_at")),
                          "extra": str(_pick(m, "snippet", "preview", "bodyPreview") or "")[:160]})
        mine = await outlook.call(outlook.recent_mail, MAIL_COUNT)
        ours = [{"subject": m.get("subject"), "who": m.get("sender_name") or m.get("sender"),
                 "at": _when(m.get("received")), "extra": (m.get("preview") or "")[:160]} for m in mine]
        oldest = max([r["at"] for r in (donta[-1:] + ours[-1:]) if r["at"]], default=None) if donta and ours else None
        rows = _pair(donta, ours, 3, oldest)
        has, lacks = _missing_fields(raw)
        return {"rows": rows, "counts": _counts(rows), "donta_total": len(donta), "outlook_total": len(ours),
                "fields": _fields(raw)[:40], "has": has, "lacks": lacks}
    if part == "calendar":
        start = datetime.now().astimezone().replace(hour=0, minute=0, second=0, microsecond=0)
        end = start + timedelta(days=1)
        found = await asyncio.to_thread(call_tool, "outlook__list_events", {
            "time_min": start.isoformat(timespec="seconds"), "time_max": end.isoformat(timespec="seconds"), "max_results": 100})
        raw = _list_in(found)
        donta = [{"subject": _pick(e, "subject", "title", "summary") or "(no subject)",
                  "who": _person(_pick(e, "organizer") or "")[0],
                  "at": _when(_pick(e, "start", "start_time", "starts_at")),
                  "extra": str(_pick(e, "location", "place") or "")[:120]} for e in raw]
        mine = await outlook.call(outlook.meetings_for_day, 0)
        ours = [{"subject": m.get("subject"), "who": m.get("organizer"), "at": _when(m.get("start")),
                 "extra": m.get("location") or ""} for m in mine if not m.get("lunch")]
        lunches = [m for m in mine if m.get("lunch")]
        # Donta has the lunch block under its real subject ("Blocked"/"Lunch"); CC renames it "Lunch"
        for m in lunches:
            ours.append({"subject": "Blocked" if any(_norm(d["subject"]) == "blocked" for d in donta) else "Lunch",
                         "who": m.get("organizer"), "at": _when(m.get("start")), "extra": "lunch block"})
        rows = _pair(donta, ours, 1, None)
        return {"rows": rows, "counts": _counts(rows), "donta_total": len(donta), "outlook_total": len(ours),
                "fields": _fields(raw)[:40]}
    if part == "teams":
        found = await asyncio.to_thread(call_tool, "teams__list_chats", {"max_results": 20})
        raw = _list_in(found)
        donta = []
        for c in raw:
            last = c.get("last_message") if isinstance(c.get("last_message"), dict) else c.get("lastMessage") if isinstance(c.get("lastMessage"), dict) else {}
            members = _pick(c, "members", "participants") or []
            names = ", ".join(str(m.get("name") or m.get("displayName") or "") if isinstance(m, dict) else str(m)
                              for m in members[:4]) if isinstance(members, list) else str(members)
            donta.append({"subject": _pick(c, "topic", "title", "name") or names or "(chat)",
                          "who": str(_pick(last, "from", "sender") or "") if last else str(_pick(c, "last_sender", "from") or ""),
                          "at": _when(_pick(last, "date", "created", "createdDateTime", "time") if last else
                                      _pick(c, "last_message_at", "updated", "lastUpdatedDateTime", "date")),
                          "extra": str(_pick(last, "text", "preview", "body") if last else _pick(c, "preview", "last_message", "lastMessagePreview") or "")[:160]})
        reader = teams.details()
        ours = [{"subject": r.get("where") or r.get("who") or "(chat)", "who": r.get("who"), "at": _when(r.get("time")),
                 "extra": (r.get("preview") or "")[:160], "unread": r.get("unread")} for r in reader.get("recent", [])]
        # Chats are matched by who and a time within 5 minutes (their names differ between the two)
        used, rows = set(), []
        for d in donta:
            hit = next((i for i, o in enumerate(ours) if i not in used and d["at"] and o["at"]
                        and abs((d["at"] - o["at"]).total_seconds()) <= 300
                        and (_norm(o["who"]) in _norm(d["who"] + " " + d["subject"]) or _norm(d["extra"])[:30] == _norm(o["extra"])[:30])), None)
            if hit is not None:
                used.add(hit)
            rows.append({"match": "both" if hit is not None else "donta", **_row(d)})
        rows += [{"match": "outlook", **_row(o)} for i, o in enumerate(ours) if i not in used]
        rows.sort(key=lambda r: r.get("at") or "", reverse=True)
        return {"rows": rows, "counts": _counts(rows), "donta_total": len(donta), "outlook_total": len(ours),
                "reader_at": reader.get("read_at"), "fields": _fields(raw)[:40]}
    if part == "catchup":
        found = await asyncio.to_thread(call_tool, "donta__catch_up_inbox", {"limit": 30})
        points = []
        groups = found.get("projects") or found.get("waiting") or [] if isinstance(found, dict) else []
        for g in groups if isinstance(groups, list) else []:
            if not isinstance(g, dict):
                continue
            for p in _list_in(g, ("points", "waiting", "items")):
                points.append(_point(p, str(_pick(g, "project", "name", "title") or "")))
        if isinstance(found, dict):
            for key in ("no_project", "unplaced", "points"):
                for p in found.get(key) or [] if isinstance(found.get(key), list) else []:
                    if isinstance(p, dict):
                        points.append(_point(p, ""))
        if not points:
            points = [_point(p, "") for p in _list_in(found)]
        return {"points": points[:60], "total": len(points), "fields": _fields(_list_in(found))[:40] if not points else []}
    raise HTTPException(404, "No such part")


def _point(p: dict, project: str) -> dict:
    return {"text": str(_pick(p, "text", "summary", "point", "title") or "")[:400],
            "who": str(_pick(p, "who", "from", "said_by") or "")[:80],
            "where": str(_pick(p, "came_from", "where", "source") or "")[:120],
            "project": project[:80]}


# ---- routes -------------------------------------------------------------------------------------------------

@router.get("")
async def status():
    flow = _state["signin"] or {}
    return {"signed_in": await asyncio.to_thread(connected), "registered": _client() is not None,
            "signin": {"step": flow.get("step"), "error": flow.get("error")} if flow else None,
            "approvals_url": APPROVALS_URL, "parts": PARTS}


@router.post("/signin")
async def signin():
    flow = _state["signin"]
    if flow and flow.get("step") in ("starting", "browser"):
        return {"step": flow["step"]}
    _state["signin"] = {"step": "starting", "error": None}
    threading.Thread(target=_signin_flow, name="donta-signin", daemon=True).start()
    return {"step": "starting"}


@router.post("/signin/cancel")
async def signin_cancel():
    if _state["signin"]:
        _state["signin"]["cancel"] = True
    return {"ok": True}


@router.post("/disconnect")
async def disconnect():
    await asyncio.to_thread(_forget)
    log.info("Donta: signed out")
    return {"ok": True}


@router.get("/compare")
async def compare(part: str, fresh: bool = False):
    if part not in PARTS:
        raise HTTPException(404, "No such part")
    if not await asyncio.to_thread(connected):
        return {"error": "signed_out", "message": "Sign in to Donta first."}
    if fresh:
        _cache.pop(part, None)
    return await _part(part)
