"""User profile: name/initials and appearance (skin, theme colors, text size, density, effects), saved locally."""
import re

from fastapi import APIRouter, Body, HTTPException

from . import config, db

router = APIRouter(prefix="/api/profile")
HEX = re.compile(r"^#[0-9a-fA-F]{6}$")
# The Sonance look (Joe's call 2026-11-30: "no more gamer layout ... look and feel like a Sonance product"): Sonance
# Blue (Pulse's accent) with Foundation green. The neon presets (Neon Green, Cyber Cyan, Synthwave, Amber Terminal,
# Ice Blue, Ultraviolet) were retired with the neon skin; a profile that still names one gets Sonance Blue.
PRESETS = {
    "sonance": {"label": "Sonance Blue", "accent": "#00a3e1", "accent2": "#00b2a9"},
}
# Looks, as Pulse's own Glass / Classic switch: both are the Pulse skin (static/skin-pulse.css, <html data-skin="pulse">)
# and the rail shell (shell.css); "glass" adds Pulse's Glass look (skin-glass.css, <html data-glass>). The old "cc"
# neon skin was retired on 2026-11-30: a profile that still names it gets Glass.
SKINS = {
    "glass": {"label": "Glass", "preset": "sonance"},
    "pulse": {"label": "Classic", "preset": "sonance"},
}
DEFAULTS = {
    "name": "Joe Cherbak", "initials": "JC", "skin": "glass", "preset": "sonance", "accent": "#00a3e1", "accent2": "#00b2a9",
    "text_scale": 100, "density": "comfortable", "glow": False, "glass": False, "aurora": False, "grid": False,
    "animations": True, "splash": True,
}
# Older profiles may still carry "scanlines" (the HUD theme's effect): get() drops keys that aren't in DEFAULTS,
# so they load (and save) without it; the new switches start at their defaults.


def get() -> dict:
    saved = db.kv_get("profile") or {}
    profile = {**DEFAULTS, **{k: v for k, v in saved.items() if k in DEFAULTS}}
    if "accent" not in saved and config.section("ui", {}).get("accent"):
        profile["accent"] = config.section("ui", {})["accent"]  # older config value until a profile is saved
    if profile["skin"] not in SKINS:  # the retired neon skin ("cc")
        profile["skin"] = DEFAULTS["skin"]
    if profile["preset"] not in PRESETS and profile["preset"] != "custom":  # a retired neon preset
        profile["preset"] = "sonance"
    if profile["preset"] in PRESETS:
        profile["accent"], profile["accent2"] = PRESETS[profile["preset"]]["accent"], PRESETS[profile["preset"]]["accent2"]
    for key in ("glow", "glass", "aurora", "grid"):  # the neon look's effects: gone with it
        profile[key] = False
    return profile


def _clean(data: dict) -> dict:
    p = get()
    for key, value in data.items():
        if key not in DEFAULTS:
            continue
        if key in ("accent", "accent2"):
            if not isinstance(value, str) or not HEX.match(value):
                raise ValueError("Colors must look like #00a3e1")
            p[key] = value.lower()
        elif key == "skin":
            if not isinstance(value, str) or value not in SKINS:
                raise ValueError("Unknown skin")
            p[key] = value
        elif key == "preset":
            if value not in PRESETS and value != "custom":
                raise ValueError("Unknown theme")
            p[key] = value
        elif key == "name":
            value = str(value).strip()
            if not 1 <= len(value) <= 60 or not re.fullmatch(r"[\w .'-]+", value):
                raise ValueError("Name: letters, spaces, . ' - only (up to 60)")
            p[key] = value
        elif key == "initials":
            value = str(value).strip().upper()
            if not re.fullmatch(r"[A-Z0-9]{1,3}", value):
                raise ValueError("Initials: 1-3 letters or digits")
            p[key] = value
        elif key == "text_scale":
            if not isinstance(value, (int, float)) or not 70 <= value <= 140:
                raise ValueError("Text size must be between 70% and 140%")
            p[key] = int(value)
        elif key == "density":
            if value not in ("comfortable", "compact"):
                raise ValueError("Density must be comfortable or compact")
            p[key] = value
        else:  # booleans
            if not isinstance(value, bool):
                raise ValueError(f"{key} must be on or off")
            p[key] = value
    if p["preset"] in PRESETS:  # a preset owns its colors
        p["accent"], p["accent2"] = PRESETS[p["preset"]]["accent"], PRESETS[p["preset"]]["accent2"]
    return p


@router.get("")
async def read_profile():
    return {"profile": get(), "presets": PRESETS, "skins": SKINS, "defaults": DEFAULTS}


@router.post("")
async def save_profile(profile: dict = Body(..., embed=True)):
    try:
        p = _clean(profile)
    except ValueError as e:
        raise HTTPException(400, str(e))
    db.kv_set("profile", p)
    return {"profile": p}


@router.post("/reset")
async def reset_profile():
    db.kv_set("profile", dict(DEFAULTS))
    return {"profile": get()}
