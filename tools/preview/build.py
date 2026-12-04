"""Builds the single-file "Command Center" artifact preview from the app's current static files.

Reads (never writes) commandcenter/static in the repo, inlines index.html's body, every stylesheet and module
script in index.html's order, swaps the local fonts for Google Fonts, and puts mock.js (sample data, no server)
in front of the app's scripts. Output: tools/preview/out/preview.html (git-ignored).

Run:  C:\\Sonance\\internal\\CommandCenter\\.venv\\Scripts\\python.exe build.py   (from any directory)
"""
import base64
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]  # this copy of the repo (a worktree too), not always the live folder
STATIC = REPO / "commandcenter" / "static"
OUT = HERE / "out" / "preview.html"

FONTS = ("https://fonts.googleapis.com/css2?family=Inter:wght@100..900"
         "&family=JetBrains+Mono:wght@400..700&family=Montserrat:wght@100..900&family=Orbitron:wght@400..900&display=swap")
SKIP_SCRIPTS = {"splash.js"}            # launch animation: off in the preview
SKIP_STYLES = {"fonts.css", "splash.css"}  # local @font-face files -> Google Fonts; splash is not loaded
# --demo (a page to show people, Joe's call 2026-12-03): leaves out the tabs that are trials of outside products.
if "--demo" in sys.argv[1:]:
    SKIP_SCRIPTS |= {"donta.js"}
    SKIP_STYLES |= {"donta.css"}

# Real hostnames / database names in the app's text -> placeholders (the sample data never uses real ones).
SCRUB = [
    ("dev.pulse.sonance.com", "dev.pulse.example.com"),
    ("pulse.sonance.com", "pulse.example.com"),
    ("sonance.com", "example.com"),
    ("snc-xxxx-db01.example.com", "sql01.example.com"),
    ("FS92STG", "STAGINGDB"),
    ("FS92SYS", "SYSDB"),
    # personal details in code comments: the weather places (the sample data's are Brightwater / Seacliff) and the surname
    ("Lake Forest", "Brightwater"),
    ("San Clemente", "Seacliff"),
    ("Cherbak's Toolkit", "the Toolkit"),
]


def read(name: str) -> str:
    return (STATIC / name).read_text(encoding="utf-8")


def scrub(text: str) -> str:
    for a, b in SCRUB:
        text = text.replace(a, b)
    return text


def safe_script(js: str) -> str:
    return js.replace("</script", "<\\/script")


def safe_style(css: str) -> str:
    return css.replace("</style", "<\\/style")


def app_icons() -> str:
    """The work apps' icons, read from the programs on this PC (appicons.py), as data URIs for the preview's rail and
    dock bars (window.CC_APPICONS). Any that can't be read are left out: the page keeps its line icon."""
    sys.path.insert(0, str(HERE.parent.parent))
    try:
        from commandcenter import appicons
    except Exception:
        return ""
    found = {}
    for name in appicons.NAMES:
        try:
            data = appicons.png(name)
        except Exception:
            data = None
        if data:
            found[name] = "data:image/png;base64," + base64.b64encode(data).decode("ascii")
    return f"window.CC_APPICONS = {json.dumps(found)};\n" if found else ""


