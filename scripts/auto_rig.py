#!/usr/bin/env python3
"""
Live2D-Style Auto-Rigging CLI Pipeline (Agent-Ready Open-Source Edition)

Subcommands:
  1) prep      Normalize any anime illustration onto a pure #000000 1024x1536 (2:3) canvas.
  2) generate  Generate 6~7 standardized part plates via OpenAI (/images/edits) or Gemini API.
               (Skip this step if your AI Agent generates the plates directly with its own tool!)
  3) build     Auto-align all plates with 0-pixel-drift gradient correlation, extract 13~14 RGBA
               layers, and auto-register the character into viewer/characters.js.

Zero secrets are hardcoded: pass API URL/Key/Model via CLI flags or environment variables.
"""

import argparse
import base64
import collections
import json
import os
import re
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

W, H = 1024, 1536


# =========================================================
# 1. 基础图像工具（去黑底、模糊、梯度互相关 0 漂移对齐）
# =========================================================
def blur_float(arr: np.ndarray, radius: float = 1.0) -> np.ndarray:
    if radius <= 0.05:
        return arr.astype(np.float32)
    im = Image.fromarray(np.clip(arr * 255.0, 0, 255).astype(np.uint8), mode="L")
    im = im.filter(ImageFilter.GaussianBlur(radius=radius))
    return np.array(im, dtype=np.float32) / 255.0


def dilate_mask(mask: np.ndarray, px: int = 1) -> np.ndarray:
    im = Image.fromarray((mask.astype(np.uint8) * 255), mode="L")
    im = im.filter(ImageFilter.MaxFilter(size=max(3, px * 2 + 1)))
    return np.array(im) > 127


def make_ellipse_weight(h: int, w: int, cx: float, cy: float, rx: float, ry: float, feather: float = 0.25) -> np.ndarray:
    yy, xx = np.mgrid[0:h, 0:w]
    d = np.sqrt(((xx - cx) / max(rx, 1.0)) ** 2 + ((yy - cy) / max(ry, 1.0)) ** 2)
    inner = max(0.0, 1.0 - feather)
    t = np.clip((1.0 - d) / max(feather, 1e-4), 0.0, 1.0)
    return (t * t * (3.0 - 2.0 * t)).astype(np.float32)


def extract_on_black(rgb: np.ndarray, edge_thresh: int = 15) -> np.ndarray:
    """边缘漫水黑底抠图：只移除连通到画布四边的纯黑背景，完整保留内部深色眼睛/衣服"""
    h, w, _ = rgb.shape
    dark = (rgb[..., 0] <= edge_thresh) & (rgb[..., 1] <= edge_thresh) & (rgb[..., 2] <= edge_thresh)
    is_bg = np.zeros((h, w), dtype=bool)
    q = collections.deque()

    for x in range(w):
        if dark[0, x] and not is_bg[0, x]:
            is_bg[0, x] = True
            q.append((0, x))
        if dark[h - 1, x] and not is_bg[h - 1, x]:
            is_bg[h - 1, x] = True
            q.append((h - 1, x))
    for y in range(h):
        if dark[y, 0] and not is_bg[y, 0]:
            is_bg[y, 0] = True
            q.append((y, 0))
        if dark[y, w - 1] and not is_bg[y, w - 1]:
            is_bg[y, w - 1] = True
            q.append((y, w - 1))

    while q:
        y, x = q.popleft()
        for ny, nx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
            if 0 <= ny < h and 0 <= nx < w and not is_bg[ny, nx] and dark[ny, nx]:
                is_bg[ny, nx] = True
                q.append((ny, nx))

    alpha = np.where(is_bg, 0.0, 1.0).astype(np.float32)
    near_bg = dilate_mask(is_bg, 1) & (~is_bg)
    lum = rgb.max(axis=2)
    alpha[near_bg] = np.clip((lum[near_bg] - edge_thresh * 0.5) / 24.0, 0.0, 1.0)

    rgba = np.zeros((h, w, 4), dtype=np.uint8)
    rgba[..., :3] = np.clip(rgb, 0, 255).astype(np.uint8)
    rgba[..., 3] = np.clip(alpha * 255.0, 0, 255).astype(np.uint8)
    return rgba


def compute_grad(rgb: np.ndarray) -> np.ndarray:
    g = rgb.mean(axis=2)
    gx = np.abs(np.diff(g, axis=1, prepend=g[:, :1]))
    gy = np.abs(np.diff(g, axis=0, prepend=g[:1, :]))
    return gx + gy


