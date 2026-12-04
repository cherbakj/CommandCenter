"""The work apps' own icons (Joe's call 2026-12-03: "add images that represent the various work applications for the
docks"; picked "their own icons"), for the rail's tab buttons and the dock bars.

Each icon is read from the program installed on this PC, never downloaded:
  vscode         Code.exe of the installed desktop VS Code (vscode._desktop_install)
  ssms           Ssms.exe (ssmsdock.ssms_path)
  outlook        OUTLOOK.EXE (Windows' App Paths entry, else Office's usual folders)
  screenconnect  the icon of a docked session window (the client's files carry no ScreenConnect icon), read when one
                 docks (screenconnectdock calls from_window) and kept
  teams          ms-teams.exe, from a running Teams of this user (its package folder can't be listed), kept once read
  pulse          Pulse's own icon.png from the Pulse repo (read only)
Only these fixed names and places; the icon is read with Windows' icon resource API (the file is never run), drawn at
64 px and stored as PNG in data/appicons (private folder), read again when the program's file changes (an update).
GET /api/appicons/<name>.png serves it; a name that can't be found is 404 and the page keeps its line icon. No
personal data: pictures of programs only. Logs carry the name and error type.
"""
from __future__ import annotations

import ctypes
import io
import json
import logging
import os
import threading
from ctypes import wintypes
from pathlib import Path

from fastapi import APIRouter, HTTPException
from fastapi.responses import Response

from . import config

log = logging.getLogger(__name__)
router = APIRouter()

NAMES = ("vscode", "ssms", "outlook", "screenconnect", "teams", "pulse")
SIZE = 64
PULSE_ICON = Path(r"C:\Sonance\internal\Pulse\pulse-nextjs\app\icon.png")
_lock = threading.Lock()


def _folder() -> Path:
    d = config.DATA_DIR / "appicons"
    d.mkdir(parents=True, exist_ok=True)
    return d


# ---- where each program is ---------------------------------------------------------------------------------------

def _vscode() -> Path | None:
    from . import vscode
    root = vscode._desktop_install()
    return root / "Code.exe" if root else None


def _ssms() -> Path | None:
    from . import ssmsdock
    p = ssmsdock.ssms_path()
    return p if p.is_file() else None


def _outlook() -> Path | None:
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\OUTLOOK.EXE") as k:
            p = Path(winreg.QueryValue(k, None).strip('"'))
            if p.is_file() and p.name.lower() == "outlook.exe":
                return p
    except OSError:
        pass
    for base in (os.environ.get("ProgramFiles", ""), os.environ.get("ProgramFiles(x86)", "")):
        p = Path(base) / "Microsoft Office" / "root" / "Office16" / "OUTLOOK.EXE"
        if base and p.is_file():
            return p
    return None


def _teams() -> Path | None:
    """A running ms-teams.exe of this user, if it's under Windows' app packages as MSTeams_."""
    import win32process
    from . import security
    from .ssmsdock import _image
    try:
        for pid in win32process.EnumProcesses():
            if not pid:
                continue
            try:
                image = _image(pid)
            except Exception:
                continue
            if image and os.path.basename(image).lower() == "ms-teams.exe" and security.pid_is_current_user(pid):
                p = Path(image)
                if p.parent.name.lower().startswith("msteams_") and p.parent.parent.name.lower() == "windowsapps":
                    return p
    except Exception as e:
        log.info("App icon teams: no running Teams (%s)", type(e).__name__)
    return None


SOURCES = {"vscode": _vscode, "ssms": _ssms, "outlook": _outlook, "teams": _teams}


# ---- reading an icon from a program -------------------------------------------------------------------------------

class _BITMAPINFOHEADER(ctypes.Structure):
    _fields_ = [("biSize", wintypes.DWORD), ("biWidth", wintypes.LONG), ("biHeight", wintypes.LONG),
                ("biPlanes", wintypes.WORD), ("biBitCount", wintypes.WORD), ("biCompression", wintypes.DWORD),
                ("biSizeImage", wintypes.DWORD), ("biXPelsPerMeter", wintypes.LONG), ("biYPelsPerMeter", wintypes.LONG),
                ("biClrUsed", wintypes.DWORD), ("biClrImportant", wintypes.DWORD)]