def main() -> int:
    index = read("index.html")
    head = index.split("<body>", 1)[0]
    body = index.split("<body>", 1)[1].rsplit("</body>", 1)[0]

    # Scripts in index.html's order (the splash is dropped).
    scripts = [s for s in re.findall(r'<script src="/static/([\w.-]+\.js)"></script>', index) if s not in SKIP_SCRIPTS]
    # Stylesheets: the head's links, then modules.css (body), then the CSS each module injects, in script order.
    styles = [s for s in re.findall(r'<link rel="stylesheet" href="/static/([\w.-]+\.css)"', head) if s not in SKIP_STYLES]
    styles += re.findall(r'<link rel="stylesheet" href="/static/([\w.-]+\.css)"', body)
    for s in scripts:
        for css in re.findall(r'\.href = "/static/([\w.-]+\.css)"', read(s)):
            if css not in styles and css not in SKIP_STYLES:
                styles.append(css)
    missing = [n for n in scripts + styles if not (STATIC / n).exists()]
    if missing:
        print("missing static files:", missing, file=sys.stderr)
        return 1

    # Body: no <script>/<link> tags (inlined below), no splash.
    body = re.sub(r'\s*<script src="/static/[^"]+"></script>', "", body)
    body = re.sub(r'\s*<link rel="stylesheet" href="/static/[^"]+">', "", body)
    body = re.sub(r"\s*<!-- feature modules \(each optional\) -->", "", body)
    logo = "data:image/svg+xml;base64," + base64.b64encode((STATIC / "jc-logo.svg").read_bytes()).decode()
    body = body.replace("/static/jc-logo.svg", logo)
    # Preview chip in the logo, and the one-line note under the header.
    body, n = re.subn(r'(<div class="rail-brand"[^>]*>.*?</svg>)()',
                      r'\1<span class="preview-chip" title="This page runs on made-up sample data, with no server">Demo · sample data</span>\2',
                      body, count=1, flags=re.S)
    if not n:
        print("logo not found in index.html", file=sys.stderr)
        return 1
    note = ('\n  <div class="preview-note" id="preview-note" role="note"><span>Demo with made-up sample data: nothing is '
            'sent or saved. In the desktop app, Outlook, Teams, Pulse, VS Code, SSMS and ScreenConnect run docked in their tabs.</span>'
            '<button type="button" class="icon subtle" id="preview-note-x" aria-label="Hide this note" title="Hide this note">✕</button></div>')
    body = body.replace("</header>", "</header>" + note, 1)
    body = scrub(body)

    css = "\n".join(f"/* ---- {n} ---- */\n{read(n)}" for n in styles)
    css = scrub(css) + "\n/* ---- preview.css ---- */\n" + (HERE / "preview.css").read_text(encoding="utf-8")
    mock = (HERE / "mock.js").read_text(encoding="utf-8")
    mock = app_icons() + mock
    js = "\n".join(f"<script>/* ---- {n} ---- */\n{safe_script(scrub(read(n)))}\n</script>" for n in scripts)

    page = f"""<title>Sonance Console</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="{FONTS}">
<style>
{safe_style(css)}
</style>
{body.strip()}
<script>/* ---- mock.js (preview: sample data instead of the local server) ---- */
{safe_script(mock)}
</script>
{js}
"""
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(page, encoding="utf-8", newline="\n")
    size = OUT.stat().st_size
    print(f"wrote {OUT} ({size:,} bytes, {size / 1024:.1f} KB)")
    print("scripts:", ", ".join(["mock.js"] + scripts))
    print("styles:", ", ".join(styles + ["preview.css"]))
    if "--demo" in sys.argv[1:]:
        demo_folder(page)
    return 0


def demo_folder(page: str):
    """--demo also writes out/demo/, the files of the "Sonance Console demo" artifact: index.html (three tabs: the
    Overview report from demo_index.html, the Launch screen and the Demo), demo.html (this preview), launch.html (the
    launch screen) and today.jpg (the Today tab at 1440x900, shot in headless Edge, for the Overview)."""
    folder = HERE / "out" / "demo"
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "index.html").write_text((HERE / "demo_index.html").read_text(encoding="utf-8"), encoding="utf-8", newline="\n")
    (folder / "demo.html").write_text(page, encoding="utf-8", newline="\n")
    # The launch screen (Joe's call 2026-12-04: "update the artifact to have this inside to view"): the app's own
    # splash.css / splash.js inlined into demo_launch.html, which answers its sync checks with sample data.
    launch = (HERE / "demo_launch.html").read_text(encoding="utf-8")
    launch = launch.replace("/*SPLASH_CSS*/", (STATIC / "splash.css").read_text(encoding="utf-8"))
    launch = launch.replace("/*SPLASH_JS*/", (STATIC / "splash.js").read_text(encoding="utf-8").replace("</script", "<\\/script"))
    (folder / "launch.html").write_text(launch, encoding="utf-8", newline="\n")
    from io import BytesIO

    from PIL import Image
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="msedge", headless=True)
        tab = browser.new_page(viewport={"width": 1440, "height": 900})
        tab.add_init_script("try { sessionStorage.setItem('cc.preview.note', 'hidden'); } catch {}")
        tab.goto((folder / "demo.html").as_uri())
        tab.wait_for_timeout(2500)
        png = tab.screenshot()
        browser.close()
    Image.open(BytesIO(png)).convert("RGB").save(folder / "today.jpg", quality=86, optimize=True, progressive=True)
    print(f"wrote {folder} (index.html, demo.html, launch.html, today.jpg)")


if __name__ == "__main__":
    sys.exit(main())
