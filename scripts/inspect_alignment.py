#!/usr/bin/env python3
"""Compare the registered neutral and closed-eye poses against the source."""
import json
import argparse
from pathlib import Path
import numpy as np
from PIL import Image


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


def compose_registered(folder, blink=False, mouth='closed'):
    """Reassemble a cropped or full-canvas rig from the recorded mesh bounds."""
    layout = json.loads((folder/'layout.json').read_text(encoding='utf-8'))
    size = tuple(layout['canvas'])
    frame = Image.new('RGBA', size)
    for layer in layout['layers']:
        key = layer['id']
        if key.startswith('eye_') and blink != key.endswith('_closed'):
            continue
        if key.startswith('mouth_') and key != 'mouth_'+mouth:
            continue
        with Image.open(folder/(key+'.png')) as image:
            x0, y0, x1, y1 = (round(v*d) for v, d in zip(layer['bbox'], size * 2))
            if layer['cropped']:
                offset, expected = (x0, y0), (x1-x0, y1-y0)
            else:
                offset, expected = (0, 0), size
            if image.size != expected:
                raise ValueError('Texture dimensions differ from registration: ' + key)
            frame.alpha_composite(image, dest=offset)
    return frame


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

    registered = lay_dir/'v2' if (lay_dir/'v2/layout.json').is_file() else lay_dir
    if (registered/'layout.json').is_file():
        dressed = composite_rgba([np.asarray(compose_registered(registered))])
        undressed = composite_rgba([np.asarray(compose_registered(registered, blink=True, mouth='a'))])
        args.clothed_base = True
    else:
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
