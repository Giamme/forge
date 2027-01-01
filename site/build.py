#!/usr/bin/env python3
"""Build forge's website into site/_site/.

Standard library only, no build step beyond this script: each page in site/pages is an HTML
fragment with a small header, wrapped in site/layout.html. The output is plain static files,
ready for GitHub Pages.

    python3 site/build.py            # build into site/_site
    python3 site/build.py --serve    # build, then serve it on http://localhost:8000
    python3 site/build.py --out DIR  # build somewhere else
    python3 site/build.py --strict   # also fail on a warning, such as a page behind VERSION
"""

from __future__ import annotations

import argparse
import html
import json
import re
import shutil
import sys
from pathlib import Path

SITE = Path(__file__).resolve().parent
REPO = SITE.parent
OUT = SITE / "_site"
GITHUB = "https://github.com/Giamme/forge"

# The docs sidebar, in reading order: (group, [(slug, label), ...]).
DOCS_NAV = [
    ("Start here", [
        ("index", "How forge works"),
        ("install", "Install"),
        ("first-run", "Your first run"),
    ]),
    ("The run", [
        ("models", "Models and CLIs"),
        ("skills-and-agents", "Skills and agents"),
        ("parallel-runs", "Parallel runs"),
        ("brief", "Questions before a task"),
        ("reviews", "Reviews and retries"),
        ("verification", "Merge and verification"),
    ]),
    ("While it runs", [
        ("steering", "Steering a live run"),
        ("forge-ui", "forge-ui"),
        ("following", "From the terminal"),
    ]),
    ("The dashboard app", [
        ("dashboard", "What it is"),
        ("app-install", "Install and update"),
        ("app-new-run", "Start a run"),
        ("app-run", "Follow a run"),
        ("app-projects", "Projects"),
        ("app-terminals", "Terminals"),
        ("app-library", "The library"),
        ("app-workspaces", "Workspaces and keys"),
        ("app-settings", "Settings and themes"),
        ("app-privacy", "Privacy and files"),
    ]),
    ("Its extensions", [
        ("extensions", "Extensions"),
        ("ext-design", "Design"),
        ("ext-svg", "SVG Studio"),
        ("ext-architecture", "Architecture"),
        ("ext-github", "GitHub"),
        ("ext-ci", "CI"),
        ("ext-imagine", "Imagine"),
        ("ext-speak", "Speak"),
        ("ext-model", "Model"),
        ("ext-openspec", "OpenSpec"),
        ("ext-make", "Make your own"),
    ]),
    ("Over time", [
        ("memory", "Project memory"),
        ("measuring", "Measuring models"),
        ("disk", "Disk and cleanup"),
    ]),
    ("Reference", [
        ("safety", "What forge never does"),
        ("troubleshooting", "When something goes wrong"),
        ("roadmap", "What's coming"),
        ("reference", "Full reference"),
    ]),
]

# The route strip every docs page carries as its running head: one run, start to finish.
STATIONS = [
    ("install", "Install"),
    ("plan", "Plan"),
    ("approve", "Approve"),
    ("build", "Build"),
    ("review", "Review"),
    ("retry", "Retry"),
    ("merge", "Merge"),
    ("integrate", "Integrate"),
]
STATION_PAGE = {
    "install": "install", "plan": "parallel-runs", "approve": "parallel-runs", "build": "first-run",
    "review": "reviews", "retry": "reviews", "merge": "verification", "integrate": "verification",
}

# The pages on the dashboard app carry the app's own bar instead: its areas in their order, each with
# the icon it has there (dash/web/src). A page names its area in `area:`, or `none`.
AREAS = [
    ("new", "New chat", "app-new-run", '<path d="M12 5v14M5 12h14"/>'),
    ("home", "Home", "dashboard",
     '<path d="M4 11l8-7 8 7v8.5a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z"/>'),
    ("runs", "Runs", "app-run", '<path d="M3 12h4l3-7 4 14 3-7h4"/>'),
    ("projects", "Projects", "app-projects",
     '<path d="M3.5 7a1 1 0 0 1 1-1h4.6l2 2h8.4a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1z"/>'),
    ("terminals", "Terminals", "app-terminals",
     '<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M7 10l3 2.5L7 15M12.5 15H17"/>'),
    ("library", "Library", "app-library",
     '<path d="M4 7l8-3.5L20 7l-8 3.5z"/><path d="M4 12l8 3.5 8-3.5M4 16.5L12 20l8-3.5"/>'),
    ("extensions", "Extensions", "extensions",
     '<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/>'
     '<rect x="13" y="13" width="7" height="7" rx="1"/><path d="M16.5 3.5l3.5 3.5-3.5 3.5L13 7z"/>'),
    ("workspaces", "Workspaces", "app-workspaces",
     '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M9.5 4.5v15M9.5 12h11"/>'),
    ("settings", "Settings", "app-settings",
     '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>'),
]

