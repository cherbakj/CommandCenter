"""Web sites shown inside the Command Center window: the Pulse site (WORK Pulse tab), Teams on the web (COMMS Teams
tab) and the sites added in the Websites tab (websites.py). They refuse to be framed, so each is a WebView2 of its own that the window hosts, laid over its tab's
empty stage (overlay.NativeOverlay: the page reports where the stage is and what must be on top). Being a top-level
page in its own control, the site isn't a frame.

Isolation, the same for every site view:
  * its own profile folder in data/ (webview-pulse, webview-teams, webview-websites): its cookies and sign-in never mix with Command
    Center's, and the site has no Command Center cookie, so it can't use the local API;
  * devtools, host objects, web messages, browser extensions, swipe navigation, status bar, form autofill and
    password saving off; the OS-account single sign-on switch off; no script is injected into the site (the one
    exception: Sign in on the Websites tab, on Joe's click, see websites.py);
  * top-level navigation only to the view's allowlist (the site and the sign-in hosts it really uses). Anything
    else, and every new-window request, opens in the default browser; mail / Teams / Okta Verify links go to
    Windows; other schemes are dropped. Only after a click (IsUserInitiated), at most 3 per 10 s. The one exception
    is Okta FastPass, which the Okta page launches from script after its own button;
  * downloads of document / picture / video / audio / archive types, any size, into the Windows Downloads folder
    (never programs, scripts or macro files: NEVER_DOWNLOAD; the Teams views take every type but Windows shortcut
    files, as the Teams app does); save-page-as and screen
    capture refused; permission requests (camera, microphone, location, notifications, clipboard read...) denied,
    except several downloads in a row;
  * nothing from the site reaches Command Center except the host, path and title shown in the tab's bar.
Keys: Ctrl+K (palette), Ctrl+Shift+P (Privacy mode) and F11 (full screen) inside the site go to Command Center.
"""
import ctypes
import logging
import os
import json
import re
import threading
import time
import urllib.parse
import webbrowser
from pathlib import Path

from . import config
from .overlay import NativeOverlay

log = logging.getLogger(__name__)

# Downloads go to the Windows Downloads folder, and only these types, of any size (Joe's call 2026-12-04: videos, audio
# and bigger files such as .zip; his Teams view had refused .webm, .zip, .sql and .md). Never programs, scripts,
# installers, shortcuts, disk images (they hide what's inside from Windows' "downloaded from the internet" mark) or
# macro-capable Office files (.xls .doc .ppt .xlsm ...): NEVER_DOWNLOAD wins over the list and the config, and such a
# file can still be got through Open in browser (Edge, with SmartScreen).
DOWNLOAD_TYPES = {
    # documents and exports
    ".csv", ".xlsx", ".pdf", ".docx", ".pptx", ".txt", ".json", ".rtf", ".md", ".log", ".xml", ".yaml", ".yml",
    ".sql", ".vsdx", ".msg", ".eml", ".ics", ".odt", ".ods", ".odp",
    # pictures
    ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".tif", ".tiff", ".heic", ".heif",
    # video
    ".mp4", ".m4v", ".mov", ".webm", ".avi", ".mkv", ".wmv", ".mpg", ".mpeg",
    # audio
    ".mp3", ".m4a", ".wav", ".aac", ".flac", ".ogg", ".opus", ".wma",
    # archives
    ".zip", ".7z", ".rar", ".gz", ".tgz", ".tar",
}
NEVER_DOWNLOAD = {
    ".exe", ".msi", ".msix", ".msixbundle", ".appx", ".appxbundle", ".appinstaller", ".com", ".scr", ".pif", ".cpl",
    ".dll", ".sys", ".ocx", ".bat", ".cmd", ".ps1", ".psm1", ".psd1", ".vbs", ".vbe", ".js", ".jse", ".wsf", ".wsh",
    ".hta", ".html", ".htm", ".mht", ".mhtml", ".svg", ".lnk", ".url", ".reg", ".jar", ".application", ".settingcontent-ms",
    ".iso", ".img", ".vhd", ".vhdx", ".xls", ".xlsm", ".xlsb", ".xlam", ".xltm", ".doc", ".docm", ".dotm", ".ppt",
    ".pptm", ".potm", ".ppsm", ".one", ".chm", ".library-ms", ".search-ms", ".py", ".pyw",
}
# The Teams view (and the Meeting view) downloads every file type, as the Teams app does (Joe's call 2026-12-07: "need
# to be able to download all the items sent via teams from cc"). The file still carries Windows' "downloaded from the
# internet" mark (WebView2 writes it), so SmartScreen checks a program before it runs, Office opens documents in
# Protected View and blocks their macros. Only these are refused even there: Windows shortcut / shell files, which do
# something the moment they're opened or shown in a folder and are never a real attachment.
SHELL_FILES = {".lnk", ".url", ".scf", ".settingcontent-ms", ".library-ms", ".search-ms", ".searchconnector-ms",
               ".appref-ms", ".application"}
# Programs and scripts: downloaded in the Teams view, with a note to open one only from someone you know.
PROGRAM_TYPES = {".exe", ".msi", ".msix", ".msixbundle", ".appx", ".appxbundle", ".appinstaller", ".com", ".scr", ".pif",
                 ".cpl", ".dll", ".sys", ".ocx", ".bat", ".cmd", ".ps1", ".psm1", ".psd1", ".vbs", ".vbe", ".js", ".jse",
                 ".wsf", ".wsh", ".hta", ".reg", ".jar", ".chm", ".py", ".pyw", ".msp", ".gadget"}
OKTA_HOSTS = ("sonance.okta.com",)  # Sonance's sign-in (Pulse directly; Microsoft 365 federates to it)
_HOSTNAME_RE = re.compile(r"^(?=.{1,200}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$")


def _host_ok(host) -> bool:
    return isinstance(host, str) and bool(_HOSTNAME_RE.match(host))


def _https_on(url: str, hosts) -> bool:
    """https on 443, no user:pass@, host in hosts."""
    try:
        p = urllib.parse.urlsplit(str(url))
        return (p.scheme == "https" and not p.username and not p.password and p.port in (None, 443)
                and (p.hostname or "").lower() in hosts)
    except ValueError:
        return False


