"""Green-key helper retained from the original Asuna asset pipeline."""
import numpy as np
from PIL import Image

def chroma_key_green(img: Image.Image) -> np.ndarray:
    """High-precision green chroma key removal with zero green fringe & edge despill."""
    rgba = np.array(img.convert("RGBA"), dtype=np.float32)
    r, g, b = rgba[..., 0], rgba[..., 1], rgba[..., 2]
    rb_max = np.maximum(r, b)
    green_excess = g - rb_max

    # Tight but smooth transition for crisp anime ink lines
    low_t = 14.0
    high_t = 82.0
    alpha = 1.0 - np.clip((green_excess - low_t) / (high_t - low_t), 0.0, 1.0)
    alpha = np.where(alpha < 0.04, 0.0, alpha)
    alpha = np.where(alpha > 0.97, 1.0, alpha)

    # Remove green color spill cleanly on boundary pixels
    spill = np.maximum(0.0, g - rb_max)
    g_clean = g - spill

    edge = (alpha > 0.04) & (alpha < 0.97)
    safe_a = np.where(edge, np.maximum(alpha, 0.22), 1.0)
    # Un-premultiply green background (0, 255, 0) from edge pixels
    r_out = np.where(edge, np.clip(r / safe_a, 0, 255), r)
    b_out = np.where(edge, np.clip(b / safe_a, 0, 255), b)
    g_out = np.where(edge, np.minimum(g_clean / safe_a, np.maximum(r_out, b_out)), g_clean)

    # Zero RGB where fully transparent so linear texture filtering never bleeds green
    vis = alpha > 0.0
    out = np.zeros_like(rgba, dtype=np.uint8)
    out[..., 0] = np.where(vis, np.clip(r_out, 0, 255), 0).astype(np.uint8)
    out[..., 1] = np.where(vis, np.clip(g_out, 0, 255), 0).astype(np.uint8)
    out[..., 2] = np.where(vis, np.clip(b_out, 0, 255), 0).astype(np.uint8)
    out[..., 3] = np.clip(alpha * 255.0, 0, 255).astype(np.uint8)
    return out