HEADER_RE = re.compile(r"\A\s*<!--(.*?)-->\s*", re.S)
RELEASE_RE = re.compile(r"^## \[(\d+(?:\.\d+)+)\] - (\d{4}-\d{2}-\d{2})", re.M)
MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September",
          "October", "November", "December"]


def read_page(path: Path) -> tuple[dict[str, str], str]:
    """Split a page into its header fields and its HTML body."""
    text = path.read_text(encoding="utf-8")
    meta: dict[str, str] = {}
    match = HEADER_RE.match(text)
    if match:
        for line in match.group(1).strip().splitlines():
            key, _, value = line.partition(":")
            if value:
                meta[key.strip()] = value.strip()
        text = text[match.end():]
    return meta, text


def docs_order() -> list[tuple[str, str]]:
    return [item for _, items in DOCS_NAV for item in items]


def render_sidebar(current: str, root: str) -> str:
    parts = []
    for group, items in DOCS_NAV:
        links = []
        for slug, label in items:
            attrs = ' aria-current="page"' if slug == current else ""
            links.append(f'<li><a href="{root}docs/{slug}.html"{attrs}>{html.escape(label)}</a></li>')
        parts.append(f'<div class="side-group"><p class="plate">{html.escape(group)}</p><ul>{"".join(links)}</ul></div>')
    return "".join(parts)


def render_strip(stations: list[str], side: str, root: str) -> str:
    """The route strip: the run's stations as an inlaid track, the page's own lit."""
    cells = []
    for key, label in STATIONS:
        lit = key in stations
        cls = "station is-lit" if lit else "station"
        attrs = ' aria-current="step"' if lit else ""
        cells.append(
            f'<li class="{cls}"{attrs}><a href="{root}docs/{STATION_PAGE[key]}.html">'
            f'<span class="lamp"></span><span class="station-name">{label}</span></a></li>'
        )
    side_html = ""
    if side:
        side_html = f'<p class="strip-side"><span class="lamp is-route"></span>Beside the run: {html.escape(side)}</p>'
    return (
        f'<nav class="strip" aria-label="Where this page sits in a run"><ol>{"".join(cells)}</ol>{side_html}</nav>'
    )


def render_app_strip(area: str, side: str, root: str) -> str:
    """The app's bar laid flat: its areas, the page's own lit."""
    cells = []
    for key, label, slug, icon in AREAS:
        lit = key == area
        cls = "station is-lit" if lit else "station"
        attrs = ' aria-current="true"' if lit else ""
        cells.append(
            f'<li class="{cls}"><a href="{root}docs/{slug}.html"{attrs}>'
            f'<svg viewBox="0 0 24 24" aria-hidden="true">{icon}</svg><span class="station-name">{label}</span></a></li>'
        )
    side_html = ""
    if side:
        side_html = f'<p class="strip-side"><span class="lamp is-route"></span>{html.escape(side)}</p>'
    return (
        f'<nav class="strip app-strip" aria-label="Where this page sits in the app"><ol>{"".join(cells)}</ol>{side_html}</nav>'
    )


def render_pager(current: str, root: str) -> str:
    order = docs_order()
    slugs = [slug for slug, _ in order]
    if current not in slugs:
        return ""
    i = slugs.index(current)
    cells = []
    if i > 0:
        slug, label = order[i - 1]
        cells.append(f'<a class="pager-prev" href="{root}docs/{slug}.html"><span>Previous</span>{html.escape(label)}</a>')
    else:
        cells.append("<span></span>")
    if i < len(order) - 1:
        slug, label = order[i + 1]
        cells.append(f'<a class="pager-next" href="{root}docs/{slug}.html"><span>Next</span>{html.escape(label)}</a>')
    return f'<nav class="pager" aria-label="Docs pages">{"".join(cells)}</nav>'