def _extra_hosts(section: str, key: str) -> set[str]:
    extra = (config.section(section, {}) or {}).get(key) or []
    return {str(h).strip().lower() for h in (extra if isinstance(extra, list) else []) if _host_ok(str(h).strip().lower())}


def download_allowed(name: str, any_type: bool = False) -> bool:
    """May a site view save a file of this name? any_type (the Teams view): anything but SHELL_FILES. Otherwise its
    type in DOWNLOAD_TYPES or config.yaml's downloads.extra_types, and never one in NEVER_DOWNLOAD."""
    ext = Path(str(name)).suffix.lower()
    if ext in SHELL_FILES:
        return False
    if any_type:
        return True
    if not ext or ext in NEVER_DOWNLOAD:
        return False
    if ext in DOWNLOAD_TYPES:
        return True
    extra = (config.section("downloads", {}) or {}).get("extra_types") or []
    if not isinstance(extra, list):
        return False
    return ext in {("." + str(e).strip().lower().lstrip(".")) for e in extra if str(e).strip()}


def _downloads_folder() -> Path:
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Explorer\Shell Folders") as k:
            return Path(winreg.QueryValueEx(k, "{374DE290-123F-4565-9164-39C4925E467B}")[0])
    except OSError:
        return Path.home() / "Downloads"


def _no_autofill(settings, core=None):
    """WebView2 must not remember what is typed (form autofill) or offer to save passwords: the vault passphrase,
    Logi passwords and Toolkit fields would otherwise land in the profile in data/webview. CoreWebView2Settings 4+
    (the bundled Microsoft.Web.WebView2.Core has both properties). Anything an older version let it save is
    cleared from the profile once per launch."""
    for name in ("IsGeneralAutofillEnabled", "IsPasswordAutosaveEnabled"):
        try:
            setattr(settings, name, False)
        except Exception as e:
            log.warning("WebView2: couldn't turn off %s (%s)", name, type(e).__name__)
    if core is not None:
        try:
            from Microsoft.Web.WebView2.Core import CoreWebView2BrowsingDataKinds as kinds
            core.Profile.ClearBrowsingDataAsync(kinds.GeneralAutofill | kinds.PasswordAutosave)  # fire and forget
        except Exception as e:
            log.warning("WebView2: couldn't clear saved autofill data (%s)", type(e).__name__)


def _forget_permissions(core, scheduler, name: str):
    """Every permission answer the profile has saved goes back to "ask" when a view starts, so each request reaches
    on_permission. Found 2026-11-24: before 11-04 the views didn't set SavesInProfile off, and the Teams view's
    refusal of the camera and microphone on 11-02 was saved for https://teams.cloud.microsoft; WebView2 then refused
    them by itself, without asking (nothing in the log), and Teams said it couldn't access them even with Join
    meetings in CC on. Fire and forget; the log carries the count only."""
    try:
        from System import Action
        from System.Collections.Generic import IReadOnlyList
        from System.Threading.Tasks import Task
        from Microsoft.Web.WebView2.Core import CoreWebView2PermissionSetting, CoreWebView2PermissionState
        profile = core.Profile

        def got(task):
            if task.IsFaulted or task.IsCanceled:
                log.warning("%s: couldn't read saved permissions", name)
                return
            n = 0
            for item in task.Result:
                if item.PermissionState != CoreWebView2PermissionState.Default:
                    profile.SetPermissionStateAsync(item.PermissionKind, item.PermissionOrigin,
                                                    CoreWebView2PermissionState.Default)
                    n += 1
            if n:
                log.info("%s: forgot %d saved permission answer(s)", name, n)
        profile.GetNonDefaultPermissionSettingsAsync().ContinueWith(
            Action[Task[IReadOnlyList[CoreWebView2PermissionSetting]]](got), scheduler)
    except Exception as e:
        log.warning("%s: couldn't reset saved permissions (%s)", name, type(e).__name__)


class _Site:
    def __init__(self, site, home):
        self.site, self.home = site, home
        self.panel = None        # WinForms Panel: positioned, shown/hidden and clipped (Region) by the view
        self.controller = None   # CoreWebView2Controller inside it
        self.pending_url = None  # a page asked for before the view existed
        self.failed = False
        self.region = None
        self.state = {"ready": False, "loading": False, "host": "", "path": "", "title": "", "can_back": False,
                      "can_forward": False, "outside": None, "note": None, "failed": False}


