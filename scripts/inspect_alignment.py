#!/usr/bin/env python3
"""
Agent Visual QC Tool:
Generates side-by-side `vs_source.png` (Original | Dressed | Undressed+Blink) and
300% zoomed `overlay_3x.png` around the face/chin/neck/collar so an AI Agent can
visually inspect pixel drift, jawline crispness, and collar/hand seams.
"""

import argparse
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw


def composite_rgba(layers, bg=(24, 18, 34)):
    h, w = layers[0].shape[:2]
    c = np.zeros((h, w, 3), dtype=np.float32)
    c[:] = bg
    for ly in layers:
        a = ly[..., 3:4].astype(np.float32) / 255.0
        c = c * (1.0 - a) + ly[..., :3].astype(np.float32) * a
    return Image.fromarray(np.clip(c, 0, 255).astype(np.uint8))


def load_rgba(path: Path):
    if not path.exists():
        return None
    return np.array(Image.open(path).convert("RGBA"))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--raw-dir", required=True)
    ap.add_argument("--layers-dir", required=True)
    ap.add_argument("--out-dir", required=True)
    ap.add_argument("--face-box", default="350,20,670,340", help="x0,y0,x1,y1 crop for face comparison")
    ap.add_argument("--clothed-base", action="store_true", help="Body base already includes the outfit; label the third panel accordingly")
    args = ap.parse_args()

    raw_dir = Path(args.raw_dir)
    lay_dir = Path(args.layers_dir)
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    src = Image.open(raw_dir / "source_2x3.png").convert("RGB")
    names_dressed = [
        "01_wings_tail.png", "02_back_hair.png", "03a_clothes_back.png",
        "03b_body_base.png", "03c_clothes_front.png", "04_head_base.png",
        "05_eye_open_L.png", "06_eye_open_R.png", "09_eyebrows.png",
        "10_mouth_closed.png", "12a_side_left.png", "12b_side_right.png", "12_front_hair.png",
    ]
    names_undressed = [
        "01_wings_tail.png", "02_back_hair.png", "03b_body_base.png",
        "04_head_base.png", "07_eye_closed_L.png", "08_eye_closed_R.png",
        "09_eyebrows.png", "11_mouth_open.png", "12a_side_left.png", "12b_side_right.png", "12_front_hair.png",
    ]

    dressed = composite_rgba([x for x in (load_rgba(lay_dir / n) for n in names_dressed) if x is not None])
    undressed = composite_rgba([x for x in (load_rgba(lay_dir / n) for n in names_undressed) if x is not None])

    box = tuple(int(v) for v in args.face_box.split(","))
    cw, ch = box[2] - box[0], box[3] - box[1]
    grid = Image.new("RGB", (cw * 3, ch))
    grid.paste(src.crop(box), (0, 0))
    grid.paste(dressed.crop(box), (cw, 0))
    grid.paste(undressed.crop(box), (cw * 2, 0))
    grid.save(out_dir / "vs_source.png")
    third="Clothed+Blink+OpenMouth" if args.clothed_base else "Undressed+Blink"
    (out_dir/'panels.txt').write_text(f"Source | Dressed | {third}\n")
    print(f"[qc] Saved {out_dir / 'vs_source.png'} (Source | Dressed | {third})")


if __name__ == "__main__":
    main()
