"""Quick check/fix for drop PNGs — run: python _fix_drop_pngs.py"""
from __future__ import annotations

import runpy
from pathlib import Path

HOOKS_SCRIPT = Path(__file__).resolve().parent / ".cursor" / "hooks" / "_fix_drop_pngs.py"

if __name__ == "__main__":
    runpy.run_path(str(HOOKS_SCRIPT), run_name="__main__")