class SiteView(NativeOverlay):
    """One WebView2 per site of the view (Pulse: Prod / Dev keep their own page), created the first time it's shown.
    update() / handle_action() are called from the server thread; everything that touches WinForms or WebView2 runs
    on the window's UI thread (BeginInvoke). Reports are coalesced: however many arrive, one apply is queued at a time.
    A subclass says which sites it has, where they may go, and where its profile lives."""
    NAME = "site view"
    PROFILE = "webview-site"
    OUT_SCHEMES = ("mailto", "msteams", "com-okta-authenticator")
    OS_SSO = False  # sign in with the Windows account (Microsoft 365 single sign-on, as Edge does)
    DOWNLOAD_ANY = False  # every file type downloads (but SHELL_FILES), not only DOWNLOAD_TYPES: the Teams views
    ACTIONS =("back", "forward", "reload", "home", "open", "navigate")

    def __init__(self, app):
        super().__init__(app)
        self.views: dict[str, _Site] = {}
        self.env = None
        self._env_started = False
        self._env_error = None
        self._scheduler = None
        self._last_out = (None, 0.0)
        self._launches: list[float] = []  # when links last went to the browser / Windows (3 per 10 s)

    # ---- what a subclass decides ----
    def sites(self) -> dict[str, str]:
        raise NotImplementedError

    def allowed(self, url: str) -> bool:
        """May the view show this top-level page?"""
        raise NotImplementedError

    def site_of(self, url: str):
        """The site a navigate action may open this URL in (a page of the site itself, never a sign-in page)."""
        raise NotImplementedError

    def on_permission(self, v, kind, uri: str = "") -> bool:
        """Allow this permission request? (Several downloads in a row only, by default.) uri: the asking page."""
        from Microsoft.Web.WebView2.Core import CoreWebView2PermissionKind
        return kind == CoreWebView2PermissionKind.MultipleAutomaticDownloads

    # ---- from the server thread ----
    def status(self) -> dict:
        with self._lock:
            views = {site: dict(v.state) for site, v in self.views.items()}
        return {"available": self.available(), "sites": self.sites(), "views": views, "error": self._env_error}

    def action(self, site: str, name: str, url: str | None = None):
        if name == "navigate":
            site = self.site_of(url or "")
            if not site:
                raise ValueError(f"only {self.NAME.split()[0]} pages can be opened here")
        if site not in self.sites():
            raise ValueError(f"site must be one of {', '.join(self.sites())}")
        if name not in self.ACTIONS:
            raise ValueError("unknown action")
        self._invoke(lambda: self._do(site, name, url))
        return site

    def handle_action(self, body: dict) -> dict:
        url = body.get("url")
        site = str(body.get("site") or (self.SITES[0] if len(self.SITES) == 1 else ""))
        site = self.action(site, str(body.get("action") or ""), url if isinstance(url, str) and len(url) <= 2000 else None)
        return {"ok": True, "site": site}

    def set_host(self, host: str):
        """Moves the view to the other window (server thread): "side" while Teams is pinned whole to the side window,
        else "main". The page in it carries on (its WebView2 is re-parented, not reloaded)."""
        if host not in self.HOSTS:
            raise ValueError("this view can't live there")
        self._invoke(lambda: self._move_to(host))

    # ---- UI thread ----
    def _move_to(self, host: str):
        if host == self.host:
            return
        if host == "side" and getattr(self.app, "side", None) is None:
            return
        old_host = self.host
        with self._lock:
            # Placed where the page in the new window last asked (its report was kept while the view was elsewhere);
            # hidden until it reports if it never did. The other window's page hasn't gone away: not on the gone list
            # (that made the side window's reports be dropped after Teams moved back and forth, 2026-11-04).
            rep = self._reports.get(host)
            if rep and rep["page"] not in self._gone:
                self.page, self.seq = rep["page"], rep["seq"]
                self.want = {k: rep[k] for k in ("visible", "site", "rect", "cuts")}
            else:
                self.page, self.seq = None, -1
                self.want = {**self.want, "visible": False}
        self.host = host
        if self._form() is None:
            self.host = old_host
            return
        for v in list(self.views.values()):
            old = v.panel
            if old is not None and old.ContainsFocus:
                try:
                    old.FindForm().browser.webview.Focus()
                except Exception:
                    pass
            panel = self._new_panel()
            panel.Resize += lambda *_, v=v: self._fit(v)
            if v.controller is not None:
                v.controller.IsVisible = False
                v.controller.ParentWindow = panel.Handle
            v.panel, v.region = panel, None
            if old is not None:
                old.Dispose()
        log.info("%s: moved to the %s window", self.NAME, host)
        self._apply()

    def _panels(self):
        return [v.panel for v in self.views.values()]

    def _apply(self):
        form = self._form()
        if form is None:
            return
        with self._lock:
            want = dict(self.want)
        show = self._showing(want)
        if show and want["site"] not in self.views:
            self._create(want["site"])
        for site, v in self.views.items():
            on = show and site == want["site"] and v.controller is not None and not v.failed
            if on:
                on = self._place(form, v, want["rect"], want["cuts"])
            self._set_visible(form, v, on)

    def _place(self, form, v, rect, cuts) -> bool:
        from System.Drawing import Rectangle
        geo = self._geometry(form, rect, cuts)
        if geo is None:
            return False
        left, top, width, height, holes = geo
        v.panel.SetBounds(left, top, width, height)
        v.controller.Bounds = Rectangle(0, 0, width, height)
        self._clip(v, width, height, holes)
        return True

    def _set_visible(self, form, v, on):
        if v.panel is None:
            return
        self._show_panel(form, v.panel, on)
        if v.controller is not None:
            v.controller.IsVisible = on  # lets WebView2 throttle a hidden page

    def _create(self, site):
        v = _Site(site, self.sites()[site])
        v.panel = self._new_panel()
        v.panel.Resize += lambda *_: self._fit(v)
        with self._lock:
            self.views[site] = v
        self._start_env()
        if self.env is not None:
            self._create_controller(v)

    def _fit(self, v):
        if v.controller is not None:
            from System.Drawing import Rectangle
            v.controller.Bounds = Rectangle(0, 0, v.panel.Width, v.panel.Height)

    def _start_env(self):
        if self._env_started:
            return
        self._env_started = True
        from System import Action
        from System.Threading.Tasks import Task, TaskScheduler
        from Microsoft.Web.WebView2.Core import CoreWebView2Environment, CoreWebView2EnvironmentOptions
        folder = config.DATA_DIR / self.PROFILE  # its own profile: the site's cookies never mix with Command Center's
        folder.mkdir(exist_ok=True)
        opts = CoreWebView2EnvironmentOptions()
        opts.AdditionalBrowserArguments = ""  # no remote debugging or other switches (the env vars were removed too)
        opts.AreBrowserExtensionsEnabled = False
        opts.AllowSingleSignOnUsingOSPrimaryAccount = self.OS_SSO
        opts.ExclusiveUserDataFolderAccess = True
        scheduler = TaskScheduler.FromCurrentSynchronizationContext()

        def ready(task):
            if task.IsFaulted or task.IsCanceled:
                self._env_error = f"The {self.NAME} couldn't start (WebView2)."
                log.warning("%s: WebView2 environment failed (%s)", self.NAME,
                            type(task.Exception).__name__ if task.Exception else "canceled")
                return
            self.env = task.Result
            for v in list(self.views.values()):
                if v.controller is None:
                    self._create_controller(v)
        self._scheduler = scheduler
        CoreWebView2Environment.CreateAsync(None, str(folder), opts).ContinueWith(
            Action[Task[CoreWebView2Environment]](ready), scheduler)

    def _create_controller(self, v):
        from System import Action
        from System.Threading.Tasks import Task
        from Microsoft.Web.WebView2.Core import CoreWebView2Controller

        def ready(task):
            if task.IsFaulted or task.IsCanceled:
                v.failed = True
                v.state.update(failed=True, note=f"The {self.NAME} couldn't start.")
                log.warning("%s: controller for %s failed", self.NAME, v.site)
                return
            self._setup(v, task.Result)
        self.env.CreateCoreWebView2ControllerAsync(v.panel.Handle).ContinueWith(
            Action[Task[CoreWebView2Controller]](ready), self._scheduler)

    def _setup(self, v, controller):
        from System.Drawing import Color
        v.controller = controller
        controller.IsVisible = False
        controller.DefaultBackgroundColor = Color.FromArgb(255, 5, 7, 13)
        self._fit(v)
        core = controller.CoreWebView2
        st = core.Settings
        st.AreDevToolsEnabled = False
        st.AreHostObjectsAllowed = False
        st.IsWebMessageEnabled = False       # nothing on the site can post to this app
        st.IsStatusBarEnabled = False
        st.IsSwipeNavigationEnabled = False
        st.AreDefaultContextMenusEnabled = True  # copy / paste; "Inspect" isn't there with devtools off
        st.AreBrowserAcceleratorKeysEnabled = True  # F5, Ctrl+F, Alt+Left; Ctrl+K, Ctrl+Shift+P and F11 are passed on
        _no_autofill(st, core)  # sign-in fields aren't remembered either
        _forget_permissions(core, self._scheduler, self.NAME)  # every request asks on_permission (nothing remembered)
        try:
            core.Profile.DefaultDownloadFolderPath = str(_downloads_folder())
        except Exception as e:
            log.warning("%s: couldn't set the download folder (%s)", self.NAME, type(e).__name__)
        core.NavigationStarting += lambda s, a: self._on_nav(v, a)
        core.FrameNavigationStarting += lambda s, a: self._on_frame_nav(v, a)
        core.NewWindowRequested += lambda s, a: self._on_new_window(v, a)
        core.LaunchingExternalUriScheme += lambda s, a: self._on_scheme(v, a)
        core.DownloadStarting += lambda s, a: self._on_download(v, a)
        core.PermissionRequested += lambda s, a: self._on_permission(v, a)
        core.ScreenCaptureStarting += lambda s, a: self._on_screen(v, a)
        core.SaveAsUIShowing += lambda s, a: setattr(a, "Cancel", True)  # Ctrl+S: no "save page" anywhere
        core.SourceChanged += lambda s, a: self._track(v)
        core.HistoryChanged += lambda s, a: self._track(v)
        core.DocumentTitleChanged += lambda s, a: self._track(v)
        core.NavigationCompleted += lambda s, a: self._track(v, loading=False)
        core.ProcessFailed += lambda s, a: self._on_failed(v, a)
        controller.AcceleratorKeyPressed += lambda s, a: self._on_key(a)
        url, v.pending_url = v.pending_url or v.home, None
        v.state["ready"] = True
        core.Navigate(url)
        self._apply()

    # ---- events from the page (UI thread) ----
    @staticmethod
    def _note(v, text):
        v.state.update(note=text, note_at=time.time())  # the tab shows it for a short while

    def _track(self, v, loading=None):
        core = v.controller.CoreWebView2 if v.controller else None
        if core is None:
            return
        p = urllib.parse.urlsplit(str(core.Source))
        v.state.update(host=(p.hostname or "")[:100], path=(p.path or "/")[:200], title=str(core.DocumentTitle or "")[:200],
                       can_back=bool(core.CanGoBack), can_forward=bool(core.CanGoForward))
        if loading is not None:
            v.state["loading"] = loading

    def _on_nav(self, v, args):
        uri = str(args.Uri)
        if self.allowed(uri) or uri == "about:blank":
            v.state.update(loading=True, note=None)
            return
        args.Cancel = True
        self._outside(v, uri, user=bool(args.IsUserInitiated))

    def _on_frame_nav(self, v, args):
        uri = str(args.Uri)
        scheme = uri.split(":", 1)[0].lower()
        if scheme in ("https", "http", "about", "data", "blob"):
            return  # frames are the site's own business (its CSP); only top-level pages are limited
        args.Cancel = True
        if scheme in self.OUT_SCHEMES:
            self._outside(v, uri, user=bool(args.IsUserInitiated))

    def _on_new_window(self, v, args):
        args.Handled = True  # never a second window: links that want one open in the default browser
        self._outside(v, str(args.Uri), new_window=True, user=bool(args.IsUserInitiated))

    def _on_scheme(self, v, args):
        args.Cancel = True  # no WebView2 prompt; _outside decides (and NavigationStarting may already have)
        self._outside(v, str(args.Uri), user=bool(args.IsUserInitiated))

    def _outside(self, v, uri, new_window=False, user=True):
        """A link the view doesn't show: web pages open in the default browser, mail / Teams / Okta Verify links in
        their apps, anything else is dropped. Only for a click (WebView2's IsUserInitiated), so a script on an allowed
        page can't open tabs or launch apps by itself; the one exception is Okta FastPass, which the Okta sign-in page
        launches from script after its own button. At most 3 a 10 s, and the same link once a second (two events can
        report the same one)."""
        if len(uri) > 4000 or any(ord(c) < 32 or c == '"' for c in uri):
            log.warning("%s: dropped an odd link", self.NAME)
            return
        scheme = uri.split(":", 1)[0].lower()
        now = time.monotonic()
        last = self._last_out
        if last[0] == uri and now - last[1] < 1:
            return
        self._last_out = (uri, now)
        what = (urllib.parse.urlsplit(uri).hostname or "")[:100] if scheme in ("https", "http") else f"{scheme[:20]}:"
        source = str(v.controller.CoreWebView2.Source) if v.controller else ""
        fastpass = scheme == "com-okta-authenticator" and (urllib.parse.urlsplit(source).hostname or "").lower() in OKTA_HOSTS
        if not user and not fastpass:
            self._note(v, f"Blocked {what}: the page opened it by itself (click a link to open it)")
            log.warning("%s: blocked %s opened without a click", self.NAME, what)
            return
        if scheme not in ("https", "http") and scheme not in self.OUT_SCHEMES:
            log.warning("%s: blocked a %s: link", self.NAME, scheme[:20])
            return
        self._launches = [t for t in self._launches if now - t < 10]
        if len(self._launches) >= 3:
            self._note(v, f"Blocked {what}: too many links opened at once")
            log.warning("%s: blocked %s (more than 3 links in 10 s)", self.NAME, what)
            return
        self._launches.append(now)
        if scheme in ("https", "http"):
            v.state["outside"] = {"host": what, "at": time.time()}
            log.info("%s: opened %s in the browser%s", self.NAME, what, " (new window)" if new_window else "")
            threading.Thread(target=webbrowser.open, args=(uri,), daemon=True).start()
        else:
            log.info("%s: handed a %s: link to Windows", self.NAME, scheme)
            threading.Thread(target=os.startfile, args=(uri,), daemon=True).start()

    def _on_download(self, v, args):
        name = Path(str(args.ResultFilePath)).name
        if not download_allowed(name, self.DOWNLOAD_ANY):
            args.Cancel = True
            ext = Path(name).suffix.lower()
            if ext in SHELL_FILES:
                why = "Windows shortcut files don't download here."
            elif ext in NEVER_DOWNLOAD:
                why = "programs, scripts and macro files don't download here. Use Open in browser if you need it."
            else:
                why = "this file type isn't on the download list (config.yaml downloads.extra_types adds one)."
            self._note(v, f"Download blocked ({ext[:10] or 'no type'}): {why}")
            log.warning("%s: blocked a %s download", self.NAME, Path(name).suffix[:10] or "typeless")
            return
        folder = _downloads_folder()
        target = Path(str(args.ResultFilePath))
        if target.parent != folder:  # WebView2 picks a free name in the profile's download folder (set to Downloads)
            stem, ext, n = Path(name).stem, Path(name).suffix, 1
            target = folder / name
            while target.exists():
                target, n = folder / f"{stem} ({n}){ext}", n + 1
            args.ResultFilePath = str(target)
        if target.suffix.lower() in PROGRAM_TYPES:
            # Windows / SmartScreen may hold a program until it's kept in the download panel (as in Edge)
            self._note(v, f"Downloading {target.name} to Downloads. It's a program: if the download panel asks, "
                          "choose Keep only if you know who sent it and expected it")
        else:
            self._note(v, f"Downloading {target.name} to Downloads")
        log.info("%s: download to Downloads (%s)", self.NAME, target.suffix)
        # A big file takes a while: say when it's there (or why it stopped). WebView2's own download flyout shows the
        # progress meanwhile.
        try:
            op = args.DownloadOperation
            op.StateChanged += lambda s, a, op=op, file=target.name: self._download_state(v, op, file)
        except Exception as e:
            log.warning("%s: couldn't follow a download (%s)", self.NAME, type(e).__name__)

    def _download_state(self, v, op, file: str):
        state = str(op.State)
        if state == "Completed":
            program = Path(file).suffix.lower() in PROGRAM_TYPES
            self._note(v, f"Downloaded {file} to Downloads" + (
                ": it's a program or script, so open it only if you know who sent it and expected it" if program else ""))
            log.info("%s: download finished (%s)", self.NAME, Path(file).suffix)
        elif state == "Interrupted":
            reason = re.sub(r"(?<!^)(?=[A-Z])", " ", str(op.InterruptReason)).lower()[:60]
            self._note(v, f"Download of {file} stopped ({reason})")
            log.warning("%s: download stopped (%s, %s)", self.NAME, Path(file).suffix, str(op.InterruptReason)[:40])

    def _on_permission(self, v, args):
        from Microsoft.Web.WebView2.Core import CoreWebView2PermissionState
        allow = self.on_permission(v, args.PermissionKind, str(args.Uri))
        args.SavesInProfile = False  # asked again each time: a switch turned off takes effect at once
        args.State = CoreWebView2PermissionState.Allow if allow else CoreWebView2PermissionState.Deny
        if not allow:
            log.info("%s: refused a %s permission request", self.NAME, str(args.PermissionKind)[:30])

    def _on_screen(self, v, args):
        """A page asks to capture the screen (getDisplayMedia): refused, except where a view allows it (MeetingView)."""
        args.Cancel = True

    def _on_failed(self, v, args):
        kind = str(args.ProcessFailedKind)
        log.warning("%s: %s process failed (%s)", self.NAME, v.site, kind)
        if "BrowserProcessExited" in kind:
            v.failed = True
            v.state.update(failed=True, note=f"The {self.NAME} stopped. Reload to start it again.")
            self._apply()
        else:
            self._note(v, "The page stopped responding. Reload it.")

    def _on_key(self, args):
        from Microsoft.Web.WebView2.Core import CoreWebView2KeyEventKind
        if args.KeyEventKind not in (CoreWebView2KeyEventKind.KeyDown, CoreWebView2KeyEventKind.SystemKeyDown):
            return
        down = lambda vk: bool(ctypes.windll.user32.GetKeyState(vk) & 0x8000)  # noqa: E731
        ctrl, shift, alt = down(0x11), down(0x10), down(0x12)
        key = int(args.VirtualKey)
        if key == 0x4B and ctrl and not shift and not alt:  # Ctrl+K: Command Center's palette
            args.Handled = True
            self._focus_dashboard()
            # run_js waits for the UI thread (this one), so it runs from another thread
            threading.Thread(target=self.app.window.run_js, args=("document.getElementById('search-btn')?.click()",),
                             daemon=True).start()
        elif key == 0x50 and ctrl and shift and not alt:  # Ctrl+Shift+P: Privacy mode (hide personal now)
            args.Handled = True
            threading.Thread(target=self.app.privacy_key, daemon=True).start()
        elif key == 0x7A:  # F11: full screen, as in the dashboard
            args.Handled = True
            threading.Thread(target=self.app.toggle_fullscreen, daemon=True).start()

    # ---- actions from the tab's buttons (UI thread) ----
    def _open_target(self, site, src) -> str:
        """What Open in browser opens: the current page when it's on the site itself, else its home (never a
        sign-in page's one-time link)."""
        return src if self.site_of(src) == site else self.sites()[site]

    def _do(self, site, name, url):
        v = self.views.get(site)
        if name == "open":
            src = str(v.controller.CoreWebView2.Source) if v and v.controller else ""
            threading.Thread(target=webbrowser.open, args=(self._open_target(site, src),), daemon=True).start()
            return
        if v is None or v.controller is None:
            if name == "navigate":
                if v is None:
                    self._pending_for(site, url)
                else:
                    v.pending_url = url
            return
        if v.failed and name in ("reload", "home", "navigate"):
            self._restart(v, url if name == "navigate" else None)
            return
        core = v.controller.CoreWebView2
        if name == "back" and core.CanGoBack:
            core.GoBack()
        elif name == "forward" and core.CanGoForward:
            core.GoForward()
        elif name == "reload":
            core.Reload()
        elif name == "home":
            core.Navigate(v.home)
        elif name == "navigate":
            core.Navigate(self._in_page(str(core.Source), url))

    def _in_page(self, src, url):
        """Where a navigate really goes, given the page shown (src): the url itself, unless a view can reach it inside
        the page it already has (TeamsView)."""
        return url

    def _pending_for(self, site, url):
        """A page opened before that site's view exists: remembered, and opened when the view starts."""
        self._create(site)
        self.views[site].pending_url = url

    def _restart(self, v, url=None):
        try:
            v.controller.Close()
        except Exception:
            pass
        v.controller, v.failed = None, False
        v.pending_url = url
        v.state.update(failed=False, note=None, ready=False)
        if self.env is not None:
            self._create_controller(v)


