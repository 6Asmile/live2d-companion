---
name: live2d-auto-rig
description: Turn any single anime character illustration into an interactive WebGL2 Live2D-style rig with hair/clothes/chest physics, detachable clothing, locked 3D facial turning, and pixel-accurate multi-layer extraction. Use when a user provides a character image and asks to rig, animate, or add a character to the Live2D viewer.
---

# Live2D-Style Auto-Rigging Skill (Agent SOP)

This skill guides an AI Agent (Antigravity, Claude Code, Cursor, Codex, etc.) to convert **any single anime character illustration** into a 13–14 layer WebGL2 interactive Live2D-style model inside `viewer/`.

## End-to-End Agent Workflow

### Step 1: Normalize to Pure `#000000` 2:3 Canvas (`1024x1536`)
**CRITICAL**: Always pre-pad the character onto a pure `#000000` `1024x1536` canvas BEFORE generating edit plates. Passing raw non-2:3 portrait images directly to image-edit models causes severe aspect-ratio cropping and 10–25px facial drift.

```bash
python scripts/auto_rig.py prep --input <user_image> --output work/<char_id>/raw/source_2x3.png --auto-remove-bg
```

### Step 2: Inspect the Normalized Image & Measure Landmarks
Read `work/<char_id>/raw/source_2x3.png` directly with your vision capability and save `work/<char_id>/landmarks.json` with normalized `[0, 1]` coordinates:
- `eyeL`, `eyeR` (viewer's left/right eye center + `rx`, `ry`), `browL`, `browR`, `mouth`, `chinTip`
- `faceCenter`, `headPivot`, `neckCenterX`, `neckHalfW`, `collarRimY`
- `chestCenter`, `chestL`, `chestR`, `sleeveL`, `sleeveR`, `skirt`, `bodyPivot`

### Step 3: Generate 6 (or 7) Standardized Edit Plates
Choose whichever image-editing tool you have access to:
- **Option A — Agent's Built-in Image Generator** (e.g., NanoBanana 3 / Gemini / ChatGPT Image tool): edit `source_2x3.png` into the 6 plates below and save them into `work/<char_id>/raw/`.
- **Option B — External OpenAI-Compatible or Gemini API**:
```bash
python scripts/auto_rig.py generate \
  --source work/<char_id>/raw/source_2x3.png \
  --out-dir work/<char_id>/raw \
  --protocol openai \
  --base-url "$IMAGE_API_BASE_URL" \
  --api-key "$IMAGE_API_KEY" \
  --model "$IMAGE_API_MODEL"
```
Add `--wings-tail` if the character has wings, a tail, or floating back accessories.

Required plates in `work/<char_id>/raw/`:
1. `plate_no_front_hair.png` — remove ONLY front bangs covering forehead/brows/eyes; keep everything else pixel-locked.
2. `plate_blank_face.png` — remove bangs + eyes + brows + mouth, leaving clean cheek-matched skin.
3. `plate_closed_openmouth.png` — gently closed happy curved lashes + open smiling mouth.
4. `plate_back_hair.png` — ONLY flowing back hair on pure `#000000`.
5. `plate_body_only.png` — headless body wearing tasteful fitted inner slip/camisole from neck to shoes on `#000000`.
6. `plate_clothes_drape.png` — ONLY the complete outer outfit floating in the exact same pose on `#000000`.
7. *(Optional)* `plate_wings_tail.png` — ONLY wings/tail/floating back ornaments on `#000000`.

### Step 4: Auto-Align, Extract 13–14 Layers & Auto-Register
Run the automated 0-drift pixel builder:
```bash
python scripts/auto_rig.py build \
  --char-id <char_id> \
  --char-name "<显示名称>" \
  --raw-dir work/<char_id>/raw \
  --out-dir viewer/assets/<char_id>/layers \
  --landmarks-json work/<char_id>/landmarks.json \
  --register-js viewer/characters.js
```

### Step 5: Mandatory Visual QC (Never Skip!)
Generate the side-by-side comparison strip and inspect it with `read_file`:
```bash
python scripts/inspect_alignment.py \
  --raw-dir work/<char_id>/raw \
  --layers-dir viewer/assets/<char_id>/layers \
  --out-dir work/<char_id>/qc
```
Inspect `work/<char_id>/qc/vs_source.png` (`Source | Dressed | Undressed+Blink`) against these **6 ironclad quality checks**:
1. **Zero facial drift**: Both eyes, brows, and mouth match the original `source_2x3.png` position (no eye floating onto side hair).
2. **Full crisp eyes**: White sclera & iris highlights are 100% preserved (never threshold-dropped into squinty eyes).
3. **Crisp anime jawline & chin**: Original dark V-chin/jawline outline is intact (never melted or horizontally chopped).
4. **Standing collar & neck depth**: Neck emerges naturally from inside the collar (front collar on `03c_clothes_front.png`, inner back collar wall on `03a_clothes_back.png`, anime-outlined neck on `03b_body_base.png`).
5. **No peeking undergarments or misaligned hands**: Undressed body shoulders/straps stay tucked behind outer dress; hands holding props/cuffs align cleanly with cuffs.
6. **Live browser verification**: Start `python -m http.server 8765` in `viewer/`, verify 0 console/network errors, test `脸部 X = ±25°` (eyes/brows/mouth/bangs locked inside face), and test dragging clothes to detach & restore!