def find_best_shift(img_rgb: np.ndarray, ref_grad: np.ndarray, roi: tuple, max_dx: int = 20, max_dy: int = 14) -> tuple:
    """梯度互相关搜索：自动消除 AI 出图相对原图的 (dx, dy) 漂移"""
    x0, y0, x1, y1 = [int(round(v)) for v in roi]
    x0 = max(max_dx + 2, min(x0, W - max_dx - 20))
    y0 = max(max_dy + 2, min(y0, H - max_dy - 20))
    x1 = max(x0 + 16, min(x1, W - max_dx - 2))
    y1 = max(y0 + 16, min(y1, H - max_dy - 2))

    gi = compute_grad(img_rgb)
    gr = ref_grad[y0:y1:2, x0:x1:2]

    best = (1e18, 0, 0)
    for dy in range(-max_dy, max_dy + 1, 2):
        for dx in range(-max_dx, max_dx + 1, 2):
            patch = gi[y0 - dy:y1 - dy:2, x0 - dx:x1 - dx:2]
            err = float(np.mean(np.abs(patch - gr)))
            if err < best[0]:
                best = (err, dx, dy)

    _, cdx, cdy = best
    for dy in range(cdy - 2, cdy + 3):
        for dx in range(cdx - 2, cdx + 3):
            if abs(dx) > max_dx or abs(dy) > max_dy:
                continue
            patch = gi[y0 - dy:y1 - dy:2, x0 - dx:x1 - dx:2]
            err = float(np.mean(np.abs(patch - gr)))
            if err < best[0]:
                best = (err, dx, dy)
    return best[1], best[2]


def shift_rgb(arr: np.ndarray, dx: int, dy: int) -> np.ndarray:
    if dx == 0 and dy == 0:
        return arr.copy()
    out = np.zeros_like(arr)
    sy0, sy1 = max(0, -dy), min(H, H - dy)
    dy0, dy1 = max(0, dy), min(H, H + dy)
    sx0, sx1 = max(0, -dx), min(W, W - dx)
    dx0, dx1 = max(0, dx), min(W, W + dx)
    out[dy0:dy1, dx0:dx1] = arr[sy0:sy1, sx0:sx1]
    return out


def compute_bbox_norm(rgba: np.ndarray, pad_px: int = 10) -> list:
    ys, xs = np.where(rgba[..., 3] > 14)
    if len(xs) == 0:
        return [0.4, 0.4, 0.6, 0.6]
    x0 = max(0, int(xs.min()) - pad_px) / W
    y0 = max(0, int(ys.min()) - pad_px) / H
    x1 = min(W, int(xs.max()) + pad_px) / W
    y1 = min(H, int(ys.max()) + pad_px) / H
    return [round(x0, 4), round(y0, 4), round(x1, 4), round(y1, 4)]


# =========================================================
# 2. Subcommand: prep (标准化 1024x1536 纯黑底画布)
# =========================================================
def cmd_prep(args):
    im = Image.open(args.input).convert("RGBA")
    scale = min((W - 24) / im.width, (H - 24) / im.height)
    nw, nh = max(1, int(round(im.width * scale))), max(1, int(round(im.height * scale)))
    im_r = im.resize((nw, nh), Image.LANCZOS)
    arr = np.array(im_r, dtype=np.uint8)

    if args.auto_remove_bg:
        corners = [arr[0, 0], arr[0, -1], arr[-1, 0], arr[-1, -1]]
        opaque = [c[:3].astype(np.float32) for c in corners if c[3] > 230]
        if len(opaque) >= 3:
            mean_c = np.mean(opaque, axis=0)
            if mean_c.max() > 20 and max(np.abs(c - mean_c).sum() for c in opaque) < 55:
                diff = np.abs(arr[..., :3].astype(np.float32) - mean_c[None, None, :]).sum(axis=2) < 46
                vis = np.zeros((nh, nw), dtype=bool)
                q = collections.deque()
                for x in range(nw):
                    for y in (0, nh - 1):
                        if diff[y, x] and not vis[y, x]:
                            vis[y, x] = True
                            q.append((y, x))
                for y in range(nh):
                    for x in (0, nw - 1):
                        if diff[y, x] and not vis[y, x]:
                            vis[y, x] = True
                            q.append((y, x))
                while q:
                    y, x = q.popleft()
                    arr[y, x, 3] = 0
                    for ny, nx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
                        if 0 <= ny < nh and 0 <= nx < nw and not vis[ny, nx] and diff[ny, nx]:
                            vis[ny, nx] = True
                            q.append((ny, nx))

    canvas = np.zeros((H, W, 3), dtype=np.uint8)
    ox, oy = (W - nw) // 2, (H - nh) // 2
    a = arr[..., 3:4].astype(np.float32) / 255.0
    canvas[oy:oy + nh, ox:ox + nw] = np.clip(arr[..., :3].astype(np.float32) * a, 0, 255).astype(np.uint8)

    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(canvas, mode="RGB").save(out_path)
    print(f"[prep] Saved normalized 1024x1536 black-bg canvas -> {out_path}")


