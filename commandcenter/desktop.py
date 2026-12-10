"""Desktop shell: runs the server in the background and shows the dashboard in a native window
(Edge WebView2 through pywebview), with a tray icon. The window is open, minimized or closed for good:
closing it (Alt+F4) minimizes it so alerts keep running; Close in the power menu or Quit in the tray exits.
"Force quit Command Center" in the taskbar button's right-click menu ends a stuck copy from outside (forcequit.py).

Unlock: the window starts on a local start-up page, not the dashboard: the launch animation's puzzle
assembling (static/splash.js in gate mode, no API calls). The first time it is shown (at launch, or from
the tray / a toast when it started minimized at sign-in) Windows Hello asks who you are (Windows password
if Hello isn't set up) in front of it; Unlock / Minimize / Quit appear only if that fails. Only then
does the window open the one-time /auth link that gives it the session cookie, and the dashboard's splash
carries on with the sync checks. Lock shows the padlock page (LOCK_HTML) instead. There is no idle re-lock (security.unlock_on_start);
Lock in the dashboard (POST /api/session/lock) replaces the session secret and asks again.

Window: frameless, full screen by default (ui.start_fullscreen). Command Center draws its own window
controls through the /api/window/* routes in security.py; elements with the CSS class
pywebview-drag-region drag the window when it isn't full screen.
"""
import ctypes
import html
import json
import logging
import os
import threading
import time
import webbrowser
from pathlib import Path

import pystray
import uvicorn
import webview
from PIL import Image, ImageDraw

from . import alerts, config, db, security, starterror
from .siteview import MeetingView, PulseView, TeamsView, _no_autofill
from .codedock import CodeDock
from .outlookdock import OutlookDock
from .screenconnectdock import ScreenConnectDock
from .ssmsdock import SsmsDock
from .websites import WebsiteView

log = logging.getLogger(__name__)
APP_ID = "Sonance.CommandCenter"
TITLE = "Sonance Console"
# The name before the rebrand (Joe's call 2026-11-30): shortcuts still named this are renamed at the next start.
OLD_TITLES = ("Command Center",)
# Window zoom (Joe's call 2026-12-03): the whole page scaled, as a browser's zoom, remembered per screen.
ZOOM_STEPS = (50, 67, 75, 80, 90, 100, 110, 125, 150)
ZOOM_KEY = "window:zoom"  # {"<monitor x,y,WxH>": percent}; clear: rectangles and numbers, kept until changed
QUIT_DEADLINE = 45  # s from Quit / Restart to the process ending, whatever hangs (Restart's new copy waits 60 s)


def exit_process(code: int):
    """Ends the process for sure once the app has closed (or failed to). The atexit hooks (the docked VS Code and SSMS
    safety nets, Claude terminals) get 10 s, then os._exit: a normal interpreter exit waits for every worker thread,
    and one stuck in an Outlook COM call kept a closed Command Center running with no window, so the next launch
    handed off to that copy instead of starting."""
    import atexit
    hooks = threading.Thread(target=atexit._run_exitfuncs, name="exit-hooks", daemon=True)
    hooks.start()
    hooks.join(10)
    log.info("Process ended (code %d)", code)
    logging.shutdown()
    os._exit(code)
# A new file name for each new mark (Joe's call 2026-12-01): Windows caches a shortcut's icon by the file's path, so
# the Start menu, desktop, taskbar and toasts kept the old picture from icon.ico after the file was redrawn. Each start
# points this app's shortcuts at the current file (heal_shortcuts), and a path Windows hasn't seen is read fresh.
ICON_PATH = Path(__file__).parent / "static" / "console.ico"
# Lock-screen buttons navigate here; the navigation guard cancels the navigation and acts on it.
# (No pywebview js_api: its dispatcher lets page JS reach any attribute path on the exposed object.)
ACTION_URL = "https://commandcenter.invalid/"

LOCK_HTML = """<!doctype html><html><head><meta charset="utf-8"><title>Sonance Console</title><style>
html,body{margin:0;height:100%;color:#fff;font:16px Montserrat,"Segoe UI",sans-serif}
html{background:#11171d}body{display:grid;place-items:center;background:
radial-gradient(38% 42% at 18% 6%,rgb(0 163 225/.30),transparent 72%),radial-gradient(34% 40% at 92% 22%,rgb(0 178 169/.22),transparent 72%),
radial-gradient(46% 38% at 46% 98%,rgb(0 119 165/.30),transparent 72%),radial-gradient(130% 100% at 50% 0%,#17202a 0%,#11171d 60%,#0d1216 100%)}
.drag{position:fixed;top:0;left:0;right:0;height:2.5rem}
.box{text-align:center;width:min(26rem,90vw);padding:2.2rem 2rem 1.8rem;border-radius:1.25rem;
background:linear-gradient(180deg,rgb(255 255 255/.055),rgb(255 255 255/0) 38%),rgb(36 42 49/.66);
box-shadow:inset 0 1px 0 rgb(255 255 255/.16),inset 0 0 0 1px rgb(255 255 255/.07),0 0 0 1px rgb(0 0 0/.35),0 44px 90px -36px rgb(0 0 0/.85)}
.mark{width:4.2rem;height:auto}.brand{font-size:.62rem;font-weight:700;letter-spacing:.32em;color:#8f999f;margin:1rem 0 .3rem}
.name{font-size:1.5rem;font-weight:700}#status{min-height:3em;color:#d9d9d6;margin:1rem 0 1.4rem;font-size:.9rem}
a{display:inline-block;margin:.25rem;padding:.55rem 1.2rem;border:1px solid #00a3e1;background:#00a3e1;color:#fff;
text-decoration:none;border-radius:7px;font-weight:600;font-size:.85rem}a.quiet{background:transparent;border-color:#424c54;color:#d9d9d6}
a:hover{opacity:.88}a.quiet:hover{border-color:#00a3e1;color:#00a3e1;opacity:1}</style></head><body><div class="drag pywebview-drag-region"></div><div class="box">
<svg class="mark" viewBox="0 0 64 64" aria-hidden="true"><path d="M43 13.95A22 22 0 1 1 21 13.95" fill="none" stroke="#00a3e1" stroke-width="5.2" stroke-linecap="round"/><path transform="translate(17.81 7) scale(.07407) translate(-208 -110)" fill="#00a3e1" d="M583.26,450.92h-68.73l-116.01-252.86-116.65,252.86h-66.2L371.09,118.1h56.74l155.43,332.81Z"/></svg>
<div class="brand">SONANCE</div><div class="name">Console</div>
<div id="status">__STATUS__</div>
<a href="__ACTION__unlock">Unlock</a><a class="quiet" href="__ACTION__minimize">Minimize</a><a class="quiet"
href="__ACTION__quit">Quit</a>
</div><script>function setStatus(t){document.getElementById('status').textContent=t}</script></body></html>"""


def _lock_page(status: str) -> str:
    return LOCK_HTML.replace("__STATUS__", html.escape(status)).replace("__ACTION__", ACTION_URL)


# The start-up page: the launch screen's Sonance mark (splash.js / splash.css inlined, gate mode) with the status
# under it. Theme tokens are style.css's defaults (the Profile's colors live in the dashboard).
GATE_HTML = """<!doctype html><html><head><meta charset="utf-8"><title>Sonance Console</title><style>
:root{--bg:#11171d;--accent:#00a3e1;--accent-rgb:0 163 225;--accent-2:#00b2a9;--accent-2-rgb:0 178 169;
--amber:#e8b84b;--amber-rgb:232 184 75;--text:#fff;--muted:#d9d9d6;
--font-display:Montserrat,"Segoe UI",sans-serif;--font-ui:Montserrat,"Segoe UI",sans-serif}
html,body{margin:0;height:100%;overflow:hidden;background:#11171d;color:#fff;font:16px Montserrat,"Segoe UI",sans-serif}
.drag{position:fixed;top:0;left:0;right:0;height:2.5rem;z-index:200}
.gate-foot{position:fixed;left:0;right:0;bottom:2rem;z-index:150;text-align:center;padding:0 1rem}
#status{min-height:1.5em;color:#d9d9d6;margin-bottom:.7rem}#actions[hidden]{display:none}
a{display:inline-block;margin:.25rem;padding:.55rem 1.2rem;border:1px solid #00a3e1;background:#00a3e1;color:#fff;
text-decoration:none;border-radius:7px;font-weight:600;font-size:.85rem}a.quiet{background:transparent;border-color:#424c54;color:#d9d9d6}
a:hover{opacity:.88}
__SPLASH_CSS__</style></head><body><div class="drag pywebview-drag-region"></div>
<div class="gate-foot"><div id="status" role="status">__STATUS__</div><div id="actions" hidden>
<a href="__ACTION__unlock">Unlock</a><a class="quiet" href="__ACTION__minimize">Minimize</a><a class="quiet"
href="__ACTION__quit">Quit</a></div></div>
<script>window.CC_GATE=true;function setStatus(t,failed){document.getElementById('status').textContent=t;
document.getElementById('actions').hidden=!failed}</script><script>__SPLASH_JS__</script></body></html>"""


def _gate_page(status: str) -> str:
    static = Path(__file__).parent / "static"
    css, js = ((static / name).read_text(encoding="utf-8") for name in ("splash.css", "splash.js"))
    if "</" in css or "</script" in js.lower():
        return _lock_page(status)  # the inlined files must never close their own tags
    page = GATE_HTML.replace("__STATUS__", html.escape(status)).replace("__ACTION__", ACTION_URL)
    return page.replace("__SPLASH_CSS__", css).replace("__SPLASH_JS__", js)


# The Sonance Console mark (Joe's call 2026-11-30; static/console-logo.svg): a power button whose line is the Sonance
# Beam. On a 64-unit grid: the ring's centre and radius, its stroke, the half-width of its opening at the top (degrees),
# and the Beam's corners (brand.sonance.com Sonance_Beam_RGB, placed by translate(17.81 7) scale(.07407)).
LOGO_RING = (32, 33, 22)
LOGO_STROKE = 5.2
LOGO_GAP = 30
_BEAM_PTS = [(583.26, 450.92), (514.53, 450.92), (398.52, 198.06), (281.87, 450.92), (215.67, 450.92), (371.09, 118.1),
             (427.83, 118.1)]