def registry_json() -> list[dict[str, str]]:
    """registry.tsv as data for the home page's spec composer: forge's own aliases, never a copy."""
    rows = []
    for line in (REPO / "registry.tsv").read_text(encoding="utf-8").splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        cols = line.split("\t")
        if len(cols) < 4:
            continue
        rows.append({"alias": cols[0], "harness": cols[1], "model": cols[2], "effort": cols[3]})
    return rows


def releases() -> list[tuple[str, str]]:
    """Every release in CHANGELOG.md as (version, date), oldest first."""
    text = (REPO / "CHANGELOG.md").read_text(encoding="utf-8")
    return list(reversed(RELEASE_RE.findall(text)))


def render_releases() -> str:
    """The home page's release strip and its note, from CHANGELOG.md, so a release needs no edit here."""
    found = releases()
    if not found:
        return ""
    items = "".join(f"<li><b>{html.escape(version)}</b></li>" for version, _ in found)
    year, month, day = found[0][1].split("-")
    first = f"{int(day)} {MONTHS[int(month) - 1]} {year}"
    return (
        f'<ol class="releases" aria-label="Releases, oldest first">{items}</ol>\n'
        f'      <p class="releases-note">{len(found)} releases since {first}.</p>'
    )


def minor(version: str) -> str:
    """0.22.1 -> 0.22: the hand-written pages name the minor release a patch belongs to."""
    return ".".join(version.split(".")[:2])


def stale_pages(version: str) -> list[str]:
    """Hand-written parts that still describe an older release than VERSION."""
    want = minor(version)
    problems = []
    home = (SITE / "pages" / "index.html").read_text(encoding="utf-8")
    match = re.search(r"New in (\d+(?:\.\d+)+)", home)
    if not match or minor(match.group(1)) != want:
        problems.append(f'pages/index.html: "New in {match.group(1) if match else "?"}" should be New in {want}')
    roadmap = (SITE / "pages" / "docs" / "roadmap.html").read_text(encoding="utf-8")
    match = re.search(r"<tbody>\s*<tr><td><code>(\d+(?:\.\d+)+)</code>", roadmap)
    if not match or minor(match.group(1)) != want:
        problems.append(
            f"pages/docs/roadmap.html: the newest release listed is {match.group(1) if match else '?'}, "
            f"not {want}"
        )
    return problems