# =========================================================
# 3. Subcommand: generate (可选：调 OpenAI / Gemini 生图接口生成 6~7 张底图)
# =========================================================
PLATE_PROMPTS = {
    "plate_no_front_hair": (
        "Edit this exact anime character illustration on a pure #000000 black background. "
        "Remove ONLY the front bangs hair strands covering the forehead, eyebrows, and upper eyes, "
        "cleanly revealing the full forehead, complete eyebrows, and both eyes unobstructed. "
        "Keep the exact same pose, exact head/face pixel position, exact jawline, eyes, mouth, "
        "side hair, back hair, outfit, and pure #000000 black background with zero shift."
    ),
    "plate_blank_face": (
        "Edit this exact anime character illustration on a pure #000000 black background. "
        "Remove ALL front bangs over the forehead AND remove both eyes, both eyebrows, and the mouth, "
        "leaving a completely smooth clean anime face skin surface matching the original cheek skin tone. "
        "Keep the exact same head position, exact jawline outline, ears, accessories, outfit, and pure #000000 background."
    ),
    "plate_closed_openmouth": (
        "Edit this exact anime character illustration on a pure #000000 black background. "
        "Change ONLY the facial expression: make both eyes gently closed into clean curved happy anime eyelashes, "
        "and change the mouth into a cute open smiling anime mouth. Keep the exact same head position, bangs, "
        "jawline, body, outfit, and pure #000000 background with zero shift."
    ),
    "plate_back_hair": (
        "From this exact anime character illustration, isolate ONLY the long flowing back hair behind the head, "
        "neck, and shoulders on a pure #000000 black background. Remove the head, face, front bangs, body, clothes, "
        "and props so ONLY the full flowing back hair silhouette remains in the exact same scale and position."
    ),
    "plate_body_only": (
        "From this exact anime character illustration on a pure #000000 black background, remove the entire head, "
        "hair, hat/headpieces, and remove the outer outfit. Show ONLY the headless anime body from neck down to shoes "
        "wearing a clean tasteful fitted white camisole slip, preserving the exact same standing pose, limbs, shoes, "
        "and anime art style in the exact same position on pure #000000 black."
    ),
    "plate_clothes_drape": (
        "From this exact anime character illustration on a pure #000000 black background, isolate ONLY the complete "
        "outer outfit floating intact in the exact same pose and proportions as a Live2D clothing asset layer. "
        "Remove the head, hair, face, neck, bare skin arms/legs, and shoes so ONLY the outer outfit remains on pure #000000 black."
    ),
    "plate_wings_tail": (
        "From this exact anime character illustration on a pure #000000 black background, isolate ONLY the back "
        "accessories (wings, tail, or floating ornaments) in their exact original positions and scale. "
        "Remove the character head, hair, body, and clothes so ONLY those back accessories remain on pure #000000 black."
    ),
}


def cmd_generate(args):
    import requests

    base_url = (args.base_url or os.environ.get("IMAGE_API_BASE_URL", "")).strip().rstrip("/")
    api_key = (args.api_key or os.environ.get("IMAGE_API_KEY", "")).strip()
    model = (args.model or os.environ.get("IMAGE_API_MODEL", "")).strip()
    protocol = args.protocol

    if not api_key or not model:
        raise SystemExit("ERROR: Provide --api-key and --model (or set IMAGE_API_KEY / IMAGE_API_MODEL).")
    if protocol == "openai" and not base_url:
        raise SystemExit("ERROR: OpenAI protocol requires --base-url (or IMAGE_API_BASE_URL).")

    src_path = Path(args.source)
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    src_bytes = src_path.read_bytes()

    keys = [
        "plate_no_front_hair",
        "plate_blank_face",
        "plate_closed_openmouth",
        "plate_back_hair",
        "plate_body_only",
        "plate_clothes_drape",
    ]
    if args.wings_tail:
        keys.append("plate_wings_tail")

    for i, key in enumerate(keys, 1):
        target = out_dir / f"{key}.png"
        if target.exists() and not args.force:
            print(f"[generate {i}/{len(keys)}] Skip existing {target.name}")
            continue

        prompt = PLATE_PROMPTS[key]
        print(f"[generate {i}/{len(keys)}] Requesting {key} via {protocol}:{model}...")
        img_bytes = None
        for attempt in range(1, 4):
            try:
                if protocol == "gemini":
                    g_base = base_url or "https://generativelanguage.googleapis.com"
                    url = f"{g_base}/v1beta/models/{model.replace('models/', '')}:generateContent?key={api_key}"
                    payload = {
                        "contents": [{
                            "parts": [
                                {"text": prompt},
                                {"inline_data": {"mime_type": "image/png", "data": base64.b64encode(src_bytes).decode()}},
                            ]
                        }],
                        "generationConfig": {"responseModalities": ["IMAGE"], "imageConfig": {"aspectRatio": "2:3"}},
                    }
                    r = requests.post(url, json=payload, timeout=150)
                    r.raise_for_status()
                    for part in r.json()["candidates"][0]["content"]["parts"]:
                        inl = part.get("inlineData") or part.get("inline_data")
                        if inl and inl.get("data"):
                            img_bytes = base64.b64decode(inl["data"])
                            break
                else:
                    endpoint = base_url if re.search(r"/v\d+(beta\d*)?$", base_url) else f"{base_url}/v1"
                    r = requests.post(
                        f"{endpoint}/images/edits",
                        headers={"Authorization": f"Bearer {api_key}"},
                        files={"image": ("source_2x3.png", src_bytes, "image/png")},
                        data={"model": model, "prompt": prompt, "size": "1024x1536", "response_format": "b64_json"},
                        timeout=150,
                    )
                    r.raise_for_status()
                    item = r.json()["data"][0]
                    if "b64_json" in item:
                        img_bytes = base64.b64decode(item["b64_json"])
                    elif "url" in item:
                        img_bytes = requests.get(item["url"], timeout=60).content
                if img_bytes:
                    break
            except Exception as exc:
                print(f"  Attempt {attempt} failed: {exc}")
                if attempt < 3:
                    time.sleep(4 * attempt)

        if not img_bytes:
            raise SystemExit(f"ERROR: Failed to generate {key} after 3 attempts.")
        target.write_bytes(img_bytes)
        print(f"  Saved {target}")
        if i < len(keys):
            time.sleep(args.delay)