LOGO_BEAM = [(17.81 + (x - 208) * .07407, 7 + (y - 110) * .07407) for x, y in _BEAM_PTS]
SONANCE_BLUE = (0, 163, 225, 255)


def icon_image(size=256) -> Image.Image:
    """The Sonance Console mark in Sonance blue on a transparent ground (the window, taskbar, tray and .ico)."""
    import math
    big = size * 4  # draw large and shrink, for smooth edges at tray size
    img = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    s = big / 64
    cx, cy, r = (v * s for v in LOGO_RING)
    w = LOGO_STROKE * s
    box = (cx - r - w / 2, cy - r - w / 2, cx + r + w / 2, cy + r + w / 2)
    d.arc(box, 270 + LOGO_GAP, 270 - LOGO_GAP + 360, fill=SONANCE_BLUE, width=round(w))  # clockwise, round the bottom
    for side in (1, -1):  # round ends at the opening
        ex, ey = cx + side * r * math.sin(math.radians(LOGO_GAP)), cy - r * math.cos(math.radians(LOGO_GAP))
        d.ellipse((ex - w / 2, ey - w / 2, ex + w / 2, ey + w / 2), fill=SONANCE_BLUE)
    d.polygon([(x * s, y * s) for x, y in LOGO_BEAM], fill=SONANCE_BLUE)
    return img.resize((size, size), Image.LANCZOS)