def build(strict: bool = False) -> int:
    layout = (SITE / "layout.html").read_text(encoding="utf-8")
    version = (REPO / "VERSION").read_text(encoding="utf-8").strip()

    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir(parents=True)

    known = {slug for slug, _ in docs_order()}
    warnings = 0
    built = 0
    for path in sorted((SITE / "pages").rglob("*.html")):
        rel = path.relative_to(SITE / "pages")
        root = "../" * (len(rel.parts) - 1)
        meta, body = read_page(path)
        is_doc = rel.parts[0] == "docs"
        slug = rel.stem

        if is_doc and slug not in known:
            print(f"warning: {rel} is not in the docs sidebar", file=sys.stderr)
            warnings += 1

        if is_doc:
            # tables scroll sideways on a narrow screen instead of squeezing their code
            body = body.replace("<table>", '<div class="table-wrap"><table>').replace("</table>", "</table></div>")
            stations = [s.strip() for s in meta.get("station", "").split(",") if s.strip()]
            if slug == "index":
                strip = ""
            elif meta.get("area"):
                strip = render_app_strip(meta["area"], meta.get("side", ""), root)
            else:
                strip = render_strip(stations, meta.get("side", ""), root)
            source = meta.get("source")
            ref = ""
            if source:
                ref = (
                    f'<p class="doc-ref"><span class="plate">Full reference</span> Every flag and edge case: '
                    f'<a href="{GITHUB}/blob/main/{source}">{html.escape(source)}</a></p>'
                )
            sidebar = render_sidebar(slug, root)
            content = (
                f'<div class="docs{" docs-index" if slug == "index" else ""}">'
                f'<details class="side-toggle"><summary>Docs pages</summary><nav class="side" aria-label="Docs">{sidebar}</nav></details>'
                f'<nav class="side side-desk" aria-label="Docs">{sidebar}</nav>'
                f'<div class="doc-main">{strip}<article class="doc">{body}{ref}{render_pager(slug, root)}</article></div>'
                "</div>"
            )
        else:
            content = body

        title = meta.get("title", "forge")
        full_title = f"{title} · forge docs" if is_doc else title
        rendered = (
            layout.replace("{{content}}", content)
            .replace("{{title}}", html.escape(full_title))
            .replace("{{description}}", html.escape(meta.get("description", "")))
            .replace("{{page_class}}", "page-doc" if is_doc else f"page-{slug}")
            .replace("{{nav_home}}", ' aria-current="page"' if slug == "index" and not is_doc else "")
            .replace("{{nav_app}}", ' aria-current="page"' if slug == "app" and not is_doc else "")
            .replace("{{nav_docs}}", ' aria-current="page"' if is_doc else "")
            .replace("{{version}}", html.escape(version))
            .replace("{{releases}}", render_releases())
            .replace("{{github}}", GITHUB)
            .replace("{{root}}", root)
        )
        dest = OUT / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(rendered, encoding="utf-8")
        built += 1

    shutil.copytree(SITE / "assets", OUT / "assets")
    # forge-ui's own display face, so the site and the viewer are set in the same letters.
    fonts = OUT / "assets" / "fonts"
    fonts.mkdir(exist_ok=True)
    shutil.copy(REPO / "ui" / "forge_ui" / "static" / "D-DINCondensed-Bold.woff2", fonts / "D-DINCondensed-Bold.woff2")
    # Pictures of the app are the site's own (site/assets/app) or its guide's: those of the guide that a page names.
    pictures = OUT / "assets" / "app"
    pictures.mkdir(exist_ok=True)
    for name in sorted({name for page in OUT.rglob("*.html") for name in re.findall(r'assets/app/([\w-]+\.webp)', page.read_text(encoding="utf-8"))}):
        if (pictures / name).exists():
            continue
        if (REPO / "dash" / "docs" / "media" / name).is_file():     # else check_links says so
            shutil.copy(REPO / "dash" / "docs" / "media" / name, pictures / name)
    (OUT / "assets" / "registry.json").write_text(json.dumps(registry_json(), indent=0), encoding="utf-8")
    # GitHub Pages: serve files as they are, without Jekyll.
    (OUT / ".nojekyll").write_text("", encoding="utf-8")

    problems = check_links()
    for problem in problems:
        print(f"broken link: {problem}", file=sys.stderr)
    # A warning, not an error: the site still deploys after a release, but the suite
    # (tests/test_site.py) and a pull request's site build (--strict) fail until the pages catch up.
    for problem in stale_pages(version):
        print(f"warning: behind VERSION {version}: {problem}", file=sys.stderr)
        warnings += 1
    where = OUT.relative_to(REPO) if OUT.is_relative_to(REPO) else OUT
    print(f"built {built} pages into {where}")
    return 1 if problems or (strict and warnings) else 0


def check_links() -> list[str]:
    """Every relative href and src in the output must point at a file that exists."""
    problems = []
    for page in OUT.rglob("*.html"):
        text = page.read_text(encoding="utf-8")
        for ref in re.findall(r'(?:href|src)="([^"]+)"', text):
            if re.match(r"^(?:[a-z]+:|#|//)", ref):
                continue
            target = ref.split("#", 1)[0]
            if target and not (page.parent / target).resolve().exists():
                problems.append(f"{page.relative_to(OUT)} -> {ref}")
    return problems


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--serve", action="store_true", help="serve the built site on localhost")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--out", type=Path, help="build here instead of site/_site (the tests use a temp dir)")
    parser.add_argument("--strict", action="store_true",
                        help="fail on any warning, such as a page that describes an older release than VERSION")
    args = parser.parse_args()
    if args.out:
        global OUT
        OUT = args.out.resolve()
    status = build(strict=args.strict)
    if args.serve:
        import functools
        import http.server

        handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(OUT))
        print(f"serving on http://localhost:{args.port}")
        http.server.ThreadingHTTPServer(("127.0.0.1", args.port), handler).serve_forever()
    return status


if __name__ == "__main__":
    sys.exit(main())