# ---- Pulse (WORK Pulse tab) ------------------------------------------------------------------------

PULSE_DEFAULTS = {"prod": "https://pulse.sonance.com", "dev": "https://dev.pulse.sonance.com"}
# Where the sign-in really goes (checked 2026-10: both sites 302 to Okta, and Okta's IdP discovery for sonance.com
# answers type OKTA, so no Microsoft hop). More can be added with pulse.view_sso_hosts in config.yaml.
PULSE_SSO_HOSTS = OKTA_HOSTS


def pulse_sites() -> dict[str, str]:
    """{"prod": "https://pulse.sonance.com/", "dev": "https://dev.pulse.sonance.com/"} (pulse.url / pulse.dev_url)."""
    s = config.section("pulse", {}) or {}
    out = {}
    for site, key in (("prod", "url"), ("dev", "dev_url")):
        url = str(s.get(key) or PULSE_DEFAULTS[site]).strip().rstrip("/")
        p = urllib.parse.urlsplit(url)
        if p.scheme != "https" or not _host_ok((p.hostname or "").lower()) or p.port or p.username or p.path:
            url = PULSE_DEFAULTS[site]
        out[site] = url + "/"
    return out


def pulse_hosts() -> set[str]:
    hosts = {urllib.parse.urlsplit(u).hostname for u in pulse_sites().values()} | set(PULSE_SSO_HOSTS)
    return hosts | _extra_hosts("pulse", "view_sso_hosts")