# =========================================================
# 4. Subcommand: build (0漂移梯度配准 + 13~14 层输出 + 自动注册到 viewer/characters.js)
# =========================================================
def load_rgb_1024(path: Path) -> np.ndarray:
    im = Image.open(path).convert("RGB")
    if im.size != (W, H):
        im = im.resize((W, H), Image.LANCZOS)
    return np.array(im, dtype=np.float32)


def default_landmarks() -> dict:
    return {
        "headPivot":   {"x": 0.515, "y": 0.205},
        "faceCenter":  {"x": 0.502, "y": 0.152},
        "faceRx":      0.078,
        "faceRy":      0.050,
        "bodyPivot":   {"x": 0.500, "y": 0.950},
        "eyeL":        {"x": 0.462, "y": 0.156, "rx": 0.030, "ry": 0.016},
        "eyeR":        {"x": 0.538, "y": 0.148, "rx": 0.031, "ry": 0.016},
        "browL":       {"x": 0.460, "y": 0.132},
        "browR":       {"x": 0.534, "y": 0.125},
        "mouth":       {"x": 0.506, "y": 0.180},
        "chinTip":     {"x": 0.508, "y": 0.202},
        "cheekL":      {"x": 0.464, "y": 0.172, "rx": 0.029, "ry": 0.013},
        "cheekR":      {"x": 0.542, "y": 0.165, "rx": 0.029, "ry": 0.013},
        "hairRootY":   0.072,
        "bangsRootY":  0.068,
        "ahogeMinY":   0.030,
        "ahogeMaxY":   0.065,
        "collarRimY":  0.214,
        "neckCenterX": 0.516,
        "neckHalfW":   0.0185,
        "chestCenter": {"x": 0.502, "y": 0.285},
        "chestL":      {"x": 0.468, "y": 0.287, "rx": 0.048, "ry": 0.033},
        "chestR":      {"x": 0.536, "y": 0.283, "rx": 0.050, "ry": 0.034},
        "sleeveL":     {"x0": 0.16, "x1": 0.44, "y0": 0.26, "y1": 0.65},
        "sleeveR":     {"x0": 0.56, "x1": 0.84, "y0": 0.26, "y1": 0.65},
        "skirt":       {"waistY": 0.36, "hemY": 0.88, "legX": 0.49},
    }


def register_into_characters_js(characters_js_path: Path, char_cfg: dict):
    text = characters_js_path.read_text(encoding="utf-8")
    # 检查是否已存在同 id 角色；若无则插入到数组末尾 `];` 之前
    if f"id: '{char_cfg['id']}'" in text or f'id: "{char_cfg["id"]}"' in text:
        print(f"[register] Character '{char_cfg['id']}' already exists in {characters_js_path}, skipping duplicate append.")
        return
    idx = text.rfind("];")
    if idx < 0:
        raise ValueError(f"Could not find closing '];' in {characters_js_path}")
    entry_json = json.dumps(char_cfg, ensure_ascii=False, indent=2)
    indented = "\n".join("  " + line for line in entry_json.splitlines())
    prefix = text[:idx].rstrip()
    if not prefix.endswith(",") and not prefix.endswith("["):
        prefix += ","
    updated = prefix + "\n" + indented + ",\n];\n"
    characters_js_path.write_text(updated, encoding="utf-8")
    print(f"[register] Registered '{char_cfg['name']}' ({char_cfg['id']}) into {characters_js_path}")


