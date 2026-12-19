#!/usr/bin/env python3
"""Submit all URLs in sitemap.xml to IndexNow (Bing, Yandex, Naver, Seznam, Yep)."""

from __future__ import annotations

import argparse
import json
import sys
import urllib.error
import urllib.request
from pathlib import Path
from xml.etree import ElementTree as ET

ROOT_DEFAULT = Path(__file__).resolve().parent.parent
DEFAULT_HOST = "www.imglabconverter.com"
DEFAULT_KEY = "45a01f69bc6f49759bbe931f352734c7"
INDEXNOW_ENDPOINT = "https://api.indexnow.org/indexnow"


def load_sitemap_urls(sitemap_path: Path) -> list[str]:
    tree = ET.parse(sitemap_path)
    root = tree.getroot()
    ns = {"sm": "http://www.sitemaps.org/schemas/sitemap/0.9"}
    urls = [el.text.strip() for el in root.findall(".//sm:loc", ns) if el.text]
    return urls


def main() -> int:
    parser = argparse.ArgumentParser(description="Submit sitemap URLs to IndexNow.")
    parser.add_argument("--dry-run", action="store_true", help="Print payload summary without sending.")
    parser.add_argument("--root", type=Path, default=ROOT_DEFAULT, help="Repository root directory.")
    parser.add_argument("--host", default=DEFAULT_HOST, help="Site hostname.")
    parser.add_argument("--key", default=DEFAULT_KEY, help="IndexNow API key.")
    args = parser.parse_args()

    root = args.root.resolve()
    key_file = root / f"{args.key}.txt"
    if not key_file.exists():
        print(f"ERROR: Verification file missing: {key_file}", file=sys.stderr)
        return 1

    urls = load_sitemap_urls(root / "sitemap.xml")
    if not urls:
        print("ERROR: No URLs found in sitemap.xml", file=sys.stderr)
        return 1

    payload = {
        "host": args.host,
        "key": args.key,
        "keyLocation": f"https://{args.host}/{args.key}.txt",
        "urlList": urls,
    }

    if args.dry_run:
        print(f"[DRY-RUN] Ready to submit {len(urls)} URLs to {INDEXNOW_ENDPOINT}")
        print(f"  host: {payload['host']}")
        print(f"  keyLocation: {payload['keyLocation']}")
        print(f"  sample URLs: {urls[:5]}")
        return 0

    body = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        INDEXNOW_ENDPOINT,
        data=body,
        headers={"Content-Type": "application/json; charset=utf-8"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            print(f"IndexNow accepted {len(urls)} URLs (HTTP {resp.status}).")
            return 0
    except urllib.error.HTTPError as err:
        detail = err.read().decode("utf-8", errors="replace")
        print(f"ERROR: IndexNow returned HTTP {err.code}: {detail}", file=sys.stderr)
        return 1
    except urllib.error.URLError as err:
        print(f"ERROR: Network error contacting IndexNow: {err.reason}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
