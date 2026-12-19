#!/usr/bin/env python3
"""Synchronize canonical asset ?v= and Service Worker CACHE_NAME across HTML, JS, sw.js, and data/tools.json."""

from __future__ import annotations

import argparse
import json
import re
from datetime import datetime, timezone
from pathlib import Path

ROOT_DEFAULT = Path(__file__).resolve().parent.parent
SKIP_DIRS = {"tests", "node_modules", ".git", "__pycache__", ".pytest_cache"}


def is_skipped(path: Path, root: Path) -> bool:
    rel_parts = path.relative_to(root).parts
    return any(part in SKIP_DIRS for part in rel_parts)


def bump_version(root: Path, version: str, dry_run: bool = False) -> int:
    if not re.fullmatch(r"[0-9A-Za-z_-]+", version):
        raise ValueError(f"Invalid version string: {version!r}")

    updated = 0

    def write_if_changed(path: Path, new_text: str) -> None:
        nonlocal updated
        old_text = path.read_text(encoding="utf-8", errors="replace")
        if old_text != new_text:
            updated += 1
            if dry_run:
                print(f"[DRY-RUN] Would update: {path.relative_to(root)}")
            else:
                path.write_text(new_text, encoding="utf-8")

    # 1. Update HTML files (?v= on /assets/...)
    for html_path in sorted(root.rglob("*.html")):
        if is_skipped(html_path, root):
            continue
        txt = html_path.read_text(encoding="utf-8", errors="replace")
        new_txt = re.sub(
            r"(/assets/[^\"'\s>?]+\.(?:css|js))\?v=[0-9A-Za-z_-]+",
            rf"\1?v={version}",
            txt,
        )
        write_if_changed(html_path, new_txt)

    # 2. Update sw.js (CACHE_NAME + ASSETS_TO_CACHE ?v=)
    sw_path = root / "sw.js"
    if sw_path.exists():
        sw_txt = sw_path.read_text(encoding="utf-8", errors="replace")
        sw_new = re.sub(
            r"(CACHE_NAME\s*=\s*['\"])imglab_cache_v[0-9A-Za-z_-]+(['\"])",
            rf"\g<1>imglab_cache_v{version}\2",
            sw_txt,
        )
        sw_new = re.sub(
            r"(/assets/[^\"'\s>?]+\.(?:css|js|json))\?v=[0-9A-Za-z_-]+",
            rf"\1?v={version}",
            sw_new,
        )
        write_if_changed(sw_path, sw_new)

    # 3. Update assets/js/**/*.js (?v= on local module/worker URLs, ASSET_VER, and worker header comment)
    js_dir = root / "assets" / "js"
    if js_dir.exists():
        for js_path in sorted(js_dir.rglob("*.js")):
            if is_skipped(js_path, root):
                continue
            js_txt = js_path.read_text(encoding="utf-8", errors="replace")
            js_new = re.sub(
                r"(\.(?:js|json))\?v=[0-9A-Za-z_-]+",
                rf"\1?v={version}",
                js_txt,
            )
            js_new = re.sub(
                r"(\bASSET_VER\s*=\s*['\"])[0-9A-Za-z_-]+(['\"])",
                rf"\g<1>{version}\2",
                js_new,
            )
            js_new = re.sub(
                r"(\(v=)[0-9A-Za-z_-]+(\))",
                rf"\g<1>{version}\2",
                js_new,
            )
            write_if_changed(js_path, js_new)

    # 4. Update data/tools.json asset_version
    tools_json_path = root / "data" / "tools.json"
    if tools_json_path.exists():
        raw_json = tools_json_path.read_text(encoding="utf-8")
        data = json.loads(raw_json)
        if data.get("asset_version") != version:
            data["asset_version"] = version
            new_json = json.dumps(data, ensure_ascii=False, indent=2)
            if raw_json.endswith("\n"):
                new_json += "\n"
            write_if_changed(tools_json_path, new_json)

    mode_label = "[DRY-RUN] " if dry_run else ""
    print(f"{mode_label}Version {version}: {updated} file(s) {'to update' if dry_run else 'updated'}.")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Bump canonical asset version across HTML, sw.js, JS modules, and data/tools.json.")
    parser.add_argument(
        "--version",
        default=datetime.now(timezone.utc).strftime("%Y%m%d"),
        help="Version token (default: current UTC YYYYMMDD).",
    )
    parser.add_argument("--dry-run", action="store_true", help="Report files that would change without writing.")
    parser.add_argument("--root", type=Path, default=ROOT_DEFAULT, help="Repository root directory.")
    args = parser.parse_args()
    return bump_version(args.root.resolve(), args.version, dry_run=args.dry_run)


if __name__ == "__main__":
    raise SystemExit(main())
