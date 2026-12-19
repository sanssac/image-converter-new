#!/usr/bin/env python3
"""Legacy entrypoint delegating to scripts/build_site.py."""

import sys
from pathlib import Path

try:
    from scripts.build_site import build_all
except ImportError:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from build_site import build_all


def main() -> int:
    return build_all(Path(__file__).resolve().parent.parent, check_only=False)


if __name__ == "__main__":
    raise SystemExit(main())