def pulse_allowed(url: str) -> bool:
    """May the Pulse view show this page? https on 443, a Pulse site or a sign-in host, no user:pass@."""
    return _https_on(url, pulse_hosts())


def pulse_site_of(url: str):
    """"prod" / "dev" for a page on one of the Pulse sites themselves (not the sign-in hosts), else None."""
    if not pulse_allowed(url):
        return None
    host = urllib.parse.urlsplit(str(url)).hostname.lower()
    return next((site for site, home in pulse_sites().items() if urllib.parse.urlsplit(home).hostname == host), None)


class PulseView(SiteView):
    """pulse.sonance.com (Prod) and dev.pulse.sonance.com (Dev), each keeping its own page; profile data/webview-pulse."""
    NAME = "Pulse view"
    PROFILE = "webview-pulse"
    SITES = tuple(PULSE_DEFAULTS)
    HOSTS = ("main", "side")  # the side window shows it while Pulse is pinned there (desktop.side_pulse; 2026-12-10)

    def sites(self):
        return pulse_sites()

    def allowed(self, url):
        return pulse_allowed(url)

    def site_of(self, url):
        return pulse_site_of(url)


# ---- Teams on the web (COMMS Teams tab) ----------------------------------------------------------------

TEAMS_HOME = "https://teams.microsoft.com/v2/"
TEAMS_WEB_CHAT = "https://teams.microsoft.com/_#/l/"  # what teams_web_link builds
TEAMS_APP_HOSTS = {"teams.cloud.microsoft", "teams.microsoft.com"}
TEAMS_APP_PATHS = {"/", "/v2", "/v2/"}  # the Teams app page itself (not the launcher, not a sign-in hop)
# Where Teams on the web and its sign-in really go (checked 2026-10 without signing in: teams.microsoft.com/v2 sends
# the browser to login.microsoftonline.com; Microsoft's realm lookup for sonance.com answers "Federated" with
# sonance.okta.com (WS-Fed) as the sign-in page, which posts back to login.microsoftonline.com). login.microsoft.com
# and teams.cloud.microsoft are Microsoft's newer names for the same services. More: teams.view_hosts in config.yaml.
TEAMS_HOSTS = ("teams.microsoft.com", "teams.cloud.microsoft", "login.microsoftonline.com", "login.microsoft.com") + OKTA_HOSTS
_THREAD_ID = re.compile(r"19:[A-Za-z0-9_.:@-]{1,200}")
_GUID = re.compile(r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}")
_DIGITS = re.compile(r"\d{1,20}")
_CONTEXTS = {'{"contextType":"chat"}'}
_DEEP = re.compile(r"(?:msteams:|https://teams\.microsoft\.com)/l/(chat|message)/([^/?#\s]{1,300})/([^/?#\s]{1,30})(?:\?([^#\s]{0,600}))?")