class _ICONINFO(ctypes.Structure):
    _fields_ = [("fIcon", wintypes.BOOL), ("xHotspot", wintypes.DWORD), ("yHotspot", wintypes.DWORD),
                ("hbmMask", wintypes.HBITMAP), ("hbmColor", wintypes.HBITMAP)]


def _api():
    user32, gdi32 = ctypes.windll.user32, ctypes.windll.gdi32
    user32.PrivateExtractIconsW.argtypes = [wintypes.LPCWSTR, ctypes.c_int, ctypes.c_int, ctypes.c_int,
                                            ctypes.POINTER(wintypes.HICON), ctypes.POINTER(wintypes.UINT), wintypes.UINT, wintypes.UINT]
    user32.GetIconInfo.argtypes = [wintypes.HICON, ctypes.POINTER(_ICONINFO)]
    user32.DestroyIcon.argtypes = [wintypes.HICON]
    gdi32.GetDIBits.argtypes = [wintypes.HDC, wintypes.HBITMAP, wintypes.UINT, wintypes.UINT, ctypes.c_void_p,
                                ctypes.POINTER(_BITMAPINFOHEADER), wintypes.UINT]
    gdi32.DeleteObject.argtypes = [wintypes.HGDIOBJ]
    gdi32.GetObjectW.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p]
    return user32, gdi32


def _hicon_png(hicon) -> bytes | None:
    """An icon handle as PNG (32-bit with alpha, at the icon's own size, scaled to SIZE at most). The handle isn't freed."""
    from PIL import Image
    user32, gdi32 = _api()
    info = _ICONINFO()
    if not user32.GetIconInfo(hicon, ctypes.byref(info)):
        return None
    try:
        if not info.hbmColor:
            return None
        class _BITMAP(ctypes.Structure):
            _fields_ = [("bmType", wintypes.LONG), ("bmWidth", wintypes.LONG), ("bmHeight", wintypes.LONG),
                        ("bmWidthBytes", wintypes.LONG), ("bmPlanes", wintypes.WORD), ("bmBitsPixel", wintypes.WORD),
                        ("bmBits", ctypes.c_void_p)]
        bm = _BITMAP()
        if not gdi32.GetObjectW(info.hbmColor, ctypes.sizeof(bm), ctypes.byref(bm)):
            return None
        w, h = bm.bmWidth, bm.bmHeight
        if not (0 < w <= 512 and 0 < h <= 512):
            return None

        def bits(hbm):
            hdr = _BITMAPINFOHEADER(biSize=ctypes.sizeof(_BITMAPINFOHEADER), biWidth=w, biHeight=-h, biPlanes=1,
                                    biBitCount=32, biCompression=0)
            buf = ctypes.create_string_buffer(w * h * 4)
            hdc = user32.GetDC(None)
            try:
                ok = gdi32.GetDIBits(hdc, hbm, 0, h, buf, ctypes.byref(hdr), 0) == h
            finally:
                user32.ReleaseDC(None, hdc)
            return Image.frombuffer("RGBA", (w, h), buf.raw, "raw", "BGRA", 0, 1).copy() if ok else None

        img = bits(info.hbmColor)
        if img is None:
            return None
        if img.getextrema()[3][1] == 0:  # an old icon without alpha: its shape comes from the mask
            mask = bits(info.hbmMask) if info.hbmMask else None
            if mask is not None:
                img.putalpha(mask.convert("L").point(lambda v: 0 if v else 255))
        if w > SIZE or h > SIZE:
            img.thumbnail((SIZE, SIZE), Image.LANCZOS)
        out = io.BytesIO()
        img.save(out, "PNG", optimize=True)
        return out.getvalue()
    finally:
        if info.hbmColor:
            gdi32.DeleteObject(info.hbmColor)
        if info.hbmMask:
            gdi32.DeleteObject(info.hbmMask)


def icon_png(exe: Path, size: int = SIZE) -> bytes | None:
    """The program's first icon at `size` px as PNG, read from its icon resource (the file isn't run), or None."""
    user32, _ = _api()
    hicon, iid = wintypes.HICON(), wintypes.UINT()
    if user32.PrivateExtractIconsW(str(exe), 0, size, size, ctypes.byref(hicon), ctypes.byref(iid), 1, 0) != 1 or not hicon:
        return None
    try:
        return _hicon_png(hicon)
    finally:
        user32.DestroyIcon(hicon)