def cmd_build(args):
    raw_dir = Path(args.raw_dir)
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    lm = default_landmarks()
    if args.landmarks_json and Path(args.landmarks_json).exists():
        user_lm = json.loads(Path(args.landmarks_json).read_text(encoding="utf-8"))
        lm.update(user_lm.get("landmarks", user_lm))

    p_src = load_rgb_1024(raw_dir / "source_2x3.png")
    g_src = compute_grad(p_src)

    raw_nb = load_rgb_1024(raw_dir / "plate_no_front_hair.png")
    raw_blk = load_rgb_1024(raw_dir / "plate_blank_face.png")
    raw_ex = load_rgb_1024(raw_dir / "plate_closed_openmouth.png")
    raw_bh = load_rgb_1024(raw_dir / "plate_back_hair.png")
    raw_bd = load_rgb_1024(raw_dir / "plate_body_only.png")
    raw_cl = load_rgb_1024(raw_dir / "plate_clothes_drape.png")

    face_x, face_y = lm["faceCenter"]["x"] * W, lm["faceCenter"]["y"] * H
    chin_x, chin_y = lm["chinTip"]["x"] * W, lm["chinTip"]["y"] * H

    face_roi = (face_x - 75, face_y - 25, face_x + 75, chin_y + 12)
    body_roi = (W * 0.25, chin_y + 10, W * 0.75, H * 0.90)

    dx_nb, dy_nb = find_best_shift(raw_nb, g_src, face_roi, 20, 14)
    dx_bl, dy_bl = find_best_shift(raw_blk, g_src, (face_x - 75, face_y + 15, face_x + 75, chin_y + 12), 16, 12)
    dx_ex, dy_ex = find_best_shift(raw_ex, g_src, (face_x - 75, face_y + 15, face_x + 75, chin_y + 12), 14, 10)
    dx_cl, dy_cl = find_best_shift(raw_cl, g_src, body_roi, 24, 18)
    dx_bd, dy_bd = find_best_shift(raw_bd, g_src, body_roi, 24, 18)
    dx_bh, dy_bh = find_best_shift(raw_bh, g_src, (W * 0.12, H * 0.12, W * 0.88, H * 0.65), 26, 20)

    print(
        f"[align] 0-drift offsets: no_bang=({dx_nb:+d},{dy_nb:+d}) blank=({dx_bl:+d},{dy_bl:+d}) "
        f"expr=({dx_ex:+d},{dy_ex:+d}) cloth=({dx_cl:+d},{dy_cl:+d}) body=({dx_bd:+d},{dy_bd:+d})"
    )

    p_nb = shift_rgb(raw_nb, dx_nb, dy_nb)
    p_blk = shift_rgb(raw_blk, dx_bl, dy_bl)
    p_ex = shift_rgb(raw_ex, dx_ex, dy_ex)
    p_cl = shift_rgb(raw_cl, dx_cl, dy_cl)
    p_bd = shift_rgb(raw_bd, dx_bd, dy_bd)
    p_bh = shift_rgb(raw_bh, dx_bh, dy_bh)

    # 脸颊肤色色温校准
    cy0, cy1 = int(face_y + 16), int(face_y + 38)
    cx0, cx1 = int(face_x - 26), int(face_x + 26)
    ref_skin = p_src[cy0:cy1, cx0:cx1].mean(axis=(0, 1))
    p_blk_m = np.clip(p_blk + (ref_skin - p_blk[cy0:cy1, cx0:cx1].mean(axis=(0, 1))), 0, 255)
    p_nb_m = np.clip(p_nb + (ref_skin - p_nb[cy0:cy1, cx0:cx1].mean(axis=(0, 1))), 0, 255)
    p_ex_m = np.clip(p_ex + (ref_skin - p_ex[cy0:cy1, cx0:cx1].mean(axis=(0, 1))), 0, 255)

    yy, xx = np.mgrid[0:H, 0:W]
    prefix = args.public_prefix or f"assets/{args.char_id}/layers"
    layers_cfg = []

    def save_l(fname, rgba):
        Image.fromarray(rgba, mode="RGBA").save(out_dir / fname)
        bb = compute_bbox_norm(rgba, pad_px=10)
        print(f"  Saved {fname:24s} bbox={bb}")
        return bb

    # 1. 可选背饰/翅膀/尾巴
    wt_path = raw_dir / "plate_wings_tail.png"
    if wt_path.exists():
        rgba_wt = extract_on_black(load_rgb_1024(wt_path), edge_thresh=14)
        layers_cfg.append({
            "id": "wings_tail", "name": "翅膀・尾巴・背饰", "src": f"{prefix}/01_wings_tail.png",
            "deformType": "wings_tail", "cols": 28, "rows": 32, "bbox": save_l("01_wings_tail.png", rgba_wt),
        })

    # 2. 后发
    rgba_bh = extract_on_black(p_bh, edge_thresh=15)
    face_hole = make_ellipse_weight(H, W, face_x, face_y, 52, 52, 0.24)
    rgba_bh[..., 3] = np.clip(rgba_bh[..., 3] * (1.0 - face_hole), 0, 255).astype(np.uint8)
    layers_cfg.append({
        "id": "back_hair", "name": "后发长发", "src": f"{prefix}/02_back_hair.png",
        "deformType": "back_hair", "cols": 34, "rows": 38, "bbox": save_l("02_back_hair.png", rgba_bh),
    })

    # 3. 身体底图（带动漫描边与下巴暖阴影的无缝脖颈延展） + 衣服前后领壁分离
    rgba_bd = extract_on_black(p_bd, edge_thresh=14)
    rgba_cl = extract_on_black(p_cl, edge_thresh=13)

    neck_cx = lm["neckCenterX"] * W
    neck_hw = max(15.0, min(25.0, lm["neckHalfW"] * W))
    collar_y = lm["collarRimY"] * H
    neck_top = max(0, int(chin_y - 26))
    neck_bot = min(H - 1, int(collar_y + 26))
    neck_skin = p_src[int(chin_y + 2):int(chin_y + 14), int(neck_cx - 12):int(neck_cx + 12)].mean(axis=(0, 1))
    outline_col = neck_skin * np.array([0.44, 0.36, 0.35], dtype=np.float32)

    neck_ext = np.zeros((H, W), dtype=np.float32)
    outline_w = np.zeros((H, W), dtype=np.float32)
    for ny in range(neck_top, neck_bot + 1):
        t_dn = np.clip((ny - chin_y) / max(24.0, neck_bot - chin_y), 0.0, 1.0)
        w_cur = neck_hw + t_dn * 3.0
        bot_fade = 1.0 - np.clip((ny - (neck_bot - 12.0)) / 12.0, 0.0, 1.0)
        dx = np.abs(xx[ny] - neck_cx)
        neck_ext[ny] = np.clip((w_cur + 1.0 - dx) / 1.4, 0.0, 1.0) * bot_fade
        if ny < neck_bot - 6:
            outline_w[ny] = np.exp(-((dx - (w_cur - 0.6)) / 1.05) ** 2) * bot_fade

    chin_sh = np.exp(-(((xx - neck_cx) / (neck_hw * 0.95)) ** 2 + ((yy - chin_y) / 9.0) ** 2))
    v_shade = np.clip(0.91 + 0.09 * ((yy - chin_y) / max(24.0, neck_bot - chin_y)), 0.89, 1.0) - 0.11 * chin_sh
    h_shade = 1.0 - 0.06 * np.clip(np.abs(xx - neck_cx) / neck_hw, 0.0, 1.0) ** 2
    neck_col = neck_skin[None, None, :] * np.stack([
        v_shade * h_shade,
        (v_shade - 0.04 * chin_sh) * h_shade,
        (v_shade - 0.04 * chin_sh) * h_shade,
    ], axis=-1)
    ow = np.clip(outline_w * 0.82, 0.0, 0.88)[..., None]
    neck_col = neck_col * (1.0 - ow) + outline_col[None, None, :] * ow

    bd_a = rgba_bd[..., 3].astype(np.float32) / 255.0
    blend_n = np.clip(neck_ext * (1.0 - bd_a * np.clip((yy - (collar_y + 6.0)) / 10.0, 0.0, 1.0)), 0.0, 1.0)
    rgba_bd[..., :3] = np.clip(rgba_bd[..., :3] * (1.0 - blend_n[..., None]) + neck_col * blend_n[..., None], 0, 255).astype(np.uint8)
    rgba_bd[..., 3] = np.clip(np.maximum(bd_a, neck_ext) * 255.0, 0, 255).astype(np.uint8)

    # 立领内侧后领壁分离到 03a_clothes_back
    col_rim = collar_y - 0.14 * np.abs(xx - neck_cx)
    back_mask = (np.abs(xx - neck_cx) <= neck_hw * 1.75) & (yy >= chin_y - 6) & (yy < col_rim)
    back_w = blur_float(back_mask.astype(np.float32), radius=0.8)
    cl_a = rgba_cl[..., 3].astype(np.float32) / 255.0
    rgba_cl_back = rgba_cl.copy()
    rgba_cl_front = rgba_cl.copy()
    rgba_cl_back[..., 3] = np.clip(cl_a * back_w * 255.0, 0, 255).astype(np.uint8)
    rgba_cl_front[..., 3] = np.clip(cl_a * (1.0 - back_w) * 255.0, 0, 255).astype(np.uint8)

    layers_cfg.extend([
        {
            "id": "clothes_back", "name": "外衣后领衬（背后）", "src": f"{prefix}/03a_clothes_back.png",
            "deformType": "clothes_drape", "linkedTo": "clothes_front", "cols": 14, "rows": 14,
            "bbox": save_l("03a_clothes_back.png", rgba_cl_back), "hiddenInUI": True,
        },
        {
            "id": "body_base", "name": "身体（内搭・四肢・胸口）", "src": f"{prefix}/03b_body_base.png",
            "deformType": "body_base", "cols": 34, "rows": 56, "bbox": save_l("03b_body_base.png", rgba_bd),
        },
        {
            "id": "clothes_front", "name": "外衣服装（袖口・裙摆・饰品）", "src": f"{prefix}/03c_clothes_front.png",
            "deformType": "clothes_drape", "cols": 42, "rows": 60, "bbox": save_l("03c_clothes_front.png", rgba_cl_front),
        },
    ])

    # 4. 头部底图（锚定原图下颌线稿 + 色温一致的内颊 blank_face）
    src_a = extract_on_black(p_src, edge_thresh=14)[..., 3].astype(np.float32) / 255.0
    hrx = max(108.0, lm["faceRx"] * W * 1.48)
    hry = max(115.0, lm["faceRy"] * H * 1.68)
    head_union = np.maximum(
        make_ellipse_weight(H, W, face_x, face_y - hry * 0.22, hrx * 1.15, hry * 1.05, 0.14),
        make_ellipse_weight(H, W, face_x, face_y + 8.0, hrx * 0.96, hry * 0.95, 0.14),
    )
    head_zone = np.clip((head_union - 0.14) / 0.24, 0.0, 1.0)
    jaw_y = np.where(xx <= chin_x, chin_y - 0.45 * (chin_x - xx), chin_y - 0.80 * (xx - chin_x))
    neck_x = np.clip((xx - (chin_x - 8.0)) / 3.0, 0.0, 1.0) * np.clip(((neck_cx + neck_hw * 1.55) - xx) / 3.0, 0.0, 1.0)
    neck_cut = 1.0 - np.clip((yy - (jaw_y + 2.0)) / 1.6, 0.0, 1.0) * neck_x
    bot_fade = 1.0 - np.clip((yy - (chin_y + 24.0)) / 22.0, 0.0, 1.0)
    head_a = head_zone * src_a * neck_cut * bot_fade

    inner_skin = make_ellipse_weight(H, W, face_x, face_y + 6.0, lm["faceRx"] * W * 0.84, lm["faceRy"] * H * 0.88, 0.20)
    above_jaw = np.clip((jaw_y - 4.0 - yy) / 4.0, 0.0, 1.0)
    sb = inner_skin * above_jaw
    rgba_head = np.zeros((H, W, 4), dtype=np.uint8)
    rgba_head[..., :3] = np.clip(p_src * (1.0 - sb[..., None]) + p_blk_m * sb[..., None], 0, 255).astype(np.uint8)
    rgba_head[..., 3] = np.clip(head_a * 255.0, 0, 255).astype(np.uint8)

    layers_cfg.extend([
        {
            "id": "head_base", "name": "脸底・发饰・轮廓", "src": f"{prefix}/04_head_base.png",
            "deformType": "head_base", "surfaceZ": 0.0, "cols": 28, "rows": 26, "bbox": save_l("04_head_base.png", rgba_head),
        },
        {
            "id": "blush", "name": "害羞红晕", "procedural": "blush", "deformType": "blush",
            "surfaceZ": 0.015, "cols": 12, "rows": 8,
            "bbox": [round(face_x / W - 0.09, 4), round(face_y / H - 0.01, 4), round(face_x / W + 0.09, 4), round(face_y / H + 0.05, 4)],
        },
    ])

    # 5-12. 五官与前发
    def make_part(rgb_src, alpha_w):
        o = np.zeros((H, W, 4), dtype=np.uint8)
        o[..., :3] = np.clip(rgb_src, 0, 255).astype(np.uint8)
        o[..., 3] = np.clip(alpha_w * 255.0, 0, 255).astype(np.uint8)
        return o

    eLx, eLy = lm["eyeL"]["x"] * W, lm["eyeL"]["y"] * H
    eLrx, eLry = max(20.0, lm["eyeL"]["rx"] * W * 0.92), max(12.0, lm["eyeL"]["ry"] * H * 0.88)
    eRx, eRy = lm["eyeR"]["x"] * W, lm["eyeR"]["y"] * H
    eRrx, eRry = max(20.0, lm["eyeR"]["rx"] * W * 0.92), max(12.0, lm["eyeR"]["ry"] * H * 0.88)

    rgba_eyeL = make_part(p_nb_m, make_ellipse_weight(H, W, eLx, eLy, eLrx, eLry, 0.35))
    rgba_eyeR = make_part(p_nb_m, make_ellipse_weight(H, W, eRx, eRy, eRrx, eRry, 0.35))

    blk_lum, nb_lum, ex_lum = p_blk_m.mean(axis=2), p_nb_m.mean(axis=2), p_ex_m.mean(axis=2)
    ex_ink = blur_float(np.clip(((blk_lum - ex_lum) - 18.0) / 28.0, 0.0, 1.0), 0.45)
    rgba_cL = make_part(p_ex_m, make_ellipse_weight(H, W, eLx, eLy + 2, eLrx * 0.92, eLry * 0.72, 0.30) * ex_ink)
    rgba_cR = make_part(p_ex_m, make_ellipse_weight(H, W, eRx, eRy + 2, eRrx * 0.92, eRry * 0.72, 0.30) * ex_ink)

    br_ink = blur_float(np.clip(((blk_lum - nb_lum) - 14.0) / 24.0, 0.0, 1.0), 0.45)
    br_roi = np.clip(
        make_ellipse_weight(H, W, lm["browL"]["x"] * W, lm["browL"]["y"] * H, eLrx * 0.9, 9.0, 0.32)
        + make_ellipse_weight(H, W, lm["browR"]["x"] * W, lm["browR"]["y"] * H, eRrx * 0.9, 9.0, 0.32),
        0.0, 1.0
    )
    rgba_br = make_part(p_nb_m, br_roi * br_ink)

    mx, my = lm["mouth"]["x"] * W, lm["mouth"]["y"] * H
    mc_ink = blur_float(np.clip((np.linalg.norm(p_nb_m - p_blk_m, axis=2) - 10.0) / 18.0, 0.0, 1.0), 0.45)
    mo_ink = blur_float(np.clip((np.linalg.norm(p_ex_m - p_blk_m, axis=2) - 12.0) / 20.0, 0.0, 1.0), 0.45)
    rgba_mc = make_part(p_nb_m, make_ellipse_weight(H, W, mx, my, 16.0, 8.0, 0.32) * mc_ink)
    rgba_mo = make_part(p_ex_m, make_ellipse_weight(H, W, mx, my + 1, 20.0, 15.0, 0.25) * mo_ink)

    bang_roi = (
        make_ellipse_weight(H, W, face_x, face_y - lm["faceRy"] * H * 0.65, lm["faceRx"] * W * 1.05, lm["faceRy"] * H * 1.15, 0.20)
        * (1.0 - make_ellipse_weight(H, W, eLx, eLy + 2, eLrx * 0.95, eLry * 0.90, 0.25))
        * (1.0 - make_ellipse_weight(H, W, eRx, eRy + 2, eRrx * 0.95, eRry * 0.90, 0.25))
    )
    bang_diff = blur_float(np.clip((np.linalg.norm(p_src - p_nb_m, axis=2) - 18.0) / 26.0, 0.0, 1.0), 0.45)
    rgba_front = make_part(p_src, bang_roi * bang_diff)

    layers_cfg.extend([
        {"id": "eye_open_L", "name": "左眼（睁开）", "src": f"{prefix}/05_eye_open_L.png", "deformType": "eye_open_L", "surfaceZ": 0.04, "cols": 16, "rows": 12, "bbox": save_l("05_eye_open_L.png", rgba_eyeL)},
        {"id": "eye_open_R", "name": "右眼（睁开）", "src": f"{prefix}/06_eye_open_R.png", "deformType": "eye_open_R", "surfaceZ": 0.04, "cols": 16, "rows": 12, "bbox": save_l("06_eye_open_R.png", rgba_eyeR)},
        {"id": "eye_closed_L", "name": "左眼（闭合）", "src": f"{prefix}/07_eye_closed_L.png", "deformType": "eye_closed_L", "surfaceZ": 0.04, "cols": 12, "rows": 8, "bbox": save_l("07_eye_closed_L.png", rgba_cL), "hiddenInUI": True},
        {"id": "eye_closed_R", "name": "右眼（闭合）", "src": f"{prefix}/08_eye_closed_R.png", "deformType": "eye_closed_R", "surfaceZ": 0.04, "cols": 12, "rows": 8, "bbox": save_l("08_eye_closed_R.png", rgba_cR), "hiddenInUI": True},
        {"id": "eyebrows", "name": "眉毛", "src": f"{prefix}/09_eyebrows.png", "deformType": "eyebrows", "surfaceZ": 0.05, "cols": 18, "rows": 8, "bbox": save_l("09_eyebrows.png", rgba_br)},
        {"id": "mouth_closed", "name": "嘴巴", "src": f"{prefix}/10_mouth_closed.png", "deformType": "mouth_closed", "surfaceZ": 0.045, "cols": 10, "rows": 8, "bbox": save_l("10_mouth_closed.png", rgba_mc)},
        {"id": "mouth_open", "name": "嘴巴（张开）", "src": f"{prefix}/11_mouth_open.png", "deformType": "mouth_open", "surfaceZ": 0.045, "cols": 12, "rows": 10, "bbox": save_l("11_mouth_open.png", rgba_mo), "hiddenInUI": True},
        {"id": "front_hair", "name": "前发刘海", "src": f"{prefix}/12_front_hair.png", "deformType": "front_hair", "surfaceZ": 0.025, "cols": 26, "rows": 24, "bbox": save_l("12_front_hair.png", rgba_front)},
    ])

    char_cfg = {
        "id": args.char_id,
        "name": args.char_name,
        "aspect": round(W / H, 6),
        "chestOnClothes": True,
        "camera": {
            "bust": {"x": 0.0, "y": -0.44, "zoom": 1.72},
            "full": {"x": 0.0, "y": 0.0, "zoom": 0.94},
        },
        "landmarks": {k: v for k, v in lm.items() if k not in ("chinTip", "collarRimY", "neckCenterX", "neckHalfW")},
        "layers": layers_cfg,
    }
    (out_dir / "character.json").write_text(json.dumps(char_cfg, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[build] Wrote {out_dir / 'character.json'}")

    if args.register_js:
        register_into_characters_js(Path(args.register_js), char_cfg)


def main():
    p = argparse.ArgumentParser(description="Live2D-Style Auto-Rigging CLI")
    sub = p.add_subparsers(dest="cmd", required=True)

    p_prep = sub.add_parser("prep", help="Pad & normalize source character image to 1024x1536 pure black canvas")
    p_prep.add_argument("--input", required=True)
    p_prep.add_argument("--output", required=True)
    p_prep.add_argument("--auto-remove-bg", action="store_true", default=True)
    p_prep.set_defaults(func=cmd_prep)

    p_gen = sub.add_parser("generate", help="Generate 6~7 standardized part plates via OpenAI or Gemini API")
    p_gen.add_argument("--source", required=True, help="Path to normalized 1024x1536 source_2x3.png")
    p_gen.add_argument("--out-dir", required=True)
    p_gen.add_argument("--protocol", choices=["openai", "gemini"], default="openai")
    p_gen.add_argument("--base-url", default="")
    p_gen.add_argument("--api-key", default="")
    p_gen.add_argument("--model", default="")
    p_gen.add_argument("--wings-tail", action="store_true")
    p_gen.add_argument("--delay", type=float, default=2.5)
    p_gen.add_argument("--force", action="store_true")
    p_gen.set_defaults(func=cmd_generate)

    p_bld = sub.add_parser("build", help="Auto-align plates, extract 13~14 RGBA layers, and register into viewer")
    p_bld.add_argument("--char-id", required=True)
    p_bld.add_argument("--char-name", required=True)
    p_bld.add_argument("--raw-dir", required=True)
    p_bld.add_argument("--out-dir", required=True)
    p_bld.add_argument("--landmarks-json", default="")
    p_bld.add_argument("--public-prefix", default="")
    p_bld.add_argument("--register-js", default="", help="Optional path to viewer/characters.js for auto registration")
    p_bld.set_defaults(func=cmd_build)

    args = p.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