def teams_web_link(link: str) -> str | None:
    """A Teams deep link from the background reader (msteams:/l/chat/<thread>/0?tenantId=..., or /l/message/<thread>/
    <message>?...) as the page Teams on the web opens for it (what its own "use the web app" launcher goes to):
    https://teams.microsoft.com/_#/l/chat/<thread>/0?tenantId=... Every part is checked and the link rebuilt; None
    when anything doesn't fit."""
    m = _DEEP.fullmatch(link or "") if isinstance(link, str) else None
    if not m:
        return None
    kind, thread, item, query = m.group(1), urllib.parse.unquote(m.group(2)), m.group(3), m.group(4) or ""
    if not _THREAD_ID.fullmatch(thread) or (kind == "chat" and item != "0") or (kind == "message" and not _DIGITS.fullmatch(item)):
        return None
    out = []
    for k, v in urllib.parse.parse_qsl(query, keep_blank_values=False):
        if k == "tenantId" and _GUID.fullmatch(v):
            out.append((k, v))
        elif k == "parentMessageId" and kind == "message" and _DIGITS.fullmatch(v):
            out.append((k, v))
        elif k == "context" and kind == "message" and v in _CONTEXTS:
            out.append((k, v))
        else:
            return None
    q = urllib.parse.urlencode(out, quote_via=urllib.parse.quote)
    return f"https://teams.microsoft.com/_#/l/{kind}/{urllib.parse.quote(thread, safe=':@')}/{item}" + (f"?{q}" if q else "")