def from_window(name: str, hwnd: int) -> bool:
    """Keep the icon of a window that's already been checked (a docked ScreenConnect session), if none is kept yet:
    its big icon (WM_GETICON, 1 s at most, so a hung client can't hold this up), else its class icon."""
    if name not in NAMES:
        return False
    folder = _folder()
    if (folder / f"{name}.png").is_file():
        return False
    user32 = ctypes.windll.user32
    user32.SendMessageTimeoutW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM, wintypes.UINT,
                                           wintypes.UINT, ctypes.POINTER(ctypes.c_size_t)]
    user32.GetClassLongPtrW.restype = ctypes.c_size_t
    user32.GetClassLongPtrW.argtypes = [wintypes.HWND, ctypes.c_int]
    WM_GETICON, ICON_BIG, SMTO_ABORTIFHUNG, GCLP_HICON = 0x7F, 1, 0x2, -14
    try:
        res = ctypes.c_size_t(0)
        h = 0
        if user32.SendMessageTimeoutW(hwnd, WM_GETICON, ICON_BIG, 0, SMTO_ABORTIFHUNG, 1000, ctypes.byref(res)):
            h = res.value
        h = h or user32.GetClassLongPtrW(hwnd, GCLP_HICON)
        data = _hicon_png(wintypes.HICON(h)) if h else None  # not ours to free: the window still uses it
    except Exception as e:
        log.info("App icon %s: not read from the window (%s)", name, type(e).__name__)
        return False
    if not data:
        return False
    with _lock:
        (folder / f"{name}.png").write_bytes(data)
        (folder / f"{name}.json").write_text(json.dumps({"source": "window"}), encoding="utf-8")
    log.info("App icon %s: kept from a docked window", name)
    return True


def _pulse_png() -> tuple[bytes | None, str]:
    from PIL import Image
    if not PULSE_ICON.is_file() or PULSE_ICON.stat().st_size > 2_000_000:
        return None, ""
    with Image.open(PULSE_ICON) as im:
        im = im.convert("RGBA")
        im.thumbnail((SIZE, SIZE), Image.LANCZOS)
        out = io.BytesIO()
        im.save(out, "PNG", optimize=True)
    return out.getvalue(), f"{PULSE_ICON}|{PULSE_ICON.stat().st_mtime_ns}"


# ---- cache ---------------------------------------------------------------------------------------------------------

def png(name: str) -> bytes | None:
    """The icon for `name` (one of NAMES), from the cache, read again when the program's file changed."""
    if name not in NAMES:
        return None
    with _lock:
        folder = _folder()
        file, meta_file = folder / f"{name}.png", folder / f"{name}.json"
        try:
            meta = json.loads(meta_file.read_text(encoding="utf-8")) if meta_file.is_file() else {}
        except (OSError, ValueError):
            meta = {}
        try:
            if name not in SOURCES and name != "pulse":  # kept from a window (from_window): as it is
                return file.read_bytes() if file.is_file() else None
            if name == "pulse":
                stamp = f"{PULSE_ICON}|{PULSE_ICON.stat().st_mtime_ns}" if PULSE_ICON.is_file() else ""
                data = None if stamp and stamp == meta.get("source") and file.is_file() else (_pulse_png() if stamp else (None, ""))
            else:
                exe = SOURCES[name]()
                stamp = f"{exe}|{exe.stat().st_mtime_ns}" if exe else ""
                data = None if stamp and stamp == meta.get("source") and file.is_file() else ((icon_png(exe), stamp) if exe else (None, ""))
        except Exception as e:
            log.info("App icon %s: not read (%s)", name, type(e).__name__)
            data = (None, "")
        if data is None:  # the cached one is current
            return file.read_bytes()
        content, stamp = data
        if content:
            file.write_bytes(content)
            meta_file.write_text(json.dumps({"source": stamp}), encoding="utf-8")
            return content
        # Program not found now (Teams not running, say): keep the last one read, if any.
        return file.read_bytes() if file.is_file() else None


@router.get("/api/appicons/{name}.png")
async def get_icon(name: str):
    import asyncio
    data = await asyncio.to_thread(png, name)
    if not data:
        raise HTTPException(404, "No icon")
    return Response(content=data, media_type="image/png")
