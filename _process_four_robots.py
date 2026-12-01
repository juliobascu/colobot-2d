"""Process 4 robot JPGs → 64x64 transparent PNGs in assets/drop."""
from __future__ import annotations

import sys
from collections import deque
from pathlib import Path

try:
    from PIL import Image
except ImportError:
    import subprocess

    subprocess.check_call([sys.executable, "-m", "pip", "install", "pillow"])
    from PIL import Image

SRC = Path(r"C:\Users\Jawy\.cursor\projects\f-colobot-new\assets")
DST = Path(r"F:\colobot new\assets\drop")
LOG = Path(r"F:\colobot new\_process_four_robots_log.txt")

STEMS = [
    "robot_builder",
    "robot_recycler",
    "robot_courier",
    "robot_healer",
]


def log(msg: str) -> None:
    with LOG.open("a", encoding="utf-8") as f:
        f.write(msg + "\n")
    print(msg, flush=True)


def is_near_white(r: int, g: int, b: int, thresh: int = 230) -> bool:
    return r > thresh and g > thresh and b > thresh


def soft_alpha(r: int, g: int, b: int, a: int) -> int:
    """Fade alpha for soft near-white edges (RGB mostly >200)."""
    if not (r > 200 and g > 200 and b > 200):
        return a
    brightness = (r + g + b) / 3.0
    t = (brightness - 200) / 55.0  # 0 at 200, ~1 at 255
    t = max(0.0, min(1.0, t))
    return int(a * (1.0 - t))


def remove_near_white_bg(im: Image.Image) -> Image.Image:
    """Remove near-white background connected to image edges (keeps white logos inside)."""
    rgba = im.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()

    visited = [[False] * w for _ in range(h)]
    q: deque[tuple[int, int]] = deque()

    def try_seed(x: int, y: int) -> None:
        r, g, b, a = px[x, y]
        if a == 0:
            return
        if is_near_white(r, g, b) or (r > 200 and g > 200 and b > 200):
            visited[y][x] = True
            q.append((x, y))

    for x in range(w):
        try_seed(x, 0)
        try_seed(x, h - 1)
    for y in range(h):
        try_seed(0, y)
        try_seed(w - 1, y)

    while q:
        x, y = q.popleft()
        r, g, b, a = px[x, y]
        if is_near_white(r, g, b):
            px[x, y] = (r, g, b, 0)
        else:
            px[x, y] = (r, g, b, soft_alpha(r, g, b, a))

        for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
            if nx < 0 or ny < 0 or nx >= w or ny >= h or visited[ny][nx]:
                continue
            nr, ng, nb, na = px[nx, ny]
            if na == 0:
                visited[ny][nx] = True
                continue
            # flood through near-white / soft fringe only
            if is_near_white(nr, ng, nb) or (nr > 200 and ng > 200 and nb > 200):
                visited[ny][nx] = True
                q.append((nx, ny))

    # also clear any remaining pure near-white that is fully enclosed? skip — protect logos
    return rgba


def crop_tight(im: Image.Image, pad: int = 4) -> Image.Image:
    bbox = im.getbbox()
    if not bbox:
        return im
    l, t, r, b = bbox
    l = max(0, l - pad)
    t = max(0, t - pad)
    r = min(im.width, r + pad)
    b = min(im.height, b + pad)
    return im.crop((l, t, r, b))


def fit_64(im: Image.Image) -> Image.Image:
    canvas_w = canvas_h = 64
    w, h = im.size
    if w == 0 or h == 0:
        return Image.new("RGBA", (canvas_w, canvas_h), (0, 0, 0, 0))
    scale = min(canvas_w / w, canvas_h / h)
    nw = max(1, int(round(w * scale)))
    nh = max(1, int(round(h * scale)))
    resized = im.resize((nw, nh), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (canvas_w, canvas_h), (0, 0, 0, 0))
    ox = (canvas_w - nw) // 2
    oy = (canvas_h - nh) // 2
    canvas.paste(resized, (ox, oy), resized)
    return canvas


def find_source(stem: str) -> Path | None:
    for ext in (".jpg", ".jpeg", ".png", ".JPG", ".JPEG", ".PNG"):
        p = SRC / f"{stem}{ext}"
        if p.is_file():
            return p
    if SRC.is_dir():
        for p in SRC.iterdir():
            if p.is_file() and p.stem.lower() == stem.lower():
                return p
    return None


def main() -> int:
    LOG.write_text("START\n", encoding="utf-8")
    DST.mkdir(parents=True, exist_ok=True)
    listed = sorted(p.name for p in SRC.iterdir()) if SRC.is_dir() else []
    log(f"SRC={SRC}")
    log(f"DST={DST}")
    log("SRC_FILES=" + ",".join(listed))

    ok = 0
    for stem in STEMS:
        src = find_source(stem)
        if src is None:
            log(f"MISSING {stem}")
            continue
        im = Image.open(src)
        rgba = remove_near_white_bg(im)
        cropped = crop_tight(rgba, pad=4)
        out = fit_64(cropped)
        out_path = DST / f"{stem}.png"
        out.save(out_path, "PNG")
        a0 = sum(1 for p in out.getdata() if p[3] == 0)
        log(
            f"OK {stem}.png size={out.size[0]}x{out.size[1]} mode={out.mode} "
            f"bytes={out_path.stat().st_size} cropped={cropped.size[0]}x{cropped.size[1]} "
            f"alpha0={a0} src={src.name}"
        )
        ok += 1

    log(f"DONE written={ok}/{len(STEMS)}")
    return 0 if ok == len(STEMS) else 1


if __name__ == "__main__":
    raise SystemExit(main())