_MEET = re.compile(r"https://teams\.microsoft\.com/meet/(\d{6,20})(?:\?p=([A-Za-z0-9]{1,40}))?")
_MEETUP = re.compile(r"https://teams\.microsoft\.com/l/meetup-join/([^/?#\s]{1,300})/(\d{1,20})(?:\?([^#\s]{0,1500}))?")


def teams_meeting_link(link: str) -> str | None:
    """A Teams meeting's join link (from an Outlook invite) as the page Teams on the web joins it from, rebuilt from
    checked parts: /meet/<number>?p=<passcode> as it is (Teams' own page then offers "Continue on this browser");
    /l/meetup-join/<thread>/<id>?context={Tid, Oid} as https://teams.microsoft.com/_#/l/meetup-join/... (straight to
    the meeting, as teams_web_link does for chats). None when anything doesn't fit."""
    if not isinstance(link, str):
        return None
    m = _MEET.fullmatch(link)
    if m:
        return f"https://teams.microsoft.com/meet/{m.group(1)}" + (f"?p={m.group(2)}" if m.group(2) else "")
    m = _MEETUP.fullmatch(link)
    if not m:
        return None
    thread, item, query = urllib.parse.unquote(m.group(1)), m.group(2), m.group(3) or ""
    if not _THREAD_ID.fullmatch(thread):
        return None
    ctx = {}
    for k, v in urllib.parse.parse_qsl(query, keep_blank_values=False):
        if k != "context":
            return None
        try:
            data = json.loads(v)
        except ValueError:
            return None
        if not isinstance(data, dict) or not all(isinstance(data.get(x), str) and _GUID.fullmatch(data[x]) for x in ("Tid", "Oid")):
            return None
        ctx = {"Tid": data["Tid"], "Oid": data["Oid"]}
    q = f"?context={urllib.parse.quote(json.dumps(ctx, separators=(',', ':')))}" if ctx else ""
    return f"https://teams.microsoft.com/_#/l/meetup-join/{urllib.parse.quote(thread, safe=':@')}/{item}{q}"


def calls_on() -> bool:
    """"Join meetings in CC" (Tools ▾; kv teams:calls, off unless turned on): the Teams view may use the microphone
    and camera for Teams' own pages, and Join opens meetings there."""
    from . import db
    return db.kv_get("teams:calls") is True


def teams_hosts() -> set[str]:
    return set(TEAMS_HOSTS) | _extra_hosts("teams", "view_hosts")


class TeamsView(SiteView):
    """Teams on the web (teams.microsoft.com/v2) in the Teams tab, for reading and answering whole chats. Its own
    profile, data/webview-teams: not the background reader's Edge profile (data/browser/teams), which keeps working
    on its own. Calls and meetings: in the Teams app, unless "Join meetings in CC" is on (calls_on): then the camera
    and microphone are allowed for Teams' own pages, each time asked (never remembered), and Lock ends a call there."""
    _call_granted = False  # the camera or microphone was allowed since the last lock
    NAME = "Teams view"
    PROFILE = "webview-teams"
    DOWNLOAD_ANY = True  # everything sent in Teams downloads, as in the Teams app (SHELL_FILES aside)
    SITES = ("web",)
    HOSTS = ("main", "side")  # the side window shows it while Teams is pinned whole there (desktop.side_teams)
    # Joe's call (2026-10-27). Without it, Teams on the web asks for a sign-in pop-up when its session lapses, and the
    # view never opens a second window (it went to the browser, where it can't hand the sign-in back): "Sign in" did
    # nothing. With it, Teams signs in silently with the Windows work account, as in Edge (tested in a stand-in
    # WebView2: off = Microsoft's sign-in page, on = straight into Teams). Pages are still limited to teams_hosts().
    OS_SSO = True

    def sites(self):
        return {"web": TEAMS_HOME}

    def allowed(self, url):
        return _https_on(url, teams_hosts())

    def site_of(self, url):
        return "web" if _https_on(url, {"teams.microsoft.com", "teams.cloud.microsoft"}) else None

    def _in_page(self, src, url):
        """A chat while Teams is already up: only the #/l/... part changes, a same-document navigation that Teams'
        router follows (no reload; tested 2026-10-27 in a stand-in view: the chat shows in ~1 s, while the deep link
        reloads Teams through its launcher). Anything else (sign-in page, still on the old host) takes the deep link."""
        if not url.startswith(TEAMS_WEB_CHAT):
            return url
        p = urllib.parse.urlsplit(src)
        if p.scheme != "https" or p.port not in (None, 443) or p.username or p.password \
                or (p.hostname or "").lower() not in TEAMS_APP_HOSTS or p.path not in TEAMS_APP_PATHS:
            return url
        # the page's own address up to the "#" (same document), then the deep link's "/l/..." part
        return urllib.parse.urlunsplit(("https", p.hostname.lower(), p.path, p.query, url.split("#", 1)[1]))

    def on_permission(self, v, kind, uri: str = ""):
        from Microsoft.Web.WebView2.Core import CoreWebView2PermissionKind as K
        if kind in (K.Camera, K.Microphone):
            p = urllib.parse.urlsplit(uri or "")
            if calls_on() and p.scheme == "https" and (p.hostname or "").lower() in TEAMS_APP_HOSTS and not self.app.lock_showing:
                self._call_granted = True
                log.info("Teams view: allowed the %s for a meeting", "camera" if kind == K.Camera else "microphone")
                return True
            self._note(v, "Calls and meetings: turn on Tools ▾ > Join meetings in CC, or use the Teams app")
            v.state["call_hint_at"] = time.time()
        return super().on_permission(v, kind, uri)

    def _apply(self):
        super()._apply()
        # Locked: a meeting in the view ends (back to Teams' home page), so the camera and microphone are never left
        # on behind the lock screen.
        if self._call_granted and (not self.app.unlocked or self.app.lock_showing):
            self._call_granted = False
            for v in self.views.values():
                if v.controller is not None:
                    v.controller.CoreWebView2.Navigate(TEAMS_HOME)
            log.info("Teams view: locked, so a meeting there was ended")

    def handle_action(self, body: dict) -> dict:
        name = str(body.get("action") or "")
        if name == "app":  # the Teams app itself, on the same chat when one is given
            link = body.get("link")
            web = teams_web_link(link) if link else None
            if link and not web:
                raise ValueError("not a Teams chat link")
            # rebuilt from the checked parts: msteams:/l/chat/<thread>/0?tenantId=...
            target = "msteams:" + web[len("https://teams.microsoft.com/_#"):] if web else "msteams:"
            threading.Thread(target=os.startfile, args=(target,), daemon=True).start()
            return {"ok": True}
        if name == "meeting":  # Join on a meeting (Join meetings in CC is on): the meeting in the view
            if not calls_on():
                raise ValueError("Join meetings in CC is off")
            web = teams_meeting_link(body.get("link"))
            if not web:
                raise ValueError("not a Teams meeting link")
            self.action("web", "navigate", web)
            return {"ok": True, "site": "web"}
        if name == "chat":  # a chat / message from the Recent list, opened in the view
            web = teams_web_link(body.get("link"))
            if not web:
                raise ValueError("not a Teams chat link")
            self.action("web", "navigate", web)
            return {"ok": True, "site": "web"}
        return super().handle_action({**body, "site": "web"})


