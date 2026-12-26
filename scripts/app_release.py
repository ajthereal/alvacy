#!/usr/bin/env python3
"""Stamp one release version on the Transform app, so phones never mix old and new files.

    python3 scripts/app_release.py          # next version (version.json + 1)
    python3 scripts/app_release.py 7        # exactly version 7 (running it again changes nothing)

Adds ?v=N to every relative import in app/*.js and app/js/*.js, to app.js, the css links and the modulepreload
links in app/index.html, and writes app/version.json. The files index.html names are what phones store, so it
stops if a js file is missing there. app/vendor/ is never rewritten. Run it, then commit and push the result.
"""
import argparse
import json
import re
from pathlib import Path

IMPORT = re.compile(r"""((?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"]))(\.{1,2}/[^'"?\n]+?\.js)(?:\?v=\d+)?(\2)""")
ASSET = re.compile(r"""(<(?:script|link)\b[^>]*?\b(?:src|href)=")((?!https?:|//)[^"?]+\.(?:js|css))(?:\?v=\d+)?(")""")


def release(app: Path, version=None) -> int:
    version_file = app / "version.json"
    if version is None:
        version = json.loads(version_file.read_text())["v"] + 1
    if version < 1:
        raise SystemExit("The version must be 1 or higher.")
    changes = {}
    for path in [*app.glob("*.js"), *app.glob("js/*.js")]:
        if path.name == "sw.js":
            continue
        text = path.read_text(encoding="utf-8")
        for match in IMPORT.finditer(text):
            if not (path.parent / match.group(3)).is_file():
                raise SystemExit(f"{path}: import of a file that does not exist: {match.group(3)}")
        changes[path] = IMPORT.sub(lambda m: f"{m.group(1)}{m.group(3)}?v={version}{m.group(4)}", text)
    index = app / "index.html"
    html, count = ASSET.subn(lambda m: f"{m.group(1)}{m.group(2)}?v={version}{m.group(3)}", index.read_text(encoding="utf-8"))
    if 'app.js?v=' not in html or count < 2:
        raise SystemExit("index.html: could not find the app.js script and the css links.")
    named = {m.group(2) for m in ASSET.finditer(html)}
    for name in named:
        if not (app / name).is_file():
            raise SystemExit(f"index.html: names a file that does not exist: {name}")
    # mock.js is only for ?mock=1
    missing = sorted({f"js/{p.name}" for p in app.glob("js/*.js")} - named - {"js/mock.js"})
    if missing:
        raise SystemExit(f"index.html: add a modulepreload link for {', '.join(missing)}")
    changes[index] = html
    changes[version_file] = json.dumps({"v": version}, separators=(",", ":")) + "\n"
    for path, text in changes.items():
        path.write_text(text, encoding="utf-8")
    return version


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("version", nargs="?", type=int)
    parser.add_argument("--app", type=Path, default=Path(__file__).resolve().parent.parent / "app")
    args = parser.parse_args()
    print(f"Stamped version {release(args.app, args.version)} in {args.app}")