def ensure_icon_file() -> Path:
    if not ICON_PATH.exists():
        icon_image().save(ICON_PATH, sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    return ICON_PATH


def _message_box(text, error=True):
    ctypes.windll.user32.MessageBoxW(0, text, TITLE, 0x10 if error else 0x40)


def _find_own_window(title) -> int:
    import win32gui
    import win32process
    found = []

    def visit(hwnd, _):
        if win32process.GetWindowThreadProcessId(hwnd)[1] == os.getpid() and win32gui.GetWindowText(hwnd) == title:
            found.append(hwnd)
        return True

    win32gui.EnumWindows(visit, None)
    return found[0] if found else 0


def _set_window_icon(hwnd):
    try:
        import win32con
        import win32gui
        if not hwnd:
            return
        for kind, px in ((win32con.ICON_BIG, 256), (win32con.ICON_SMALL, 32)):
            hicon = win32gui.LoadImage(0, str(ICON_PATH), win32con.IMAGE_ICON, px, px, win32con.LR_LOADFROMFILE)
            win32gui.SendMessage(hwnd, win32con.WM_SETICON, kind, hicon)
    except Exception as e:
        log.warning("Couldn't set window icon: %s", e)


# ---- WebView2 hardening ---------------------------------------------------------------
MIC_STATE_WAIT = 5  # seconds
_nav = {"origin": None, "action": None, "leaving": None, "core": None}
SIDE_QUERY = "?view=side"  # the side window's page (app.js SIDE): pinned tabs only, no native views


def _is_side(window) -> bool:
    """The side window (a second window for another screen) is told apart by the page it was created for."""
    return SIDE_QUERY in str(getattr(window, "original_url", None) or "")


def _harden_webview():
    """No devtools, no remote debugging, no file:// access; the window can only show this app.
    Other web pages open in the default browser; anything else is refused."""
    for name in ("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", "WEBVIEW2_BROWSER_EXECUTABLE_FOLDER",
                 "WEBVIEW2_USER_DATA_FOLDER", "WEBVIEW2_RELEASE_CHANNEL_PREFERENCE"):
        if os.environ.pop(name, None) is not None:
            log.warning("Ignored %s from the environment", name)
    webview.settings["ALLOW_FILE_URLS"] = False
    webview.settings["OPEN_DEVTOOLS_IN_DEBUG"] = False
    webview.settings["REMOTE_DEBUGGING_PORT"] = None
    webview.settings["ALLOW_DOWNLOADS"] = False
    webview.settings["DRAG_REGION_DIRECT_TARGET_ONLY"] = True  # only the drag-class element itself drags, not its buttons
    try:
        from webview.platforms import edgechromium
    except Exception as e:
        log.warning("WebView2 navigation guard not installed: %s", e)
        return
    original_ready = edgechromium.EdgeChrome.on_webview_ready

    def on_webview_ready(self, sender, args):
        if args.IsSuccess:  # before pywebview's handler loads the first page
            _no_autofill(sender.CoreWebView2.Settings, sender.CoreWebView2)
        original_ready(self, sender, args)
        if not args.IsSuccess:
            return
        # Zoom is CC's own (DesktopApp.set_zoom, per screen): WebView2's Ctrl+wheel / Ctrl+- would change it unseen.
        sender.CoreWebView2.Settings.IsZoomControlEnabled = False
        if _is_side(getattr(self, "pywebview_window", None)):
            # The side window: only this app's pages, never the lock page's actions, no permissions at all, and its
            # page loading doesn't hide the main window's native views. The microphone state stays the main window's.
            sender.CoreWebView2.NavigationStarting += _on_side_navigation
            sender.CoreWebView2.PermissionRequested += _deny_permission
            return
        sender.CoreWebView2.NavigationStarting += _on_navigation
        sender.CoreWebView2.PermissionRequested += _on_permission
        _nav["core"] = sender.CoreWebView2
        _deny_mic()  # WebView2 remembers the last state across starts

    def on_new_window_request(self, sender, args):
        args.set_Handled(True)  # never open a second WebView2 window
        uri = str(args.get_Uri())
        if uri.lower().startswith(("https://", "http://")):
            webbrowser.open(uri)

    edgechromium.EdgeChrome.on_webview_ready = on_webview_ready
    edgechromium.EdgeChrome.on_new_window_request = on_new_window_request


def _set_mic_state(on: bool):
    """The window's microphone permission for this app's page (UI thread). WebView2 remembers an answer, even across
    starts, and asks no more, so Voice's switch sets it each time rather than answering requests. Returns the Task."""
    from Microsoft.Web.WebView2.Core import CoreWebView2PermissionKind, CoreWebView2PermissionState
    state = CoreWebView2PermissionState.Allow if on else CoreWebView2PermissionState.Deny
    return _nav["core"].Profile.SetPermissionStateAsync(CoreWebView2PermissionKind.Microphone, _nav["origin"].rstrip("/"), state)


def _deny_mic():
    """Never lets a WebView2 problem get in the way of what it's called from (window start-up, navigation)."""
    try:
        _set_mic_state(False)
    except Exception as e:
        log.warning("Voice: couldn't set the microphone permission (%s)", type(e).__name__)


def _on_permission(sender, args):
    """A microphone request the state above doesn't settle (if setting it failed): the same rule, not remembered."""
    from Microsoft.Web.WebView2.Core import CoreWebView2PermissionKind, CoreWebView2PermissionState
    if args.PermissionKind == CoreWebView2PermissionKind.Microphone:
        from . import voice
        ok = voice.mic_on() and str(args.Uri).startswith(_nav["origin"] or "\0")
        args.SavesInProfile = False
        args.State = CoreWebView2PermissionState.Allow if ok else CoreWebView2PermissionState.Deny


def _deny_permission(sender, args):
    from Microsoft.Web.WebView2.Core import CoreWebView2PermissionState
    args.SavesInProfile = False
    args.State = CoreWebView2PermissionState.Deny


def _on_side_navigation(sender, args):
    uri = str(args.Uri)
    if uri.startswith(_nav["origin"] or "\0") or uri == "about:blank":
        return
    args.Cancel = True
    if uri.lower().startswith(("https://", "http://")) and not uri.startswith(ACTION_URL):
        webbrowser.open(uri)
    elif not uri.startswith(ACTION_URL):
        log.warning("Side window: blocked navigation to %s", uri[:80])


def _on_navigation(sender, args):
    uri = str(args.Uri)
    if uri.startswith(_nav["origin"] or "\0") or uri.startswith(("about:", "data:text/html")):
        if _nav.get("leaving"):
            _nav["leaving"]()  # the dashboard page is going away (reload, lock page): the native views hide
        if _nav.get("core"):  # ...and its microphone goes with it
            from . import voice
            voice.page_left()
            _deny_mic()
        return
    args.Cancel = True
    if uri.startswith(ACTION_URL):
        if _nav["action"]:
            threading.Thread(target=_nav["action"], args=(uri[len(ACTION_URL):],), daemon=True).start()
    elif uri.lower().startswith(("https://", "http://")):
        webbrowser.open(uri)
    else:
        log.warning("Blocked navigation to %s", uri[:80])


# ---- global quick-capture hotkey -------------------------------------------------------------
# RegisterHotKey on a dedicated thread with its own message loop: WM_HOTKEY lands in that thread's
# queue (no window needed), and UnregisterHotKey must run on the same thread, so it does, on exit.
MOD_ALT, MOD_CONTROL, MOD_SHIFT, MOD_WIN, MOD_NOREPEAT = 0x1, 0x2, 0x4, 0x8, 0x4000
WM_HOTKEY, WM_QUIT = 0x0312, 0x0012
ERROR_HOTKEY_ALREADY_REGISTERED = 1409
DEFAULT_CAPTURE_HOTKEY = "Ctrl+Alt+Space"
_HOTKEY_MODS = {"ctrl": MOD_CONTROL, "control": MOD_CONTROL, "alt": MOD_ALT, "shift": MOD_SHIFT,
                "win": MOD_WIN, "windows": MOD_WIN}
_HOTKEY_KEYS = {
    "space": 0x20, "enter": 0x0D, "return": 0x0D, "tab": 0x09, "backspace": 0x08, "insert": 0x2D,
    "delete": 0x2E, "home": 0x24, "end": 0x23, "pageup": 0x21, "pagedown": 0x22, "up": 0x26, "down": 0x28,
    "left": 0x25, "right": 0x27, "pause": 0x13, ";": 0xBA, "=": 0xBB, ",": 0xBC, "-": 0xBD, ".": 0xBE,
    "/": 0xBF, "`": 0xC0, "[": 0xDB, "\\": 0xDC, "]": 0xDD, "'": 0xDE,
}
_MOD_NAMES = ((MOD_CONTROL, "Ctrl"), (MOD_ALT, "Alt"), (MOD_SHIFT, "Shift"), (MOD_WIN, "Win"))


def parse_hotkey(text: str) -> tuple[int, int, str]:
    """'Ctrl+Alt+Space' -> (modifiers, virtual key, canonical name). At least one of Ctrl/Alt/Win is required
    (a bare key or Shift+key would swallow normal typing in every app). ValueError if it isn't a hotkey."""
    parts = [p.strip() for p in str(text or "").split("+")]
    if len(parts) < 2 or not all(parts):
        raise ValueError("use modifiers and a key, e.g. Ctrl+Alt+Space")
    mods = 0
    for p in parts[:-1]:
        bit = _HOTKEY_MODS.get(p.lower())
        if not bit or mods & bit:
            raise ValueError(f"unknown or repeated modifier {p[:12]!r}")
        mods |= bit
    key = parts[-1]
    low = key.lower()
    if len(key) == 1 and key.isascii() and key.isalnum():
        vk, label = ord(key.upper()), key.upper()
    elif low in _HOTKEY_KEYS:
        vk, label = _HOTKEY_KEYS[low], key if len(key) == 1 else low.capitalize()
    elif low[:1] == "f" and low[1:].isdigit() and 1 <= int(low[1:]) <= 24:
        vk, label = 0x6F + int(low[1:]), key.upper()
    else:
        raise ValueError(f"unknown key {key[:12]!r}")
    if not mods & (MOD_CONTROL | MOD_ALT | MOD_WIN):
        raise ValueError("include Ctrl, Alt or Win")
    name = "+".join([n for bit, n in _MOD_NAMES if mods & bit] + [label])
    return mods, vk, name


class GlobalHotkey:
    """One system-wide hotkey. start() registers it (False + .error if another app already has it);
    on_press runs on a short-lived thread so the message loop never blocks; stop() unregisters it."""

    def __init__(self, text: str, on_press, hotkey_id: int = 0xCC01):
        self.mods, self.vk, self.name = parse_hotkey(text)
        self.on_press = on_press
        self.id = hotkey_id
        self.error = ""
        self.error_code = 0
        self.registered = False
        self._tid = 0
        self._thread = None
        self._ready = threading.Event()
        self._busy = threading.Lock()

    def start(self, timeout: float = 5) -> bool:
        self._thread = threading.Thread(target=self._loop, name="capture-hotkey", daemon=True)
        self._thread.start()
        if not self._ready.wait(timeout):
            self.error = "the hotkey thread didn't start"
        return self.registered

    def _loop(self):
        from ctypes import wintypes
        user32 = ctypes.WinDLL("user32", use_last_error=True)
        user32.RegisterHotKey.argtypes = (wintypes.HWND, ctypes.c_int, wintypes.UINT, wintypes.UINT)
        user32.UnregisterHotKey.argtypes = (wintypes.HWND, ctypes.c_int)
        user32.GetMessageW.argtypes = (ctypes.POINTER(wintypes.MSG), wintypes.HWND, wintypes.UINT, wintypes.UINT)
        user32.PeekMessageW.argtypes = (ctypes.POINTER(wintypes.MSG), wintypes.HWND, wintypes.UINT, wintypes.UINT, wintypes.UINT)
        msg = wintypes.MSG()
        user32.PeekMessageW(ctypes.byref(msg), None, 0, 0, 0)  # creates this thread's message queue
        self._tid = ctypes.windll.kernel32.GetCurrentThreadId()
        try:
            if not user32.RegisterHotKey(None, self.id, self.mods | MOD_NOREPEAT, self.vk):
                self.error_code = ctypes.get_last_error()
                self.error = ("already used by another app" if self.error_code == ERROR_HOTKEY_ALREADY_REGISTERED
                              else f"Windows error {self.error_code}")
                return
            self.registered = True
        finally:
            self._ready.set()
        try:
            while user32.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:  # 0 = WM_QUIT, -1 = error
                if msg.message == WM_HOTKEY and msg.wParam == self.id:
                    self._fire()
        finally:
            user32.UnregisterHotKey(None, self.id)
            self.registered = False

    def _fire(self):
        if not self._busy.acquire(blocking=False):
            return  # the previous press is still being handled

        def run():
            try:
                self.on_press()
            except Exception as e:
                log.warning("Quick-capture hotkey handler failed: %s", type(e).__name__)
            finally:
                self._busy.release()
        threading.Thread(target=run, name="capture-hotkey-press", daemon=True).start()

    def stop(self, timeout: float = 3):
        if self._thread and self._thread.is_alive() and self._tid:
            ctypes.windll.user32.PostThreadMessageW(self._tid, WM_QUIT, 0, 0)
            self._thread.join(timeout)


class DesktopApp:
    def __init__(self, start_hidden=False, after_pid=None):
        ui = config.section("ui", {})
        self.port = int(config.section("server", {}).get("port", 8765))
        self.url = f"http://127.0.0.1:{self.port}/"
        self.start_hidden = start_hidden or ui.get("start_minimized", False)
        self.fullscreen = ui.get("start_fullscreen", True) is not False
        self.after_pid = after_pid  # set by Restart: wait for the old copy to exit first
        self.require_unlock = security.settings().get("unlock_on_start", True)
        self.unlocked = False
        self.locked_by_user = False  # Lock in the dashboard: always ask again, whatever unlock_on_start says
        # True while the window shows the local lock page. Its buttons (ACTION_URL links) are honored only then:
        # any page could navigate to https://commandcenter.invalid/quit, but only the lock page should.
        self.lock_showing = True  # the window is created on the lock page
        self.gate_showing = True  # ...the start-up one (the splash's puzzle), not the padlock page Lock shows
        self._unlocking = False
        self._unlock_lock = threading.Lock()
        self._cancel = threading.Event()
        self.quitting = False
        self.restarting = False  # Restart (not Quit): docked VS Code windows are docked again by the new copy
        self.window = None
        self.tray = None
        self.server = None
        self._server_thread = None
        self.hotkey = None
        # Native windows over dashboard tabs (overlay.py; security.py's /api/window/<view>/* routes)
        self.pulse = PulseView(self)  # the Pulse tab's site view
        self.teams = TeamsView(self)  # Teams on the web in the Teams tab
        self.websites = WebsiteView(self)  # the sites added in the Websites tab
        self.meeting = MeetingView(self)  # Teams meetings in the Meeting tab (camera, microphone, screen sharing)
        self.ssms = SsmsDock(self)    # the SQL tab's docked SSMS
        self.ssms.hotkey_factory = GlobalHotkey
        self.code = CodeDock(self)    # desktop VS Code docked in the VS Code tab
        self.outlook = OutlookDock(self)  # classic Outlook docked in the Mail tab (or the side window's Outlook tab)
        self.screenconnect = ScreenConnectDock(self)  # ScreenConnect session windows docked in the ScreenConnect tab
        self.overlays = {"pulse": self.pulse, "teams": self.teams, "websites": self.websites, "ssms": self.ssms, "code": self.code,
                         "outlook": self.outlook, "screenconnect": self.screenconnect, "meeting": self.meeting}
        self.side = None  # the side window (open_side), for a second screen
        self._side_lock = threading.Lock()
        self._screens = self._screen_count()  # how many screens now (docking: _screens_changed)
        self._screens_timer = None
        self._screen_area = None  # the work area full screen last filled (_remember_screen)
        self._dragging = False  # full screen: the header is being dragged (drag); no refits until it's dropped
        self._zoom_seen = {}  # window -> the screen whose zoom it was last given (_follow_zoom)

    # ---- window (security.shell uses these for the /api/window/* routes) ----
    def show(self):
        if self.window:
            self.window.show()
            hwnd = self._hwnd()
            if ctypes.windll.user32.IsIconic(hwnd):  # un-minimize to its previous state (full screen stays full screen)
                ctypes.windll.user32.ShowWindow(hwnd, 9)  # SW_RESTORE
            # Nudge it in front of other windows with plain Win32 calls, not window.on_top: pythonnet keeps the GIL
            # through a .NET property set, and TopMost's SetWindowPos waits on the window's thread, which may be
            # waiting for the GIL itself. That deadlock froze CC when a second launch or the tray showed it.
            # ctypes lets go of the GIL during the call.
            set_pos = ctypes.windll.user32.SetWindowPos
            flags = 0x0001 | 0x0002  # SWP_NOSIZE | SWP_NOMOVE
            set_pos(ctypes.c_void_p(hwnd), ctypes.c_void_p(-1), 0, 0, 0, 0, flags)  # HWND_TOPMOST
            set_pos(ctypes.c_void_p(hwnd), ctypes.c_void_p(-2), 0, 0, 0, 0, flags)  # HWND_NOTOPMOST
            self._unlock()

    FRONT_POLLS = ("reminderPoll", "hoxhuntPoll", "meetingPoll")  # the page's pop-up pollers a front request may run

    def raise_for_reminder(self, poll: str = "reminderPoll") -> str:
        """A personal reminder is due (reminders._notify) or a Hoxhunt test arrived (hoxhunt._arrived, poll
        "hoxhuntPoll") or a meeting is 5 minutes away (meetingpop._arrived, "meetingPoll"): restore the window and bring it in front so the pop-up shows in the middle of it. Not while
        locked (that would start Windows Hello by itself) or while the screen may be on show to others
        (reminders.share_risk); then the toast alone, and the pop-up waits in the window."""
        if poll not in self.FRONT_POLLS:
            raise ValueError("unknown pop-up")
        if not self.window or self.quitting or not self.unlocked or self.lock_showing:
            return "kept back (locked)"
        user32 = ctypes.windll.user32
        hwnd = self._hwnd()
        in_front = user32.IsWindowVisible(hwnd) and not user32.IsIconic(hwnd) \
            and user32.GetAncestor(user32.GetForegroundWindow(), 2) & 0xFFFFFFFF == hwnd & 0xFFFFFFFF  # GA_ROOT: docked ones count
        if not in_front:
            from . import reminders
            risk = reminders.share_risk()
            if risk:
                return f"kept back ({risk})"
            self.show()
        self.window.run_js(f"window.CC && CC.{poll} && CC.{poll}()")  # the pop-up now, not at the next poll
        return "already in front" if in_front else "brought forward"

    def minimize(self):
        if self.window:
            self.window.minimize()

    def hide(self):
        if self.window:
            self.window.hide()

    # ---- zoom (Joe's call 2026-12-03: "scale up or down the view ... for utilizing more space on a smaller screen") --
    # The page's own zoom, as Ctrl +/- in a browser: everything scales (text, icons, the rail, spacing), and the
    # layouts see the window as wider or narrower. Remembered per screen (the monitor's rectangle), so the laptop
    # screen can be at 80% and the ultrawide at 100%; moving the window to another screen takes that screen's zoom.
    # The native views (Pulse, Teams, docked VS Code / SSMS / Outlook / ScreenConnect) follow: overlay._geometry
    # multiplies by the window's ZoomFactor. Set only on the UI thread (BeginInvoke).
    def _zoom_window(self, which: str):
        return self.side if which == "side" else self.window

    def _zoom_hwnd(self, which: str) -> int:
        try:
            return self._side_hwnd() if which == "side" else self._hwnd()
        except Exception:
            return 0

    @staticmethod
    def _monitor_key(hwnd: int) -> str:
        import win32api
        import win32con
        mon = win32api.MonitorFromWindow(hwnd, win32con.MONITOR_DEFAULTTONEAREST)
        x0, y0, x1, y1 = win32api.GetMonitorInfo(mon)["Monitor"]
        return f"{x0},{y0},{x1 - x0}x{y1 - y0}"

    @staticmethod
    def _zooms() -> dict:
        rec = db.kv_get(ZOOM_KEY)
        return rec if isinstance(rec, dict) else {}

    def zoom_state(self, which: str = "main") -> dict:
        hwnd = self._zoom_hwnd(which)
        if self._zoom_window(which) is None or not hwnd:
            return {"available": False}
        pct = self._zooms().get(self._monitor_key(hwnd), 100)
        return {"available": True, "zoom": pct if pct in ZOOM_STEPS else 100, "steps": list(ZOOM_STEPS)}

    def set_zoom(self, which: str = "main", zoom: int | None = None, step: int = 0) -> dict:
        """zoom: one of ZOOM_STEPS; step: +1 / -1 from this screen's zoom; neither: this screen's zoom again (a page
        load, which can reset WebView2's). Saved for the screen the window is on, then applied."""
        hwnd = self._zoom_hwnd(which)
        if self._zoom_window(which) is None or not hwnd:
            return {"available": False}
        key = self._monitor_key(hwnd)
        rec = self._zooms()
        now = rec.get(key, 100) if rec.get(key, 100) in ZOOM_STEPS else 100
        pct = now
        if zoom is not None:
            pct = zoom
        elif step:
            i = ZOOM_STEPS.index(now) + (1 if step > 0 else -1)
            pct = ZOOM_STEPS[max(0, min(len(ZOOM_STEPS) - 1, i))]
        if pct != now:
            rec.pop(key, None) if pct == 100 else rec.__setitem__(key, pct)
            db.kv_set(ZOOM_KEY, rec)
            log.info("Zoom: %s%% on this screen (%s window)", pct, which)
        self._zoom_seen[which] = key
        self._apply_zoom(which, pct)
        return {"available": True, "zoom": pct, "steps": list(ZOOM_STEPS)}

    def _follow_zoom(self, which: str):
        """The window moved: on another screen, that screen's zoom."""
        hwnd = self._zoom_hwnd(which)
        if not hwnd or self._zoom_window(which) is None:
            return
        try:
            key = self._monitor_key(hwnd)
        except Exception:
            return
        if key == self._zoom_seen.get(which):
            return
        self._zoom_seen[which] = key
        pct = self._zooms().get(key, 100)
        self._apply_zoom(which, pct if pct in ZOOM_STEPS else 100)

    def _apply_zoom(self, which: str, pct: int):
        def run(_form):
            w = self._zoom_window(which)
            native = getattr(w, "native", None) if w is not None else None
            if native is not None and abs(float(native.browser.webview.ZoomFactor) - pct / 100) > 1e-3:
                native.browser.webview.ZoomFactor = pct / 100
        self._on_ui(run)

    # ---- full screen: the monitor's work area, so the taskbar stays in view (Joe's call 2026-10-29) ----------
    # Not pywebview's full screen, which covers the whole monitor, taskbar included: a frameless window over the work
    # area (everything but the taskbar), fitted again when the taskbar or the monitors change or the window is moved
    # to another monitor (Win+Shift+Arrow). With an auto-hiding taskbar it leaves the bottom pixel row free, so
    # Windows doesn't take it for a full-screen app and the taskbar still comes up.
    def toggle_fullscreen(self) -> bool:
        if not self.window:
            return self.fullscreen
        self.fullscreen = not self.fullscreen
        if self.fullscreen:
            self._on_ui(self._fill)
        else:
            self._on_ui(self._unfill)
        return self.fullscreen

    # ---- full screen: drag the header to another screen (Joe's call 2026-11-19) --------------------------------
    # The page asks on a mouse-down on the header's empty space. Windows' own move loop then moves the window with the
    # mouse (as dragging a title bar); once the button is up the window fills the work area of the monitor the
    # pointer is on. Windowed, pywebview's drag regions move it as before.
    def drag(self, which: str = "main") -> bool:
        if which == "side":
            side = self.side
            if side is None or not self.side_full():
                return False
            self._on_ui(lambda _f: self._drag(side.native, which="side"))
            return True
        if not self.window or not self.fullscreen:
            return False
        self._on_ui(self._drag)
        return True

    def _drag(self, form, which: str = "main"):
        """UI thread: Windows' move loop (WM_NCLBUTTONDOWN on the caption); returns when the button is released."""
        from ctypes import wintypes
        user32 = ctypes.windll.user32
        if self._dragging or not (self.side_full() if which == "side" else self.fullscreen):
            return
        button = 0x02 if user32.GetSystemMetrics(23) else 0x01  # SM_SWAPBUTTON: the primary button is the right one
        if not user32.GetAsyncKeyState(button) & 0x8000:
            return  # already let go (a plain click): nothing to move, and a move loop now would wait for a click
        pt = wintypes.POINT()
        user32.GetCursorPos(ctypes.byref(pt))
        hwnd = ctypes.c_void_p(int(form.Handle.ToInt64()))
        self._dragging = True
        try:
            user32.ReleaseCapture()  # the WebView2 holds the mouse since the mouse-down
            lparam = wintypes.LPARAM((pt.y & 0xFFFF) << 16 | (pt.x & 0xFFFF))  # the pointer, as POINTS
            user32.SendMessageW(hwnd, 0x00A1, wintypes.WPARAM(2), lparam)  # WM_NCLBUTTONDOWN on HTCAPTION
        finally:
            self._dragging = False
        if which == "side":
            self._fill_side(form, at_cursor=True)
        else:
            self._fill(form, at_cursor=True)

    def set_mic_permission(self, on: bool) -> bool:
        """Voice's switch (server thread): waits until the window has the new state, so the page's next request sees it."""
        if not _nav["core"]:
            return False
        applied = threading.Event()
        task = {}

        def apply(_form):
            try:
                task["t"] = _set_mic_state(on)
            finally:
                applied.set()
        self._on_ui(apply)
        if not applied.wait(MIC_STATE_WAIT) or "t" not in task:
            return False
        deadline = time.monotonic() + MIC_STATE_WAIT
        while time.monotonic() < deadline:
            if task["t"].IsCompleted:
                return not task["t"].IsFaulted
            time.sleep(.02)
        return False

    def _on_ui(self, fn):
        """Runs fn(form) on the window's UI thread (BeginInvoke: never sets a window property from another thread)."""
        form = self.window.native if self.window else None
        if form is None:
            return
        from System import Action

        def run():
            try:
                fn(form)
            except Exception as e:
                log.warning("Window: couldn't fit the window (%s)", type(e).__name__)
        try:
            form.BeginInvoke(Action(run))
        except Exception:
            pass  # the window is closing

    @staticmethod
    def _corners(form, square: bool):
        hwnd = ctypes.c_void_p(int(form.Handle.ToInt64()))
        dwm = ctypes.windll.dwmapi.DwmSetWindowAttribute
        pref, color = ctypes.c_int(1 if square else 0), ctypes.c_uint(0xFFFFFFFE if square else 0xFFFFFFFF)
        dwm(hwnd, 33, ctypes.byref(pref), 4)   # DWMWA_WINDOW_CORNER_PREFERENCE: do not round / default
        dwm(hwnd, 34, ctypes.byref(color), 4)  # DWMWA_BORDER_COLOR: none / default

    def _fill(self, form, at_cursor: bool = False):
        """UI thread: frameless over the work area of the window's monitor (after a header drag: the pointer's)."""
        import System.Windows.Forms as WinForms
        from System.Drawing import Rectangle
        if not self.fullscreen or form.WindowState == WinForms.FormWindowState.Minimized:
            return
        if self._dragging:
            return  # mid-drag (moves are reported as it goes): fitted once it's dropped
        screen = WinForms.Screen.FromPoint(WinForms.Cursor.Position) if at_cursor else WinForms.Screen.FromControl(form)
        w, b = screen.WorkingArea, screen.Bounds
        auto_hide = (w.X, w.Y, w.Width, w.Height) == (b.X, b.Y, b.Width, b.Height)
        target = (w.X, w.Y, w.Width, w.Height - (1 if auto_hide else 0))
        if form.WindowState != WinForms.FormWindowState.Normal:
            form.WindowState = WinForms.FormWindowState.Normal
        cur = form.Bounds
        if (cur.X, cur.Y, cur.Width, cur.Height) != target:
            form.Bounds = Rectangle(*target)
        self._corners(form, True)
        self._remember_screen((w.X, w.Y, w.Width, w.Height))

    def _remember_screen(self, area: tuple):
        """Full screen: which monitor's work area it fills (device px), so the next start opens full screen on the same
        one (Joe's 49" 3840x1080 above the ultrawide, 2026-11-24). Before, only the windowed place was kept, so a
        full-screen window dragged to another screen came back on the old one after a restart. Kept in kv
        window:geometry (clear: a rectangle, no personal data), written only when it changes."""
        area = [int(v) for v in area]
        if area == self._screen_area:
            return
        self._screen_area = area
        try:
            db.kv_set("window:geometry", {**(db.kv_get("window:geometry") or {}), "screen": area})
        except Exception as e:
            log.warning("Couldn't remember the full-screen monitor (%s)", type(e).__name__)

    def _unfill(self, form):
        """UI thread: back to the remembered windowed size and place (centred on this monitor if it has none)."""
        import System.Windows.Forms as WinForms
        from System.Drawing import Rectangle
        geo = db.kv_get("window:geometry") or {}  # logical px (pywebview's)
        scale = ctypes.windll.user32.GetDpiForSystem() / 96
        px = lambda v: int(v * scale) if isinstance(v, (int, float)) else None
        work = WinForms.Screen.FromControl(form).WorkingArea
        width = min(px(geo.get("width")) or px(1600), work.Width)
        height = min(px(geo.get("height")) or px(1000), work.Height)
        x, y = px(geo.get("x")), px(geo.get("y"))
        if not isinstance(x, int) or not isinstance(y, int) or not any(
                s.WorkingArea.IntersectsWith(Rectangle(x, y, width, height)) for s in WinForms.Screen.AllScreens):
            x, y = work.X + (work.Width - width) // 2, work.Y + (work.Height - height) // 2
        self._corners(form, False)
        form.Bounds = Rectangle(x, y, width, height)

    def _refit(self, *_):
        if self.fullscreen and self.window:
            self._on_ui(self._fill)
        side = self.side
        if side is not None and self.side_full():
            self._on_ui(lambda _f: self._fill_side(side.native))
        # Display changes come in bursts while a laptop docks or undocks: look at the screens once they've settled.
        if self._screens_timer:
            self._screens_timer.cancel()
        self._screens_timer = threading.Timer(2.0, self._screens_changed)
        self._screens_timer.daemon = True
        self._screens_timer.start()

    @staticmethod
    def _screen_count() -> int:
        try:
            import win32api
            return len(win32api.EnumDisplayMonitors())
        except Exception:
            return 1

    def _screens_changed(self):
        """Docking (Joe's call 2026-11-04): down to one screen, the side window closes but stays wanted; back to two
        or more, it opens again if it was open. Closing it himself (its X) still forgets it."""
        n, was = self._screen_count(), self._screens
        self._screens = n
        if was is None or n == was or self.quitting:
            return
        try:
            if n < 2 <= was and self.side is not None:
                log.info("Side window: one screen left, closed until a second one is back")
                self.close_side(keep_open=True, why="one screen left")
            elif was < 2 <= n and self.side is None and (db.kv_get("window:side") or {}).get("open"):
                log.info("Side window: a second screen is back, opening it")
                self.open_side()
        except Exception as e:
            log.warning("Side window: couldn't follow the screen change (%s)", type(e).__name__)

    def _start_area(self, geo: dict) -> dict:
        """create_window's geometry: the work area of the monitor the window was last on (logical px), so full screen
        is right from the first frame; else the remembered windowed geometry."""
        size = {"width": geo.get("width", 1600), "height": geo.get("height", 1000), "x": geo.get("x"), "y": geo.get("y")}
        if not self.fullscreen:
            return size
        try:
            import win32api
            import win32con
            x, y = geo.get("x"), geo.get("y")
            point = (x + 50, y + 50) if isinstance(x, int) and isinstance(y, int) else (0, 0)
            screen = geo.get("screen")  # the monitor full screen was last on (_remember_screen); gone: the primary
            if isinstance(screen, list) and len(screen) == 4 and all(isinstance(v, int) for v in screen):
                point = (screen[0] + screen[2] // 2, screen[1] + screen[3] // 2)
            info = win32api.GetMonitorInfo(win32api.MonitorFromPoint(point, win32con.MONITOR_DEFAULTTOPRIMARY))
            left, top, right, bottom = info["Work"]
            scale = ctypes.windll.user32.GetDpiForSystem() / 96
            return {"width": int((right - left) / scale), "height": int((bottom - top) / scale),
                    "x": int(left / scale), "y": int(top / scale)}
        except Exception:
            return size

    # ---- side window: a second window for another screen, showing the tabs pinned to it (Joe's call 2026-11-04) ----
    # kv window:side {open, tabs, geometry}: open = Joe wants it (kept through Lock, Restart and Quit, so it comes back);
    # tabs = the pinned tab ids (security.SIDE_TABS); geometry = where it was on a single screen. No personal data.
    # ---- side window full screen (Joe's call 2026-12-10: "allow side screen to do a full screen mode as well") ----
    # As the main window's: frameless over its monitor's work area (the taskbar stays), fitted again when the screens
    # change or it's moved (Win+Shift+Arrow, or a drag on its header's empty space). Its own header then has the
    # window buttons Windows' frame had (full screen, minimize, close). Off: Windows' frame again, maximized.
    # Kept in kv window:side "full", so it opens that way next time.
    def side_full(self) -> bool:
        return bool((db.kv_get("window:side") or {}).get("full"))

    def toggle_side_fullscreen(self) -> bool:
        on = not self.side_full()
        db.kv_set("window:side", {**(db.kv_get("window:side") or {}), "full": on})
        side = self.side
        if side is not None:
            self._on_ui(lambda _f: self._fill_side(side.native) if on else self._unfill_side(side.native))
        log.info("Side window: full screen %s", "on" if on else "off")
        return on

    def _fill_side(self, form, at_cursor: bool = False):
        """UI thread: the side window frameless over its monitor's work area (as _fill)."""
        import System.Windows.Forms as WinForms
        from System.Drawing import Rectangle
        if form is None or not self.side_full() or self._dragging:
            return
        if form.WindowState == WinForms.FormWindowState.Minimized:
            return
        target = self._side_target(form, at_cursor)
        if form.FormBorderStyle != getattr(WinForms.FormBorderStyle, "None"):
            # how it was before, for leaving full screen: maximized (two screens) or its own place
            b = form.Bounds
            self._side_prev = (form.WindowState == WinForms.FormWindowState.Maximized, (b.X, b.Y, b.Width, b.Height))
            form.FormBorderStyle = getattr(WinForms.FormBorderStyle, "None")
        if form.WindowState != WinForms.FormWindowState.Normal:
            form.WindowState = WinForms.FormWindowState.Normal
        cur = form.Bounds
        if (cur.X, cur.Y, cur.Width, cur.Height) != target:
            form.Bounds = Rectangle(*target)
        self._corners(form, True)

    @staticmethod
    def _side_target(form, at_cursor: bool = False) -> tuple:
        """The work area (device px) the side window fills: its monitor's, or the pointer's after a drag. (Tests swap it
        for an off-screen rectangle.)"""
        import System.Windows.Forms as WinForms
        screen = WinForms.Screen.FromPoint(WinForms.Cursor.Position) if at_cursor else WinForms.Screen.FromControl(form)
        w, b = screen.WorkingArea, screen.Bounds
        auto_hide = (w.X, w.Y, w.Width, w.Height) == (b.X, b.Y, b.Width, b.Height)
        return (w.X, w.Y, w.Width, w.Height - (1 if auto_hide else 0))

    def _unfill_side(self, form):
        """UI thread: Windows' frame back, as it was before (maximized on its screen, or its own place)."""
        import System.Windows.Forms as WinForms
        if form is None:
            return
        from System.Drawing import Rectangle
        self._corners(form, False)
        if form.FormBorderStyle != WinForms.FormBorderStyle.Sizable:
            form.FormBorderStyle = WinForms.FormBorderStyle.Sizable
        prev = getattr(self, "_side_prev", None)
        if prev and not prev[0]:
            form.WindowState = WinForms.FormWindowState.Normal
            form.Bounds = Rectangle(*prev[1])
        else:
            form.WindowState = WinForms.FormWindowState.Maximized

    def minimize_side(self):
        side = self.side
        if side is not None:
            side.minimize()

    def side_state(self) -> dict:
        import win32api
        try:
            monitors = len(win32api.EnumDisplayMonitors())
        except Exception:
            monitors = 1
        return {"available": True, "shown": self.side is not None, "monitors": monitors, "full": self.side_full()}

    def open_side(self) -> bool:
        """Opens the side window (server thread). Not while locked or quitting; one at a time."""
        with self._side_lock:
            if self.side is not None:
                self._side_front()
                return True
            if not self.window or self.quitting or not self.unlocked or self.lock_showing:
                return False
            area = self._side_area()
            self.side = webview.create_window(
                f"{TITLE} · side", url=self.url + SIDE_QUERY, **area, min_size=(420, 360),
                background_color="#05070d", text_select=True)
        self._side_closing_ok = False
        self.side.events.closing += self._on_side_closing
        self.side.events.closed += self._on_side_closed
        self.side.events.shown += self._on_side_shown
        self.side.events.moved += self._remember_side
        self.side.events.resized += self._remember_side
        log.info("Side window opened (%s)", "maximized on the other screen" if area.get("maximized") else "windowed")
        return True

    def close_side(self, keep_open: bool, why: str = "closed"):
        """keep_open: Lock / Restart / Quit / one screen left (it comes back with the next unlock, start or second
        screen); else Joe closed it. Never from the UI thread (it waits for it). In order: docked Outlook goes back to
        a normal window (docked again later when kept open), the Teams view moves back to the main window (its page
        carries on), then the window closes."""
        with self._side_lock:
            side = self.side
        if not keep_open:
            db.kv_set("window:side", {**(db.kv_get("window:side") or {}), "open": False})
        if side is None:
            return
        self.outlook.home("main")  # docked Outlook moves to the Mail tab (let go of first by Lock / Restart / Quit)
        self._teams_home("main")
        for view in self._side_views().values():
            self._view_home(view, "main")
        with self._side_lock:
            self.side = None
        self._side_closing_ok = True
        try:
            side.destroy()
        except Exception as e:
            log.warning("Side window: couldn't close it (%s)", type(e).__name__)

    def _teams_home(self, host: str, wait: float = 5):
        """Moves the Teams view to the main or side window and waits until it's there (not from the UI thread)."""
        self._view_home(self.teams, host, wait)

    def _view_home(self, view, host: str, wait: float = 5):
        """Moves a site view (Teams, Pulse) to the main or side window and waits until it's there (not from the UI
        thread). Its page carries on: the WebView2 is re-parented, not reloaded."""
        done = threading.Event()

        def move(_form):
            try:
                view._move_to(host)
            finally:
                done.set()
        self._on_ui(move)
        done.wait(wait)

    def side_teams(self) -> bool:
        """Teams is pinned whole to the side window (kv window:side full_teams) and the side window is open."""
        rec = db.kv_get("window:side") or {}
        return self.side is not None and bool(rec.get("full_teams")) and "teams" in (rec.get("tabs") or [])

    def side_pins_changed(self):
        """The side window's pins changed (server thread): the Teams view goes where it belongs, and Outlook, if no
        longer pinned, goes back to a normal window."""
        self._teams_home("side" if self.side_teams() else "main")
        for tab, view in self._side_views().items():
            self._view_home(view, "side" if self.side_has(tab) else "main")
        self.outlook.home("side" if self.side_outlook() else "main")

    def side_refresh(self):
        """The side window's layout was changed from the main window (Tools > Side screen…): its page reads it again."""
        side = self.side
        if side is not None:
            try:
                side.run_js("window.CC && CC.sideReload && CC.sideReload()")
            except Exception as e:
                log.warning("Side window: couldn't refresh it (%s)", type(e).__name__)

    def _side_views(self) -> dict:
        """The site views that move to the side window while their tab is pinned there (the WebView2 is re-parented,
        never reloaded): Pulse (2026-12-10) and Websites (2026-12-10, Joe: the side screen set up as COMMS | WORK)."""
        return {"pulse": self.pulse, "websites": self.websites}

    def side_has(self, tab: str) -> bool:
        """tab is pinned to the side window and the side window is open."""
        return self.side is not None and tab in ((db.kv_get("window:side") or {}).get("tabs") or [])

    def side_pulse(self) -> bool:
        """The Pulse site is pinned to the side window and the side window is open: the Pulse view lives there."""
        return self.side_has("pulse")

    def reveal_view(self, tab: str):
        """Brings forward the window a movable view (Pulse, Websites) lives in, on its tab (server thread): Open in
        Pulse from one window while Pulse is pinned to the other, or Show it on the side window."""
        view = self._side_views().get(tab)
        if view is None:
            raise ValueError("unknown view")
        if not self.window or not self.unlocked or self.lock_showing or self.quitting:
            raise ValueError("Console is locked")
        target = self.side if view.host == "side" and self.side is not None else self.window
        if target is self.window:
            self.show()
        else:
            self._side_front()
        target.run_js(f"window.CC && CC.openTab && CC.openTab({json.dumps(tab)})")

    def reveal_pulse(self):
        self.reveal_view("pulse")

    def side_outlook(self) -> bool:
        """Outlook is pinned to the side window and the side window is open: it lives there, else in the Mail tab."""
        return self.side is not None and "outlook" in ((db.kv_get("window:side") or {}).get("tabs") or [])

    def _on_side_shown(self):
        _set_window_icon(self._side_hwnd())
        side = self.side
        if side is not None and self.side_full():
            self._on_ui(lambda _f: self._fill_side(side.native))
        if self.side_teams():
            threading.Thread(target=self._teams_home, args=("side",), daemon=True).start()
        for tab, view in self._side_views().items():
            if self.side_has(tab):
                threading.Thread(target=self._view_home, args=(view, "side"), daemon=True).start()
        if self.side_outlook():
            self.outlook.home("side", wait=0)

    def _on_side_closing(self):
        """Its X or Alt+F4: held back, then closed in order by close_side (Outlook let go of, Teams back home)."""
        if self._side_closing_ok or self.quitting:
            return True
        threading.Thread(target=self.close_side, args=(False,), name="side-close", daemon=True).start()
        return False

    def open_chat_in_main(self, link: str, kind: str = "chat") -> dict:
        """A chat picked in the side window opens in the main window's Teams view (the side window has no native
        views): the view checks the link (siteview.teams_web_link) and goes there, the main window comes forward and
        its page shows the Teams tab. The page call carries no data from the link."""
        if not self.window or not self.unlocked or self.lock_showing or self.quitting:
            raise ValueError("Console is locked")
        if kind == "meeting":  # Join from the side window: the meeting in the main window's Meeting tab
            result = self.meeting.handle_action({"action": "meeting", "link": link})
            self.show()
            self.window.run_js("window.CC && CC.meetingTab && CC.meetingTab.reveal()")
            return result
        result = self.teams.handle_action({"action": "chat", "link": link})
        # wherever the Teams view lives: the main window, or the side window while Teams is pinned whole there
        target = self.side if self.teams.host == "side" and self.side is not None else self.window
        if target is self.window:
            self.show()
        else:
            self._side_front()
        target.run_js("window.CC && CC.teamsWeb && CC.teamsWeb.reveal && CC.teamsWeb.reveal()")
        return result

    def _on_side_closed(self):
        if self.side is not None and not self.quitting:  # closed some other way than close_side
            self.side = None
            self.outlook.home("main", wait=0)  # (if its form went first, Outlook was let go of and docks again here)
            log.info("Side window closed")

    def _side_hwnd(self) -> int:
        try:
            return int(self.side.native.Handle.ToInt64())
        except Exception:
            return _find_own_window(f"{TITLE} · side")

    def _side_front(self):
        hwnd = self._side_hwnd()
        if hwnd:
            if ctypes.windll.user32.IsIconic(hwnd):
                ctypes.windll.user32.ShowWindow(hwnd, 9)  # SW_RESTORE
            set_pos, flags = ctypes.windll.user32.SetWindowPos, 0x0001 | 0x0002
            set_pos(ctypes.c_void_p(hwnd), ctypes.c_void_p(-1), 0, 0, 0, 0, flags)
            set_pos(ctypes.c_void_p(hwnd), ctypes.c_void_p(-2), 0, 0, 0, 0, flags)

    def _remember_side(self, *_):
        self._follow_zoom("side")
        w = self.side
        if w is not None and self.side_full():  # full screen: moved to another monitor, fit that one (no geometry kept)
            if not self._dragging:
                self._on_ui(lambda _f: self._fill_side(w.native))
            return
        if not w or ctypes.windll.user32.IsIconic(self._side_hwnd()) or ctypes.windll.user32.IsZoomed(self._side_hwnd()):
            return
        if w.width > 300 and w.height > 300:
            db.kv_set("window:side", {**(db.kv_get("window:side") or {}),
                                      "geometry": {"width": w.width, "height": w.height, "x": w.x, "y": w.y}})

    def _side_area(self) -> dict:
        """Another monitor than the main window's: maximized on it. One screen: where it was last, else the right
        40% of the work area. Logical px (pywebview's), as _start_area."""
        import win32api
        import win32con
        scale = ctypes.windll.user32.GetDpiForSystem() / 96
        try:
            main = win32api.MonitorFromWindow(self._hwnd(), win32con.MONITOR_DEFAULTTOPRIMARY)
            others = [m[0] for m in win32api.EnumDisplayMonitors() if int(m[0]) != int(main)]
            if others:
                left, top, right, bottom = win32api.GetMonitorInfo(others[0])["Work"]
                return {"x": int(left / scale), "y": int(top / scale), "width": int((right - left) / scale),
                        "height": int((bottom - top) / scale), "maximized": True}
            left, top, right, bottom = win32api.GetMonitorInfo(main)["Work"]
        except Exception:
            left, top, right, bottom = 0, 0, 1600, 1000
        geo = (db.kv_get("window:side") or {}).get("geometry") or {}
        if all(isinstance(geo.get(k), int) for k in ("x", "y", "width", "height")):
            return {k: geo[k] for k in ("x", "y", "width", "height")}
        width = int((right - left) * 0.4 / scale)
        return {"x": int(right / scale) - width, "y": int(top / scale), "width": width, "height": int((bottom - top) / scale)}

    def window_state(self) -> dict:
        return {"desktop": True, "fullscreen": self.fullscreen, "locked": not self.unlocked, "pulse_view": True,
                "teams_view": True, "ssms_dock": True, "code_dock": True}

    def lock(self):
        """Lock from the dashboard (the session secret was already replaced by security.end_session)."""
        self.unlocked = False
        self.locked_by_user = True
        self.ssms.on_lock()  # SSMS goes back to a normal (minimized) window; docked again after unlock
        self.code.on_lock()  # VS Code windows too
        for view in self.overlays.values():
            view.forget()  # no site view or SSMS stays over the lock screen
        self.outlook.release_keep("Lock", minimize=True)  # docked again after unlock, with the side window
        self.screenconnect.release_keep("Lock", minimize=True)  # ScreenConnect sessions too, docked again after unlock
        threading.Thread(target=self.close_side, args=(True, "Lock"), daemon=True).start()  # back once unlocked (the dashboard asks for it)
        if self.window:
            self.lock_showing, self.gate_showing = True, False
            self.window.load_html(_lock_page("Locked. Select Unlock to confirm it's you."))

    def restart(self):
        """Starts a fresh copy (which waits for this one to exit, so it doesn't just hand off to it), then quits."""
        import subprocess
        import sys
        args = [sys.executable, "-m", "commandcenter", "app", "--after-pid", str(os.getpid())]
        subprocess.Popen(args, cwd=str(config.ROOT), close_fds=True,
                         creationflags=subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP)
        log.info("Restarting")
        self.restarting = True
        self.quit()

    def _hwnd(self) -> int:
        try:
            return int(self.window.native.Handle.ToInt64())
        except Exception:
            return _find_own_window(TITLE)

    def _on_closing(self):
        if self.quitting:
            return True
        self.window.minimize()
        return False  # cancel the close: open, minimized or quit, never hidden (Joe's call 2026-10-27)

    def _remember_geometry(self, *_):
        self._follow_zoom("main")
        w = self.window
        if w and self.fullscreen:
            self._refit()  # moved to another monitor, or Windows moved it: fit that monitor's work area
            return
        if not w or ctypes.windll.user32.IsIconic(self._hwnd()):
            return  # remember the windowed size and position only
        if w.width > 400 and w.height > 300:
            screen = (db.kv_get("window:geometry") or {}).get("screen")  # the full-screen monitor (_remember_screen)
            db.kv_set("window:geometry", {"width": w.width, "height": w.height, "x": w.x, "y": w.y,
                                          **({"screen": screen} if screen else {})})

    def _on_shown(self):
        _set_window_icon(self._hwnd())
        self._refit()
        self._unlock()

    # ---- unlock ----
    def _lock_status(self, text, failed=False):
        """failed: the start-up page shows its Unlock / Minimize / Quit links (the padlock page always does)."""
        def update():
            try:
                self.window.evaluate_js(f"setStatus({json.dumps(text)}, {json.dumps(failed)})")
            except Exception:
                pass
        threading.Thread(target=update, daemon=True).start()

    def _on_action(self, action):
        if not self.lock_showing:
            log.warning("Ignored a lock-screen action (%s) while the lock screen isn't showing", str(action)[:20])
            return
        actions = {"unlock": self._unlock, "quit": self.quit, "minimize": self.minimize}
        actions.get(action, lambda: None)()

    def _unlock(self):
        with self._unlock_lock:
            if self.unlocked or self._unlocking or self.quitting:
                return
            self._unlocking = True
        threading.Thread(target=self._unlock_worker, name="unlock", daemon=True).start()

    def _unlock_worker(self):
        try:
            if self.require_unlock or self.locked_by_user:
                self._lock_status("Confirm it's you with Windows Hello…")
                time.sleep(0.4)  # let the window come to the front first; the prompt is owned by it
                hwnd = self._hwnd()
                try:
                    import win32gui
                    win32gui.SetForegroundWindow(hwnd)
                except Exception:
                    pass
                ok, detail = security.verify_user(hwnd, "Unlock Sonance Console", self._cancel)
            else:
                ok, detail = True, "unlock_on_start is off"
            if ok and not self.quitting:
                log.info("Unlocked (%s)", detail)
                self.unlocked, self.locked_by_user = True, False
                self.lock_showing = False  # from here on the window shows the dashboard, not the lock page
                # From the start-up page the dashboard's splash starts assembled (no second fly-in).
                self.window.load_url(security.bootstrap_url(signed_in=self.gate_showing))
            else:
                log.info("Still locked: %s", detail)
                self._lock_status(f"{detail}. Command Center stays locked.", failed=True)
        finally:
            self._unlocking = False

    # ---- tray ----
    def _focus(self, minutes):
        return lambda icon, item: alerts.set_focus(minutes)

    def _build_tray(self):
        menu = pystray.Menu(
            pystray.MenuItem("Open Sonance Console", lambda icon, item: self.show(), default=True),
            pystray.MenuItem("Focus mode", pystray.Menu(
                pystray.MenuItem("30 minutes", self._focus(30)),
                pystray.MenuItem("1 hour", self._focus(60)),
                pystray.MenuItem("2 hours", self._focus(120)),
                pystray.MenuItem("Turn off", self._focus(0)),
            )),
            pystray.Menu.SEPARATOR,
            pystray.MenuItem("Quit", lambda icon, item: self.quit()),
        )
        return pystray.Icon("CommandCenter", icon_image(64), TITLE, menu)

    # ---- quick capture (global hotkey) ----
    def _start_hotkey(self):
        raw = config.section("ui", {}).get("capture_hotkey", DEFAULT_CAPTURE_HOTKEY)
        if raw is None or raw is False or str(raw).strip().lower() in ("", "off", "none", "false"):
            log.info("Quick-capture hotkey is off (ui.capture_hotkey)")
            return
        try:
            hotkey = GlobalHotkey(str(raw), self._on_capture_hotkey)
        except ValueError as e:
            log.warning("ui.capture_hotkey isn't a usable hotkey: %s", e)
            self._hotkey_alert(str(raw)[:40], f"“{str(raw)[:40]}” isn't a hotkey Command Center understands ({e}).")
            return
        if hotkey.start():
            self.hotkey = hotkey
            log.info("Quick-capture hotkey %s registered", hotkey.name)
            db.kv_set("capture:hotkey_alerted", None)  # a later conflict alerts again
        else:
            log.warning("Quick-capture hotkey %s not registered: %s", hotkey.name, hotkey.error)
            self._hotkey_alert(hotkey.name, f"{hotkey.name} is {hotkey.error}, so quick capture can't use it.")

    @staticmethod
    def _hotkey_alert(name, problem):
        if db.kv_get("capture:hotkey_alerted") == name:
            return  # once per hotkey, not on every launch
        db.kv_set("capture:hotkey_alerted", name)
        alerts.raise_alert("System", "Quick-capture hotkey unavailable",
                           f"{problem} Set another one with ui.capture_hotkey in config.yaml (e.g. Ctrl+Alt+Shift+N), "
                           "or use Quick capture in the command palette (Ctrl+K).", "low",
                           toast="quick-capture hotkey unavailable")

    def _stop_hotkey(self):
        hotkey, self.hotkey = self.hotkey, None
        if hotkey:
            hotkey.stop()

    def _on_capture_hotkey(self):
        """Shows the window and opens the capture box. While locked it only brings up the lock screen
        (and Windows Hello): nothing from the dashboard runs or shows before unlock."""
        if not self.window or self.quitting:
            return
        user32 = ctypes.windll.user32
        hwnd = self._hwnd()
        restore = None if not hwnd else "hide" if not user32.IsWindowVisible(hwnd) else "minimize" if user32.IsIconic(hwnd) else None
        ready = self.unlocked and not self.lock_showing
        self.show()
        if not ready:
            return
        try:
            user32.SetForegroundWindow(hwnd)  # allowed: this process just received the hotkey input
        except Exception:
            pass
        if self.unlocked and not self.lock_showing and not self.quitting:  # still unlocked (no Lock in between)
            for view in self.overlays.values():
                view.release_focus()  # typing goes to the capture box, not a site view or SSMS
            # run_js, not evaluate_js: evaluate_js wraps the script in eval(), which the page's CSP (no 'unsafe-eval') blocks.
            self.window.run_js(f"window.CC && CC.quickCapture && CC.quickCapture({{restore: {json.dumps(restore)}}})")

    def privacy_key(self):
        """Ctrl+Shift+P pressed while the Pulse site or SSMS has the keyboard: the dashboard's own shortcut (privacy.js)."""
        if self.window and self.unlocked and not self.lock_showing and not self.quitting:
            self.window.run_js("document.dispatchEvent(new KeyboardEvent('keydown', {key: 'P', code: 'KeyP', "
                               "ctrlKey: true, shiftKey: true, bubbles: true}))")

    def quit(self):
        self.quitting = True
        # SSMS goes back to a normal window before this one is destroyed (never closed; minimized on Restart), recorded
        # so the next start docks it again
        self.ssms.release_for_exit("restart" if self.restarting else "quit", minimize=self.restarting)
        # Docked VS Code windows too (minimized on Restart, shown on Quit), recorded so the next start docks them again
        self.code.release_all("restart" if self.restarting else "quit", minimize=self.restarting, remember=True)
        # From here nothing of Joe's is inside the window, so the process may be ended outright if the orderly close
        # below gets stuck (e.g. the window's thread deadlocked): a copy left running with no window takes the next launch.
        watchdog = threading.Timer(QUIT_DEADLINE, lambda: (log.warning("Didn't close within %d s; ending the process",
                                                                       QUIT_DEADLINE), exit_process(0)))
        watchdog.daemon = True
        watchdog.start()
        self._stop_hotkey()
        self._cancel.set()  # closes a pending Windows Hello prompt
        if self.server:
            self.server.should_exit = True
        if self.tray:
            self.tray.stop()
        self.outlook.release_keep("restart" if self.restarting else "quit", minimize=self.restarting)
        self.screenconnect.release_keep("restart" if self.restarting else "quit", minimize=self.restarting)
        self.close_side(keep_open=True, why="quit")  # comes back with the next start if it was open
        if self.window:
            self.window.destroy()

    # ---- run ----
    def _start_server(self) -> bool:
        try:
            sock = security.listen_socket(self.port)
        except OSError as e:
            _message_box(f"Command Center can't use port {self.port} on this PC ({e}).\n\n"
                         "Another program is using it. Change server.port in config.yaml or close that program.")
            return False
        from .app import app
        app.state.show_window = self.show
        alerts.open_hook = self.show
        from . import reminders
        reminders.front_hook = self.raise_for_reminder
        from . import voice
        voice.permission_hook = self.set_mic_permission
        security.shell = self
        self.server = uvicorn.Server(uvicorn.Config(security.guard(app), host="127.0.0.1", port=self.port,
                                                    log_config=None, log_level="warning", access_log=False))
        self._server_thread = threading.Thread(target=self.server.run, kwargs={"sockets": [sock]}, name="server",
                                               daemon=True)
        self._server_thread.start()
        deadline = time.time() + 30
        while time.time() < deadline and self._server_thread.is_alive() and not self.server.started:
            time.sleep(0.1)
        if not self.server.started:
            raise RuntimeError("The Console server didn't start; see data/commandcenter.log")
        return True

    def run(self):
        security.configure("app")  # CC_DEV_NO_AUTH is ignored here
        if self.after_pid:
            _wait_for_exit(self.after_pid, 60)
        if not security.claim_instance(self.port):
            if not security.handoff_show(self.port):  # the running copy brings its window forward
                _message_box("Console is already running but didn't respond. Quit it from the tray icon and try again.")
            return
        ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID(APP_ID)
        ensure_icon_file()
        from . import forcequit
        if not os.environ.get("CC_PORT"):  # a test copy leaves Joe's taskbar alone
            forcequit.register_jump_list(APP_ID, str(ICON_PATH))  # "Force quit Command Center" on the taskbar button
            threading.Thread(target=heal_shortcuts, name="shortcuts", daemon=True).start()  # the taskbar's icon
        security.harden_folders()
        if not self._start_server():
            return
        security.write_instance(self.port)
        starterror.clear()
        try:
            _harden_webview()
            _nav["origin"], _nav["action"] = self.url, self._on_action
            _nav["leaving"] = lambda: [view.forget() for view in self.overlays.values()]
            # Frameless (Command Center draws its own controls; its header is the drag region) and full screen by
            # default: CC's own full screen over the work area (toggle_fullscreen), not pywebview's, which covers the
            # taskbar. kv window:geometry keeps the windowed size and place it returns to.
            area = self._start_area(db.kv_get("window:geometry") or {})
            self.window = webview.create_window(
                TITLE, html=_gate_page("Starting…" if self.require_unlock else "Opening…"), **area,
                min_size=(760, 560), background_color="#05070d", hidden=self.start_hidden,
                frameless=True, easy_drag=False, fullscreen=False, text_select=True,
            )
            self.window.events.closing += self._on_closing
            self.window.events.resized += self._remember_geometry
            self.window.events.moved += self._remember_geometry
            self.window.events.shown += self._on_shown
            self.ssms.install_hooks()
            self.code.install_hooks()
            self.outlook.install_hooks()
            self.screenconnect.install_hooks()  # (also starts its watcher for new sessions)
            try:  # the taskbar moved or resized, a monitor came or went (docking the laptop): fit full screen again
                from Microsoft.Win32 import SystemEvents, UserPreferenceChangedEventHandler
                from System import EventHandler
                SystemEvents.DisplaySettingsChanged += EventHandler(self._refit)
                SystemEvents.UserPreferenceChanged += UserPreferenceChangedEventHandler(self._refit)
            except Exception as e:
                log.warning("Window: no display-change hook (%s)", type(e).__name__)

            self.tray = self._build_tray()
            self.tray.run_detached()
            try:
                self._start_hotkey()
            except Exception as e:  # never keep the app from starting
                log.warning("Quick-capture hotkey not started: %s", type(e).__name__)
            webview.start(debug=False, private_mode=False, storage_path=str(config.DATA_DIR / "webview"))
            # webview.start returns once the window is destroyed (Quit / Restart)
        finally:
            self._stop_hotkey()
            security.shell = None
            security.remove_instance(self.port)
            if self.server:
                self.server.should_exit = True
            if self._server_thread:
                self._server_thread.join(20)  # let shutdown run (background jobs, Claude sessions) before exiting


def _wait_for_exit(pid: int, seconds: float):
    import win32api
    import win32event
    try:
        handle = win32api.OpenProcess(0x00100000, False, pid)  # SYNCHRONIZE
    except Exception:
        return  # already gone
    try:
        win32event.WaitForSingleObject(handle, int(seconds * 1000))
    finally:
        handle.Close()


def install_shortcuts(startup=True):
    """Start menu + desktop shortcuts, and optionally one in Startup so it launches at sign-in (to the tray)."""
    import win32com.client
    ensure_icon_file()
    shell = win32com.client.Dispatch("WScript.Shell")
    pythonw = config.ROOT / ".venv" / "Scripts" / "pythonw.exe"
    places = {
        "Start menu": (Path(shell.SpecialFolders("Programs")), "-m commandcenter app"),
        "Desktop": (Path(shell.SpecialFolders("Desktop")), "-m commandcenter app"),
    }
    if startup:
        places["Startup"] = (Path(shell.SpecialFolders("Startup")), "-m commandcenter app --minimized")
    made = []
    for name, (folder, args) in places.items():
        link = shell.CreateShortcut(str(folder / f"{TITLE}.lnk"))
        link.TargetPath = str(pythonw)
        link.Arguments = args
        link.WorkingDirectory = str(config.ROOT)
        link.IconLocation = str(ICON_PATH)
        link.Description = "Outlook, Teams, tasks and alerts in one place"
        link.Save()
        _set_app_id(link.FullName)
        made.append(f"{name}: {folder / (TITLE + '.lnk')}")
    return made


def _set_app_id(path: str):
    """Gives a shortcut the window's AppUserModelID, so a pinned shortcut and the running window share one taskbar
    button, with the Force quit task."""
    try:
        import pythoncom
        from win32comext.propsys import propsys, pscon
        from win32comext.shell import shell
        link = pythoncom.CoCreateInstance(shell.CLSID_ShellLink, None, pythoncom.CLSCTX_INPROC_SERVER, shell.IID_IShellLink)
        link.QueryInterface(pythoncom.IID_IPersistFile).Load(path, 2)  # STGM_READWRITE
        store = link.QueryInterface(propsys.IID_IPropertyStore)
        store.SetValue(pscon.PKEY_AppUserModel_ID, propsys.PROPVARIANTType(APP_ID))
        store.Commit()
        link.QueryInterface(pythoncom.IID_IPersistFile).Save(path, True)
    except Exception as e:
        log.warning("Shortcut app id not set (%s)", type(e).__name__)


def _open_link(path: str, mode=0):
    import pythoncom
    from win32comext.shell import shell
    link = pythoncom.CoCreateInstance(shell.CLSID_ShellLink, None, pythoncom.CLSCTX_INPROC_SERVER, shell.IID_IShellLink)
    link.QueryInterface(pythoncom.IID_IPersistFile).Load(path, mode)
    return link


def _link_app_id(link) -> str:
    import pythoncom
    from win32comext.propsys import propsys, pscon
    try:
        return link.QueryInterface(propsys.IID_IPropertyStore).GetValue(pscon.PKEY_AppUserModel_ID).GetValue() or ""
    except pythoncom.com_error:
        return ""


def _shell_updated(path: str):
    """Tells Explorer a shortcut changed, so the taskbar and Start menu redraw its icon."""
    try:
        from win32comext.shell import shell, shellcon
        shell.SHChangeNotify(shellcon.SHCNE_UPDATEITEM, shellcon.SHCNF_PATHW | shellcon.SHCNF_FLUSHNOWAIT, path, None)
    except Exception:
        pass


def heal_shortcuts(folders: dict | None = None, pinned: Path | None = None) -> list[str]:
    """Run at each start, so the taskbar shows Command Center's own icon (Joe's call 2026-11-04).
    1. The Start menu / desktop / Startup shortcuts made before the app id existed get it; without it, pinning the
       running window can't find Command Center's shortcut.
    2. A taskbar pin that carries Command Center's app id but starts some other program is pointed back at Command
       Center. Windows makes one when the running window is pinned and no shortcut has the id: it pinned the bare
       pythonw.exe, so the button showed Python's icon (and the pin started a plain Python, not Command Center).
    Only shortcuts named Command Center or carrying its app id are touched. Returns what changed (names only)."""
    import pythoncom
    pythoncom.CoInitialize()
    try:
        changed = _heal_shortcuts(folders, pinned)  # its COM objects are released before CoUninitialize
    except Exception as e:
        log.warning("Shortcut check failed (%s)", type(e).__name__)
        changed = []
    finally:
        pythoncom.CoUninitialize()
    if changed:
        log.info("Shortcuts healed: %s", "; ".join(changed))
    return changed


def _heal_shortcuts(folders, pinned) -> list[str]:
    import pythoncom
    changed = []
    if folders is None:
        import win32com.client
        shell = win32com.client.Dispatch("WScript.Shell")
        folders = {name: Path(shell.SpecialFolders(name)) for name in ("Programs", "Desktop", "Startup")}
    for name, folder in folders.items():
        path = folder / f"{TITLE}.lnk"
        # The rebrand (2026-11-30): "Command Center.lnk" becomes "Sonance Console.lnk". A rename keeps its target,
        # arguments, icon and app id. An old one left beside a new one (install run again) goes, but only if it's ours.
        for old_title in OLD_TITLES:
            old = folder / f"{old_title}.lnk"
            try:
                if not old.exists():
                    continue
                if not path.exists():
                    old.rename(path)
                    _shell_updated(str(path))
                    changed.append(f"{name} shortcut: renamed")
                elif _ours(_open_link(str(old))):
                    old.unlink()
                    changed.append(f"{name} shortcut: old name removed")
            except Exception as e:
                log.warning("Shortcut rename failed (%s, %s)", name, type(e).__name__)
        try:
            if path.exists() and _link_app_id(_open_link(str(path))) != APP_ID:
                _set_app_id(str(path))
                _shell_updated(str(path))
                changed.append(f"{name} shortcut: app id")
        except Exception as e:
            log.warning("Shortcut check failed (%s, %s)", name, type(e).__name__)
        try:  # the current mark's file (ICON_PATH), so Windows shows the new icon and not its cached old one
            if path.exists():
                link = _open_link(str(path), 2)  # STGM_READWRITE
                if _ours(link) and (link.GetIconLocation()[0] or "").lower() != str(ICON_PATH).lower():
                    link.SetIconLocation(str(ICON_PATH), 0)
                    link.QueryInterface(pythoncom.IID_IPersistFile).Save(str(path), True)
                    _shell_updated(str(path))
                    changed.append(f"{name} shortcut: icon")
        except Exception as e:
            log.warning("Shortcut icon check failed (%s, %s)", name, type(e).__name__)
    if pinned is None:
        pinned = Path(os.environ.get("APPDATA", "")) / "Microsoft" / "Internet Explorer" / "Quick Launch" / "User Pinned" / "TaskBar"
    pythonw = config.ROOT / ".venv" / "Scripts" / "pythonw.exe"
    if pinned.is_dir():
        for path in pinned.glob("*.lnk"):
            try:
                link = _open_link(str(path), 2)  # STGM_READWRITE
                if _link_app_id(link) != APP_ID:
                    continue  # someone else's pin
                target = link.GetPath(0)[0] or ""
                args = link.GetArguments() or ""
                icon = link.GetIconLocation()[0] or ""
                if (target.lower() == str(pythonw).lower() and args.startswith("-m commandcenter app")
                        and icon.lower() == str(ICON_PATH).lower()):
                    continue  # already right
                link.SetPath(str(pythonw))
                link.SetArguments("-m commandcenter app")
                link.SetWorkingDirectory(str(config.ROOT))
                link.SetIconLocation(str(ICON_PATH), 0)
                link.SetDescription("Outlook, Teams, tasks and alerts in one place")
                link.QueryInterface(pythoncom.IID_IPersistFile).Save(str(path), True)
                _shell_updated(str(path))
                changed.append("taskbar pin: pointed at Sonance Console")
            except Exception as e:
                log.warning("Taskbar pin check failed (%s)", type(e).__name__)
    if any(c.endswith(": icon") or c.startswith("taskbar pin") for c in changed):
        _icons_changed()
    return changed


def _icons_changed():
    """Asks Explorer to drop its cached icons (as an app install does), so the taskbar button and toasts, which borrow
    the Start menu shortcut's icon, redraw with the new one."""
    try:
        from win32comext.shell import shell, shellcon
        shell.SHChangeNotify(shellcon.SHCNE_ASSOCCHANGED, shellcon.SHCNF_IDLIST | shellcon.SHCNF_FLUSHNOWAIT, None, None)
    except Exception:
        pass


def _ours(link) -> bool:
    """A shortcut that starts this app (pythonw -m commandcenter app from this folder's .venv)."""
    try:
        target = (link.GetPath(0)[0] or "").lower()
        return target == str(config.ROOT / ".venv" / "Scripts" / "pythonw.exe").lower() and             (link.GetArguments() or "").startswith("-m commandcenter app")
    except Exception:
        return False


def uninstall_shortcuts():
    import win32com.client
    shell = win32com.client.Dispatch("WScript.Shell")
    removed = []
    for special in ("Programs", "Desktop", "Startup"):
        for title in (TITLE, *OLD_TITLES):
            link = Path(shell.SpecialFolders(special)) / f"{title}.lnk"
            if link.exists():
                link.unlink()
                removed.append(str(link))
    return removed