class MeetingView(TeamsView):
    """The Meeting tab (Joe's call 2026-11-17): Teams meetings joined inside Command Center, with the camera,
    microphone and screen sharing, in a view of their own so the Teams tab's chats stay free during a call. Its own
    profile (data/webview-meeting), signed in with the Windows work account like the Teams view (OS_SSO).
    - It stays blank (about:blank) until Join: only a checked Teams meeting link (teams_meeting_link) opens in it.
    - Camera and microphone: allowed only while a meeting is open here, only for a page on Teams' own hosts
      (https, TEAMS_APP_HOSTS), never while locked; asked each time, never remembered (SavesInProfile off).
    - Screen sharing: the same rules for the page shown; the browser only starts it from a click in the page (Teams'
      Share button), and Windows / WebView2 then asks which screen or window.
    - Leave, Lock, Restart and Quit end the meeting (the view goes back to blank), so nothing is left on."""
    NAME = "Meeting view"
    PROFILE = "webview-meeting"
    SITES = ("web",)
    HOSTS = ("main",)
    BLANK = "about:blank"

    def __init__(self, app):
        super().__init__(app)
        self.meeting = None  # {"link": the checked page, "app": the link for the Teams app, "at": when joined}

    def sites(self):
        return {"web": self.BLANK}

    def site_of(self, url):
        return "web" if _https_on(url, TEAMS_APP_HOSTS) else None

    def _in_page(self, src, url):
        return url  # a meeting always loads its own page (never a same-document hop from another meeting)

    def _call_ok(self, uri: str) -> bool:
        p = urllib.parse.urlsplit(uri or "")
        return (self.meeting is not None and p.scheme == "https" and p.port in (None, 443) and not p.username
                and not p.password and (p.hostname or "").lower() in TEAMS_APP_HOSTS
                and self.app.unlocked and not self.app.lock_showing)

    def on_permission(self, v, kind, uri: str = ""):
        from Microsoft.Web.WebView2.Core import CoreWebView2PermissionKind as K
        if kind in (K.Camera, K.Microphone):
            if self._call_ok(uri):
                log.info("Meeting view: allowed the %s", "camera" if kind == K.Camera else "microphone")
                return True
            log.info("Meeting view: refused the %s (%s)", "camera" if kind == K.Camera else "microphone",
                     "no meeting open" if self.meeting is None else "locked" if not self.app.unlocked or self.app.lock_showing
                     else "not a Teams page")
            return False
        return SiteView.on_permission(self, v, kind, uri)

    def _on_screen(self, v, args):
        src = str(v.controller.CoreWebView2.Source) if v.controller else ""
        if self._call_ok(src):
            log.info("Meeting view: screen sharing started (Teams' Share)")
            return
        args.Cancel = True
        log.info("Meeting view: refused a screen capture request")

    def status(self) -> dict:
        out = super().status()
        m = self.meeting
        out["meeting"] = {"at": m["at"]} if m else None
        return out

    def _apply(self):
        SiteView._apply(self)
        if self.meeting is not None and (not self.app.unlocked or self.app.lock_showing):
            self._leave("locked")

    def _leave(self, why: str):
        """UI thread: the meeting ends here (the page goes to blank, which hangs up)."""
        was = self.meeting is not None
        self.meeting = None
        for v in self.views.values():
            if v.controller is not None:
                v.controller.CoreWebView2.Navigate(self.BLANK)
        if was:
            log.info("Meeting view: meeting ended (%s)", why)

    def leave(self, why: str = "left"):
        self._invoke(lambda: self._leave(why))

    def handle_action(self, body: dict) -> dict:
        name = str(body.get("action") or "")
        if name == "meeting":
            web = teams_meeting_link(body.get("link"))
            if not web:
                raise ValueError("not a Teams meeting link")
            if not self.app.unlocked or self.app.lock_showing:
                raise ValueError("Console is locked")
            app = web.replace("https://teams.microsoft.com/_#/l/", "https://teams.microsoft.com/l/", 1)
            self.meeting = {"link": web, "app": app, "at": time.time()}
            self.action("web", "navigate", web)
            log.info("Meeting view: joining a meeting")
            return {"ok": True, "site": "web"}
        if name == "leave":
            self.leave()
            return {"ok": True}
        if name == "app":  # carry on in the Teams app: left here first, so there's only one of you in the call
            m = self.meeting
            if not m:
                raise ValueError("no meeting open here")
            self.leave("moved to the Teams app")
            threading.Thread(target=webbrowser.open, args=(m["app"],), daemon=True).start()
            return {"ok": True}
        if name == "reload":
            return SiteView.handle_action(self, {"action": "reload", "site": "web"})
        raise ValueError("unknown action")
