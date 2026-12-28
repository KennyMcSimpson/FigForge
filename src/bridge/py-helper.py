#!/usr/bin/env python3
"""
FigForge Optional Python Helper (Zero-Server Batch Worker)
Supports deterministic subcommands via JSON stdin/stdout (single-shot EOF exit, zero daemon):
  1. mathtext   : Batch-render TeX math formulas to pure vector SVG paths (stix) + transparent PNG fallback
  2. procedural : Generate high-resolution smooth scientific raster inserts (Morlet spectrogram, MNE-style scalp topomap)
  3. squint     : True 3-second squint test (multi-scale Gaussian blur + pure-numpy BFS blob metrics + side-by-side PNG)
  4. pdf        : Native matplotlib vector PDF fallback from Scene IR
  5. batch      : Run multiple subcommands inside one Python process and exit immediately
"""
import base64
from collections import deque
import io
import json
import math
import os
import re
import sys

MAX_STDIN_BYTES = 32 * 1024 * 1024
MAX_MATHTEXT_ITEMS = 256
MAX_BATCH_OPS = 64
MAX_IMAGE_BYTES = 16 * 1024 * 1024
ARROW_HEAD_LEN = 5.8
ARROW_HEAD_HALF_W = 2.25
ARROW_TRIM_LEN = 4.2


def ensure_utf8_stdio():
    try:
        sys.stdin.reconfigure(encoding="utf-8")
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8")
    except Exception:
        pass


def cmd_mathtext(payload):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.figure import Figure
    from matplotlib.backends.backend_svg import FigureCanvasSVG
    from matplotlib.backends.backend_agg import FigureCanvasAgg

    plt.rcParams["mathtext.fontset"] = "stix"
    plt.rcParams["svg.fonttype"] = "path"
    plt.rcParams["font.family"] = "STIXGeneral"

    items = payload.get("items", [])
    if not isinstance(items, list):
        return {"ok": False, "error": "mathtext payload 'items' must be a list"}
    if len(items) > MAX_MATHTEXT_ITEMS:
        return {"ok": False, "error": f"mathtext items count ({len(items)}) exceeds maximum limit ({MAX_MATHTEXT_ITEMS})"}
    results = {}

    for item in items:
        if not isinstance(item, dict) or "id" not in item:
            continue
        item_id = str(item["id"])
        tex = str(item.get("tex", "")).strip()
        if not tex:
            continue
        if not (tex.startswith("$") and tex.endswith("$")):
            tex_expr = f"${tex}$"
        else:
            tex_expr = tex
        try:
            raw_fs = float(item.get("fontSize", 11))
            font_size = max(4.0, min(96.0, raw_fs)) if math.isfinite(raw_fs) else 11.0
        except Exception:
            font_size = 11.0
        color = str(item.get("color", "#1C2A33"))

        try:
            fig = Figure(figsize=(8, 1.2), dpi=150)
            fig.patch.set_alpha(0.0)
            FigureCanvasSVG(fig)
            fig.text(0.02, 0.5, tex_expr, fontsize=font_size, color=color, va="center", ha="left")
            buf_svg = io.BytesIO()
            fig.savefig(buf_svg, format="svg", transparent=True, bbox_inches="tight", pad_inches=0.02)
            svg_str = buf_svg.getvalue().decode("utf-8")

            vb_match = re.search(r'viewBox="([^"]+)"', svg_str)
            vb = [0.0, 0.0, 100.0, 16.0]
            if vb_match:
                vb = [float(v) for v in vb_match.group(1).split()]

            safe_prefix = re.sub(r"[^a-zA-Z0-9_-]", "_", item_id)
            svg_ns = re.sub(r'\bid="([^"]+)"', lambda m: f'id="ffm_{safe_prefix}_{m.group(1)}"', svg_str)
            svg_ns = re.sub(
                r'(?<![A-Za-z0-9_-])(xlink:href|href)="#([^"]+)"',
                lambda m: f'{m.group(1)}="#ffm_{safe_prefix}_{m.group(2)}"',
                svg_ns,
            )
            svg_ns = re.sub(r'url\(#([^)]+)\)', lambda m: f'url(#ffm_{safe_prefix}_{m.group(1)})', svg_ns)

            inner_match = re.search(r"<svg[^>]*>(.*)</svg>", svg_ns, flags=re.DOTALL)
            inner_svg = inner_match.group(1).strip() if inner_match else ""
            inner_svg = re.sub(r"<metadata>.*?</metadata>", "", inner_svg, flags=re.DOTALL)

            png_b64 = ""
            if payload.get("includePng", True):
                fig_png = Figure(figsize=(8, 1.2), dpi=240)
                fig_png.patch.set_alpha(0.0)
                FigureCanvasAgg(fig_png)
                fig_png.text(0.02, 0.5, tex_expr, fontsize=font_size, color=color, va="center", ha="left")
                buf_png = io.BytesIO()
                fig_png.savefig(buf_png, format="png", transparent=True, bbox_inches="tight", pad_inches=0.02, dpi=240)
                png_b64 = base64.b64encode(buf_png.getvalue()).decode("ascii")

            results[item_id] = {
                "ok": True,
                "viewBox": vb,
                "widthPt": round(vb[2], 2),
                "heightPt": round(vb[3], 2),
                "innerSvg": inner_svg,
                "standaloneSvg": svg_str,
                "pngBase64": png_b64,
            }
        except Exception as exc:
            results[item_id] = {"ok": False, "error": str(exc)}

    return {"ok": True, "engine": "matplotlib-stix-path", "results": results}


def _lut_rgba(name, values):
    import numpy as np
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.colors import LinearSegmentedColormap

    if name == "batlow":
        # Authentic Fabio Crameri batlow perceptual sequential stops
        cmap = LinearSegmentedColormap.from_list(
            "ff_batlow",
            ["#011959", "#194366", "#466D69", "#818A56", "#C69D5E", "#F7B787", "#FDE8D7"],
            N=256,
        )
    elif name == "vik":
        cmap = LinearSegmentedColormap.from_list(
            "ff_vik",
            ["#001260", "#1E619A", "#8AB7D4", "#EAE6DF", "#DCAA80", "#B85A34", "#590007"],
            N=256,
        )
    else:
        cmap_map = {
            "viridis": "viridis",
            "magma": "magma",
            "inferno": "inferno",
            "rdbu": "RdBu_r",
            "coolwarm": "coolwarm",
        }
        cmap = plt.get_cmap(cmap_map.get(name, "viridis"))
    rgba = (cmap(np.clip(values, 0.0, 1.0)) * 255.0).astype(np.uint8)
    return rgba


def _safe_int(val, default, lo, hi):
    try:
        if val is None or isinstance(val, bool):
            return default
        f = float(val)
        if not math.isfinite(f):
            return default
        return max(lo, min(hi, int(round(f))))
    except Exception:
        return default


def cmd_procedural(payload):
    """
    Generate smooth, high-resolution publication raster fields (Morlet spectrogram, MNE-style scalp topomap)
    so biosignal figures have smooth interpolated heatmaps instead of blocky mosaic rectangles.
    """
    import numpy as np
    from PIL import Image

    items = payload.get("items", [])
    if not isinstance(items, list):
        items = []
    results = {}

    for idx, item in enumerate(items):
        if not isinstance(item, dict):
            continue
        item_id = str(item.get("id") or f"item_{idx}")
        try:
            kind = str(item.get("kind", ""))
            seed = _safe_int(item.get("seed"), 42, 0, 0x7FFFFFFF) & 0xFFFFFFFF
            rng = np.random.default_rng(seed)

            if kind == "spectrogram":
                w = _safe_int(item.get("widthPx"), 260, 120, 400)
                h = _safe_int(item.get("heightPx"), 130, 80, 260)
                cmap_name = str(item.get("colormap", "viridis"))
                xs = np.linspace(0.0, 1.0, w)[None, :]
                ys = np.linspace(1.0, 0.0, h)[:, None]

                # Realistic 1/f cortical background + localized Alpha (10 Hz) & Beta (22 Hz) event bursts
                field = np.broadcast_to(0.22 * np.exp(-ys * 2.4), (h, w)).copy()
                field += 0.72 * np.exp(-(((xs - 0.48) / 0.20) ** 2 + ((ys - 0.30) / 0.13) ** 2))
                field += 0.48 * np.exp(-(((xs - 0.58) / 0.16) ** 2 + ((ys - 0.56) / 0.11) ** 2))
                field += 0.24 * np.exp(-(((xs - 0.22) / 0.15) ** 2 + ((ys - 0.16) / 0.10) ** 2))
                # Subtle smooth organic texture (optional scipy fast path, pure-numpy fallback)
                raw_noise = rng.normal(0.0, 0.09, size=(h, w))
                try:
                    from scipy.ndimage import gaussian_filter
                    noise = gaussian_filter(raw_noise, sigma=(3.0, 6.0))
                except ImportError:
                    noise = _np_gaussian_filter2d(raw_noise, sigma=(3.0, 6.0))
                field = np.clip(field + noise, 0.02, 1.0)
                rgba = _lut_rgba(cmap_name, field)
                img = Image.fromarray(rgba, mode="RGBA")
                buf = io.BytesIO()
                img.save(buf, format="PNG", optimize=True)
                results[item_id] = {
                    "ok": True,
                    "dataUri": "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii"),
                }

            elif kind == "topomap":
                size = _safe_int(item.get("sizePx"), 220, 120, 320)
                focus = str(item.get("focus", "motor"))
                cmap_name = str(item.get("colormap", "rdbu"))
                grid = np.linspace(-1.05, 1.05, size)
                xx, yy = np.meshgrid(grid, grid)
                rr = np.hypot(xx, yy)

                # Realistic dipole scalp potential field in [-1, 1]
                if focus == "frontal":
                    z = 0.92 * np.exp(-(((xx) / 0.42) ** 2 + ((yy + 0.44) / 0.36) ** 2)) - 0.58 * np.exp(-(((xx) / 0.55) ** 2 + ((yy - 0.42) / 0.42) ** 2))
                elif focus == "occipital":
                    z = 0.94 * np.exp(-(((xx) / 0.48) ** 2 + ((yy - 0.48) / 0.32) ** 2)) - 0.52 * np.exp(-(((xx) / 0.50) ** 2 + ((yy + 0.35) / 0.42) ** 2))
                else:
                    # Contralateral motor imagery dipole (C3 positive / C4 negative)
                    z = 0.95 * np.exp(-(((xx + 0.42) / 0.36) ** 2 + ((yy + 0.04) / 0.40) ** 2)) - 0.88 * np.exp(-(((xx - 0.42) / 0.36) ** 2 + ((yy + 0.02) / 0.40) ** 2))

                norm = np.clip((z + 1.0) * 0.5, 0.0, 1.0)
                rgba = _lut_rgba(cmap_name, norm)

                # Subtle contour iso-lines baked cleanly inside scalp disc
                levels = [-0.65, -0.35, 0.0, 0.35, 0.65]
                contour_mask = np.zeros_like(z, dtype=bool)
                for lv in levels:
                    contour_mask |= np.abs(z - lv) < 0.016
                inside = rr <= 0.985
                rgba[contour_mask & inside, :3] = (rgba[contour_mask & inside, :3] * 0.78).astype(np.uint8)

                # Smooth antialiased circular alpha mask at head boundary
                alpha = np.clip((1.0 - rr) / 0.025, 0.0, 1.0)
                rgba[:, :, 3] = (alpha * 255.0).astype(np.uint8)

                img = Image.fromarray(rgba, mode="RGBA")
                buf = io.BytesIO()
                img.save(buf, format="PNG", optimize=True)
                results[item_id] = {
                    "ok": True,
                    "dataUri": "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii"),
                }
            elif kind in ("spatial-field", "region-mask"):
                # Publication-grade continuous 2D spatial feature / depth / attention field (VGGT / DINOv2 / ViT style)
                w = _safe_int(item.get("widthPx"), 180, 64, 360)
                h = _safe_int(item.get("heightPx"), 180, 64, 360)
                focus = str(item.get("focus", "global"))
                cmap_name = str(item.get("colormap", "batlow"))
                seed = _safe_int(item.get("seed"), 42, 0, 1000000)
                rng = np.random.default_rng(seed)

                xs = np.linspace(0.0, 1.0, w)[None, :]
                ys = np.linspace(0.0, 1.0, h)[:, None]

                if kind == "spatial-field":
                    # Smooth multi-scale depth / semantic scene structure (like VGGT depth maps / DINO feature maps)
                    z = (
                        0.52 * np.exp(-(((xs - 0.36) / 0.24) ** 2 + ((ys - 0.42) / 0.28) ** 2))
                        + 0.46 * np.exp(-(((xs - 0.70) / 0.22) ** 2 + ((ys - 0.56) / 0.24) ** 2))
                        + 0.28 * np.exp(-(((xs - 0.50) / 0.35) ** 2 + ((ys - 0.24) / 0.16) ** 2))
                        + 0.12 * np.sin(xs * 9.0 + ys * 5.0) * np.exp(-((ys - 0.55) ** 2) * 3.0)
                        + 0.18 * ys
                    )
                    z = np.clip((z - z.min()) / max(1e-6, z.max() - z.min()), 0.0, 1.0)
                    # Subtle crisp isoline elevation highlights for scientific depth feel
                    iso = np.exp(-(((z * 7.0) % 1.0 - 0.5) / 0.055) ** 2) * 0.06
                    z = np.clip(z + iso, 0.0, 1.0)
                    rgb = _lut_rgba(cmap_name, z)[:, :, :3]
                else:
                    # Clean academic regional spatial attention map on crisp off-white/slate field
                    centers = {
                        "r1": (0.34, 0.26, 0.22, 0.18),
                        "r2": (0.52, 0.46, 0.26, 0.20),
                        "r3": (0.28, 0.66, 0.22, 0.22),
                        "r4": (0.70, 0.64, 0.24, 0.22),
                        "global": (0.50, 0.48, 0.34, 0.30),
                    }
                    cx, cy, sx, sy = centers.get(focus, (0.50, 0.48, 0.26, 0.22))
                    # Soft structural base field (grayscale scientific scene backdrop)
                    base = (
                        0.38 * np.exp(-(((xs - 0.36) / 0.28) ** 2 + ((ys - 0.42) / 0.30) ** 2))
                        + 0.32 * np.exp(-(((xs - 0.68) / 0.24) ** 2 + ((ys - 0.58) / 0.26) ** 2))
                        + 0.14 * ys
                    )
                    base = np.clip(base, 0.0, 1.0)
                    bg_luma = 244.0 - 46.0 * base
                    bg = np.repeat(bg_luma[:, :, None], 3, axis=2)

                    # Soft Gaussian attention hotspot tinted with region accent
                    att = np.exp(-(((xs - cx) / sx) ** 2 + ((ys - cy) / sy) ** 2))
                    att2 = 0.28 * np.exp(-(((xs - (1.0 - cx) * 0.85) / (sx * 1.1)) ** 2 + ((ys - cy) / (sy * 1.1)) ** 2))
                    heat = np.clip(att + att2 + 0.02 * rng.standard_normal((h, w)), 0.0, 1.0)
                    accent_map = {
                        "r1": np.array([142.0, 38.0, 36.0]),
                        "r2": np.array([173.0, 54.0, 42.0]),
                        "r3": np.array([196.0, 82.0, 48.0]),
                        "r4": np.array([212.0, 126.0, 62.0]),
                        "global": np.array([43.0, 91.0, 132.0]),
                    }
                    col = accent_map.get(focus, np.array([176.0, 58.0, 46.0]))
                    alpha_m = np.power(heat, 0.9) * 0.86
                    rgb = np.clip(bg * (1.0 - alpha_m[:, :, None]) + col[None, None, :] * alpha_m[:, :, None], 0, 255).astype(np.uint8)

                rgba = np.concatenate([rgb, np.full((h, w, 1), 255, dtype=np.uint8)], axis=2)
                img = Image.fromarray(rgba, mode="RGBA")
                buf = io.BytesIO()
                img.save(buf, format="PNG", optimize=True)
                results[item_id] = {
                    "ok": True,
                    "dataUri": "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii"),
                }
            elif kind in ("figure-rgb", "figure-part"):
                # Studio-shaded realistic walking human silhouette + smooth anatomical parsing heatmap overlay
                w = _safe_int(item.get("widthPx"), 140, 80, 260)
                h = _safe_int(item.get("heightPx"), 260, 120, 420)
                part = str(item.get("focus", "all"))
                xs = np.linspace(-1.0, 1.0, w)[None, :]
                ys = np.linspace(-1.0, 1.0, h)[:, None]

                def _capsule_sdf(ax, ay, bx, by, r):
                    pax, pay = xs - ax, ys - ay
                    bax, bay = bx - ax, by - ay
                    denom = max(1e-6, bax * bax + bay * bay)
                    t = np.clip((pax * bax + pay * bay) / denom, 0.0, 1.0)
                    return np.hypot(pax - bax * t, pay - bay * t) - r

                def _smin(a, b, k=0.08):
                    h_s = np.maximum(k - np.abs(a - b), 0.0) / max(k, 1e-6)
                    return np.minimum(a, b) - h_s * h_s * k * 0.25

                # Organic human proportions in subtle natural walking stance (back-3/4 pedestrian Re-ID view)
                d_head = (np.hypot((xs + 0.01) / 0.195, (ys + 0.725) / 0.138) - 1.0) * 0.16
                d_neck = _capsule_sdf(0.0, -0.59, 0.0, -0.49, 0.088)
                d_chest = _capsule_sdf(0.0, -0.42, 0.0, -0.14, 0.275)
                d_shoulders = _capsule_sdf(-0.22, -0.41, 0.22, -0.40, 0.155)
                d_waist = _capsule_sdf(0.0, -0.14, 0.01, 0.06, 0.245)
                d_torso = _smin(_smin(d_chest, d_shoulders, 0.12), d_waist, 0.10)

                d_l_uarm = _capsule_sdf(-0.34, -0.39, -0.42, -0.13, 0.105)
                d_r_uarm = _capsule_sdf(0.34, -0.38, 0.43, -0.11, 0.105)
                d_l_larm = _capsule_sdf(-0.42, -0.13, -0.44, 0.13, 0.078)
                d_r_larm = _capsule_sdf(0.43, -0.11, 0.48, 0.14, 0.078)

                d_l_uleg = _capsule_sdf(-0.145, 0.06, -0.185, 0.44, 0.138)
                d_r_uleg = _capsule_sdf(0.145, 0.06, 0.215, 0.43, 0.135)
                d_l_lleg = _capsule_sdf(-0.185, 0.44, -0.195, 0.80, 0.092)
                d_r_lleg = _capsule_sdf(0.215, 0.43, 0.265, 0.77, 0.090)
                d_l_shoe = _capsule_sdf(-0.195, 0.80, -0.23, 0.85, 0.072)
                d_r_shoe = _capsule_sdf(0.265, 0.77, 0.31, 0.81, 0.070)

                d_uarm = np.minimum(d_l_uarm, d_r_uarm)
                d_larm = np.minimum(d_l_larm, d_r_larm)
                d_uleg = np.minimum(d_l_uleg, d_r_uleg)
                d_lleg = _smin(np.minimum(d_l_lleg, d_r_lleg), np.minimum(d_l_shoe, d_r_shoe), 0.05)

                parts_d = {
                    "head": d_head,
                    "torso": _smin(d_torso, d_neck, 0.07),
                    "u-arm": d_uarm,
                    "l-arm": d_larm,
                    "u-leg": d_uleg,
                    "l-leg": d_lleg,
                }
                # Smooth-blended organic full body silhouette (no blocky robot seams!)
                d_upper = _smin(_smin(parts_d["torso"], d_head, 0.05), _smin(d_uarm, d_larm, 0.06), 0.07)
                d_lower = _smin(d_uleg, d_lleg, 0.06)
                d_body = _smin(d_upper, d_lower, 0.08)

                body_mask = np.clip(-d_body / 0.028, 0.0, 1.0)
                depth = np.clip(-d_body * 3.4, 0.0, 1.0) ** 0.78
                gy_d, gx_d = np.gradient(depth)
                nx, ny, nz = -gx_d * 14.0, -gy_d * 14.0, np.ones_like(depth)
                nlen = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6
                # Subtle natural top-left daylight + soft fabric fold modulation
                light = np.clip((nx * (-0.38) + ny * (-0.32) + nz * 0.86) / nlen, 0.28, 1.0)
                fold = 0.045 * np.sin(xs * 14.0 + ys * 5.0) * np.exp(-((ys + 0.15) ** 2) * 3.0)
                shade = np.clip(0.56 + 0.44 * light + fold, 0.35, 1.08)
                # Subtle ground contact shadow
                ground_sh = np.exp(-(((xs - 0.03) / 0.42) ** 2 + ((ys - 0.86) / 0.065) ** 2)) * 0.26

                if kind == "figure-rgb":
                    # Soft sunlit street/pavement surveillance bokeh backdrop
                    horizon = 1.0 / (1.0 + np.exp(-10.0 * (ys + 0.12)))
                    bg_r = (168.0 - 18.0 * np.sin(xs * 3.2)) * (1.0 - horizon) + (192.0 - 20.0 * ys) * horizon
                    bg_g = (176.0 - 14.0 * np.cos(xs * 2.6)) * (1.0 - horizon) + (190.0 - 18.0 * ys) * horizon
                    bg_b = (164.0 - 12.0 * np.sin(xs * 2.1)) * (1.0 - horizon) + (182.0 - 16.0 * ys) * horizon
                    rgb = np.stack([bg_r, bg_g, bg_b], axis=2) * (1.0 - ground_sh[:, :, None])

                    # Natural Re-ID pedestrian wardrobe (burgundy polo/t-shirt, charcoal shorts, realistic skin, dark hair & sneakers)
                    skin = np.array([196.0, 152.0, 126.0])
                    shirt = np.array([144.0, 46.0, 44.0])
                    shorts = np.array([62.0, 68.0, 78.0])
                    hair = np.array([34.0, 30.0, 30.0])
                    shoe = np.array([46.0, 50.0, 56.0])

                    fg = np.broadcast_to(skin, (h, w, 3)).copy()
                    fg[(d_head < 0.012) & (ys < -0.66)] = hair
                    shirt_mask = np.clip(-np.minimum(d_torso, d_uarm) / 0.03, 0.0, 1.0)
                    short_mask = np.clip(-d_uleg / 0.03, 0.0, 1.0) * (ys < 0.44)
                    shoe_mask = np.clip(-np.minimum(d_l_shoe, d_r_shoe) / 0.025, 0.0, 1.0)
                    fg = fg * (1.0 - shirt_mask[:, :, None]) + shirt * shirt_mask[:, :, None]
                    fg = fg * (1.0 - short_mask[:, :, None]) + shorts * short_mask[:, :, None]
                    fg = fg * (1.0 - shoe_mask[:, :, None]) + shoe * shoe_mask[:, :, None]
                    fg *= shade[:, :, None]
                    out = rgb * (1.0 - body_mask[:, :, None]) + fg * body_mask[:, :, None]
                else:
                    # Clean desaturated academic editorial studio silhouette (Frame 00:56)
                    bg_val = 243.0 - 6.0 * ys
                    bg = np.repeat(bg_val[:, :, None], 3, axis=2) * (1.0 - 0.55 * ground_sh[:, :, None])
                    # Neutral desaturated clothing luminance contrast (gives photo-like realism on gray cutouts!)
                    luma = np.full((h, w), 178.0)
                    luma[(d_head < 0.012) & (ys < -0.66)] = 92.0
                    luma[np.minimum(d_torso, d_uarm) < 0.008] = 148.0
                    luma[(d_uleg < 0.008) & (ys < 0.44)] = 118.0
                    fg_gray = (luma * shade)[:, :, None]
                    out = bg * (1.0 - body_mask[:, :, None]) + np.repeat(fg_gray, 3, axis=2) * body_mask[:, :, None]

                    # Warm anatomical palette matched exactly to the 6-part barcode ramp below
                    part_colors = {
                        "head":  np.array([124.0, 40.0, 44.0]),
                        "torso": np.array([156.0, 44.0, 40.0]),
                        "u-arm": np.array([182.0, 62.0, 46.0]),
                        "l-arm": np.array([198.0, 88.0, 52.0]),
                        "u-leg": np.array([208.0, 114.0, 58.0]),
                        "l-leg": np.array([216.0, 140.0, 74.0]),
                    }
                    if part == "all":
                        # Soft full semantic parsing map (all 6 parts cleanly tinted)
                        for pname, pcol in part_colors.items():
                            pm = np.clip(-parts_d[pname] / 0.045, 0.0, 1.0) * body_mask
                            out = out * (1.0 - 0.68 * pm[:, :, None]) + (pcol * (0.76 + 0.30 * light[:, :, None])) * (0.68 * pm[:, :, None])
                    elif part in parts_d:
                        # Feathered Gaussian-like attention/confidence mask over active anatomical part
                        pm = np.clip((-parts_d[part] + 0.015) / 0.085, 0.0, 1.0) * body_mask
                        pcol = part_colors[part]
                        glow = np.power(pm, 0.82)
                        out = out * (1.0 - 0.80 * glow[:, :, None]) + (pcol * (0.78 + 0.34 * light[:, :, None])) * (0.80 * glow[:, :, None])

                rgba = np.concatenate([np.clip(out, 0, 255).astype(np.uint8), np.full((h, w, 1), 255, dtype=np.uint8)], axis=2)
                img = Image.fromarray(rgba, mode="RGBA")
                buf = io.BytesIO()
                img.save(buf, format="PNG", optimize=True)
                results[item_id] = {
                    "ok": True,
                    "dataUri": "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii"),
                }
            else:
                results[item_id] = {"ok": False, "error": f"Unknown procedural kind: {kind}"}
        except Exception as exc:
            results[item_id] = {"ok": False, "error": str(exc)}

    return {"ok": True, "engine": "numpy-pil", "results": results}


def _np_gaussian_filter2d(arr, sigma=(3.0, 6.0)):
    """Pure-numpy separable 2D Gaussian blur (edge-padded) avoiding scipy hard dependency."""
    import numpy as np

    out = np.asarray(arr, dtype=np.float64)
    sy, sx = float(sigma[0]), float(sigma[1])
    for axis, s in ((0, sy), (1, sx)):
        if s <= 0.0:
            continue
        radius = max(1, int(math.ceil(3.0 * s)))
        offsets = np.arange(-radius, radius + 1, dtype=np.float64)
        kernel = np.exp(-0.5 * (offsets / s) ** 2)
        kernel /= np.sum(kernel)
        pad_width = [(0, 0), (0, 0)]
        pad_width[axis] = (radius, radius)
        padded = np.pad(out, pad_width, mode="edge")
        acc = np.zeros_like(out)
        n = out.shape[axis]
        for k_idx, weight in enumerate(kernel):
            if axis == 0:
                acc += weight * padded[k_idx:k_idx + n, :]
            else:
                acc += weight * padded[:, k_idx:k_idx + n]
        out = acc
    return out


def _count_connected_blobs_8(binary_mask, min_blob_px):
    """Pure-numpy + deque 8-connected component BFS on a small boolean thumbnail."""
    h, w = binary_mask.shape
    visited = [[False] * w for _ in range(h)]
    grid = binary_mask.tolist()
    blob_sizes = []
    neighbors = (
        (-1, -1), (-1, 0), (-1, 1),
        (0, -1),           (0, 1),
        (1, -1),  (1, 0),  (1, 1),
    )
    for r in range(h):
        row = grid[r]
        vrow = visited[r]
        for c in range(w):
            if not row[c] or vrow[c]:
                continue
            vrow[c] = True
            q = deque([(r, c)])
            size = 0
            while q:
                cr, cc = q.popleft()
                size += 1
                for dr, dc in neighbors:
                    nr = cr + dr
                    nc = cc + dc
                    if 0 <= nr < h and 0 <= nc < w and not visited[nr][nc] and grid[nr][nc]:
                        visited[nr][nc] = True
                        q.append((nr, nc))
            if size >= min_blob_px:
                blob_sizes.append(size)
    blob_sizes.sort(reverse=True)
    return blob_sizes


def cmd_squint(payload):
    from PIL import Image, ImageFilter, ImageDraw
    import numpy as np

    Image.MAX_IMAGE_PIXELS = 40_000_000
    image_path = payload["imagePath"]
    comparison_path = payload.get("comparisonPath")
    img = Image.open(image_path).convert("RGB")
    w, h = img.size
    arr = np.asarray(img, dtype=np.float32)

    is_white = (arr[:, :, 0] > 240) & (arr[:, :, 1] > 240) & (arr[:, :, 2] > 236)
    whitespace_ratio = float(np.mean(is_white))

    cmax = np.max(arr, axis=2)
    cmin = np.min(arr, axis=2)
    chroma = (cmax - cmin) / np.maximum(cmax, 1.0)
    non_white = ~is_white
    chromatic_mask = non_white & (chroma > 0.16) & (cmax > 35)
    chromatic_ratio = float(np.mean(chromatic_mask))

    hue_bins_active = 0
    if np.sum(chromatic_mask) > 50:
        r = arr[:, :, 0][chromatic_mask]
        g = arr[:, :, 1][chromatic_mask]
        b = arr[:, :, 2][chromatic_mask]
        mx = np.maximum(np.maximum(r, g), b)
        mn = np.minimum(np.minimum(r, g), b)
        delta = np.maximum(mx - mn, 1e-5)
        hue = np.zeros_like(mx)
        m_r = mx == r
        m_g = (mx == g) & (~m_r)
        m_b = (~m_r) & (~m_g)
        hue[m_r] = (60.0 * ((g[m_r] - b[m_r]) / delta[m_r])) % 360.0
        hue[m_g] = 60.0 * ((b[m_g] - r[m_g]) / delta[m_g]) + 120.0
        hue[m_b] = 60.0 * ((r[m_b] - g[m_b]) / delta[m_b]) + 240.0
        hist, _ = np.histogram(hue, bins=12, range=(0, 360))
        total_c = float(np.sum(hist))
        hue_bins_active = int(np.sum((hist / max(total_c, 1.0)) >= 0.04))

    diag = math.hypot(w, h)
    sigma_squint = max(8.0, diag * 0.0105)
    blurred_squint = img.filter(ImageFilter.GaussianBlur(radius=sigma_squint))
    b_arr = np.asarray(blurred_squint, dtype=np.float32)

    salience = (255.0 - np.min(b_arr, axis=2)) / 255.0
    thresh = max(0.08, float(np.percentile(salience, 78)))

    # Pure-numpy 8-connected BFS on a ~160px wide thumbnail (zero scipy dependency, fast & deterministic)
    thumb_w = max(1, min(w, 160))
    thumb_h = max(1, int(round(h * (thumb_w / max(w, 1)))))
    sal_u8 = np.clip(salience * 255.0, 0.0, 255.0).astype(np.uint8)
    sal_thumb = np.asarray(
        Image.fromarray(sal_u8, mode="L").resize((thumb_w, thumb_h), Image.BILINEAR),
        dtype=np.float32,
    ) / 255.0
    binary_thumb = sal_thumb > thresh

    scale_area = (w * h) / float(max(thumb_w * thumb_h, 1))
    min_blob_px = max(25, int(w * h * 0.0015))
    min_blob_thumb = max(1, int(math.ceil(min_blob_px / max(scale_area, 1.0))))
    thumb_blobs = _count_connected_blobs_8(binary_thumb, min_blob_thumb)
    blob_sizes = [int(round(cnt * scale_area)) for cnt in thumb_blobs]
    salient_blobs = len(blob_sizes)

    col_energy = np.mean(salience, axis=0)
    row_energy = np.mean(salience, axis=1)
    col_span_active = float(np.mean(col_energy > (np.max(col_energy) * 0.18 + 1e-6)))
    row_span_active = float(np.mean(row_energy > (np.max(row_energy) * 0.18 + 1e-6)))
    dominant_blob_share = float(sum(blob_sizes[:3]) / max(sum(blob_sizes), 1)) if blob_sizes else 0.0

    score = 100.0
    notes = []
    if whitespace_ratio < 0.35:
        score -= 22.0
        notes.append(f"Low whitespace ({whitespace_ratio:.0%}); canvas feels overcrowded under squint.")
    elif whitespace_ratio < 0.48:
        score -= 8.0
        notes.append(f"Moderate whitespace ({whitespace_ratio:.0%}); extra breathing room would clarify hierarchy.")

    if salient_blobs > 10:
        score -= min(28.0, (salient_blobs - 10) * 3.5)
        notes.append(f"Fragmented squint field ({salient_blobs} disconnected blobs); primary spine breaks into color blocks.")
    elif salient_blobs > 6:
        score -= (salient_blobs - 6) * 2.5
        notes.append(f"Slightly busy squint field ({salient_blobs} focal clusters).")
    elif salient_blobs == 0:
        score -= 30.0
        notes.append("Squint salience collapsed to empty canvas; contrast too faint.")

    if hue_bins_active > 5:
        score -= min(20.0, (hue_bins_active - 4) * 5.0)
        notes.append(f"Too many competing chromatic hue bands ({hue_bins_active}); prune to 2-3 semantic hues.")

    if dominant_blob_share < 0.55 and salient_blobs > 3:
        score -= 10.0
        notes.append(f"Top-3 squint clusters hold only {dominant_blob_share:.0%} of visual mass (weak hierarchy).")

    score = max(0.0, min(100.0, round(score, 1)))
    verdict = "PASS" if score >= 78 else ("WARN" if score >= 60 else "FAIL")

    if comparison_path:
        pad = 24
        header = 44
        out_w = w * 2 + pad * 3
        out_h = h + header + pad * 2
        comp = Image.new("RGB", (out_w, out_h), (248, 250, 252))
        comp.paste(img, (pad, header + pad // 2))
        comp.paste(blurred_squint, (w + pad * 2, header + pad // 2))
        draw = ImageDraw.Draw(comp)
        draw.text((pad, 14), "ORIGINAL RENDER", fill=(28, 42, 51))
        draw.text(
            (w + pad * 2, 14),
            f"3-SECOND SQUINT VIEW (score={score}/100, blobs={salient_blobs}, whitespace={whitespace_ratio:.0%}, {verdict})",
            fill=(185, 28, 28) if verdict == "FAIL" else (28, 42, 51),
        )
        os.makedirs(os.path.dirname(os.path.abspath(comparison_path)), exist_ok=True)
        tmp_path = comparison_path + f".{os.getpid()}.tmp.png"
        comp.save(tmp_path, format="PNG")
        os.replace(tmp_path, comparison_path)

    return {
        "ok": True,
        "widthPx": w,
        "heightPx": h,
        "sigmaSquint": round(sigma_squint, 2),
        "whitespaceRatio": round(whitespace_ratio, 4),
        "chromaticRatio": round(chromatic_ratio, 4),
        "activeHueBands": hue_bins_active,
        "salientBlobs": salient_blobs,
        "dominantClusterShare": round(dominant_blob_share, 4),
        "horizontalCoverage": round(col_span_active, 4),
        "verticalCoverage": round(row_span_active, 4),
        "score": score,
        "verdict": verdict,
        "notes": notes,
        "comparisonPath": comparison_path or None,
    }


def _parse_mpl_linestyle(dash):
    if not dash:
        return "-"
    if dash is True:
        return "--"
    if isinstance(dash, (list, tuple)):
        nums = []
        for v in dash:
            try:
                f = float(v)
                if math.isfinite(f) and f > 0:
                    nums.append(f)
            except Exception:
                pass
        if len(nums) >= 2:
            return (0, tuple(nums))
        if len(nums) == 1:
            return (0, (nums[0], nums[0]))
        return "-"
    if isinstance(dash, str):
        raw = dash.strip().lower()
        if not raw or raw in ("none", "solid", "-"):
            return "-"
        if raw in ("dot", "dotted", ":"):
            return ":"
        if raw in ("dash-dot", "dashdot", "-."):
            return "-."
        if raw in ("long", "long-dash", "longdash", "lgdash"):
            return (0, (8.0, 3.0))
        if raw in ("dash", "dashed", "--"):
            return "--"
        parts = [p for p in re.split(r"[,\s]+", raw) if p]
        nums = []
        all_numeric = len(parts) > 0
        for p in parts:
            try:
                f = float(p)
                if math.isfinite(f) and f > 0:
                    nums.append(f)
            except Exception:
                all_numeric = False
        if len(nums) >= 2:
            return (0, tuple(nums))
        if len(nums) == 1:
            return (0, (nums[0], nums[0]))
        return "-" if all_numeric else "--"
    return "--"


def _arrow_head_polygon(tip_x, tip_y, from_x, from_y, length=ARROW_HEAD_LEN, half_w=ARROW_HEAD_HALF_W):
    dx = tip_x - from_x
    dy = tip_y - from_y
    seg_len = math.hypot(dx, dy)
    if seg_len < 0.001:
        return [
            (tip_x, tip_y),
            (tip_x - length, tip_y - half_w),
            (tip_x - length * 0.72, tip_y),
            (tip_x - length, tip_y + half_w),
        ]
    ux = dx / seg_len
    uy = dy / seg_len
    bx = tip_x - ux * length
    by = tip_y - uy * length
    nx = tip_x - ux * (length * 0.72)
    ny = tip_y - uy * (length * 0.72)
    px = -uy * half_w
    py = ux * half_w
    return [
        (tip_x, tip_y),
        (bx + px, by + py),
        (nx, ny),
        (bx - px, by - py),
    ]


def _trim_path_cmds(pcmds, shrink_start, shrink_end):
    cmds = [dict(c) for c in pcmds if isinstance(c, dict)]
    if len(cmds) < 2:
        return cmds
    if shrink_end > 0:
        last = cmds[-1]
        prev = cmds[-2]
        if last.get("op") in ("L", "Q", "C") and "x" in last and "y" in last:
            if last.get("op") == "C":
                ref_x, ref_y = float(last.get("x2", last["x"])), float(last.get("y2", last["y"]))
            elif last.get("op") == "Q":
                ref_x, ref_y = float(last.get("cx", last["x"])), float(last.get("cy", last["y"]))
            else:
                ref_x, ref_y = float(prev.get("x", last["x"])), float(prev.get("y", last["y"]))
            dx = float(last["x"]) - ref_x
            dy = float(last["y"]) - ref_y
            seg_len = math.hypot(dx, dy) or 1.0
            s = min(shrink_end, seg_len * 0.45)
            last["x"] = float(last["x"]) - (dx / seg_len) * s
            last["y"] = float(last["y"]) - (dy / seg_len) * s
    if shrink_start > 0:
        first = cmds[0]
        second = cmds[1]
        if first.get("op") == "M" and "x" in first and "y" in first:
            if second.get("op") == "C":
                ref_x, ref_y = float(second.get("x1", first["x"])), float(second.get("y1", first["y"]))
            elif second.get("op") == "Q":
                ref_x, ref_y = float(second.get("cx", first["x"])), float(second.get("cy", first["y"]))
            else:
                ref_x, ref_y = float(second.get("x", first["x"])), float(second.get("y", first["y"]))
            dx = ref_x - float(first["x"])
            dy = ref_y - float(first["y"])
            seg_len = math.hypot(dx, dy) or 1.0
            s = min(shrink_start, seg_len * 0.45)
            first["x"] = float(first["x"]) + (dx / seg_len) * s
            first["y"] = float(first["y"]) + (dy / seg_len) * s
    return cmds


def _trim_points(pts, shrink_start, shrink_end):
    out = [[float(p[0]), float(p[1])] for p in pts]
    if len(out) < 2:
        return out
    if shrink_end > 0:
        p_prev, p_tip = out[-2], out[-1]
        dx = p_tip[0] - p_prev[0]
        dy = p_tip[1] - p_prev[1]
        seg_len = math.hypot(dx, dy) or 1.0
        s = min(shrink_end, seg_len * 0.35)
        out[-1] = [p_tip[0] - (dx / seg_len) * s, p_tip[1] - (dy / seg_len) * s]
    if shrink_start > 0:
        p_start, p_next = out[0], out[1]
        dx = p_next[0] - p_start[0]
        dy = p_next[1] - p_start[1]
        seg_len = math.hypot(dx, dy) or 1.0
        s = min(shrink_start, seg_len * 0.35)
        out[0] = [p_start[0] + (dx / seg_len) * s, p_start[1] + (dy / seg_len) * s]
    return out


def _estimate_text_width_pt(text, font_size):
    s = str(text or "")
    units = 0.0
    for ch in s:
        if ord(ch) > 0x2E80:
            units += 1.0
        elif ch in "ABCDEFGHIJKLMNOPQRSTUVWXYZWM":
            units += 0.66
        elif ch in "ilI.,:;!|'":
            units += 0.28
        elif ch == " ":
            units += 0.3
        else:
            units += 0.53
    return units * font_size


def cmd_pdf(payload):
    """Direct matplotlib vector PDF fallback from Scene IR."""
    import matplotlib
    matplotlib.use("Agg")
    from matplotlib.figure import Figure
    from matplotlib.backends.backend_pdf import FigureCanvasPdf
    from matplotlib.patches import FancyBboxPatch, Polygon, Ellipse, PathPatch
    from matplotlib.path import Path as MplPath
    from matplotlib.lines import Line2D

    matplotlib.rcParams["mathtext.fontset"] = "stix"
    matplotlib.rcParams["pdf.fonttype"] = 42
    matplotlib.rcParams["ps.fonttype"] = 42

    scene = payload["scene"]
    out_path = payload["outputPath"]
    w_pt = float(scene["canvas"]["width"])
    h_pt = float(scene["canvas"]["height"])

    fig = Figure(figsize=(w_pt / 72.0, h_pt / 72.0), dpi=72)
    FigureCanvasPdf(fig)
    ax = fig.add_axes([0, 0, 1, 1])
    ax.set_xlim(0, w_pt)
    ax.set_ylim(h_pt, 0)
    ax.axis("off")
    fig.patch.set_facecolor(scene["theme"].get("canvas", "#FFFFFF"))

    z_cursor = [1.0]

    def next_z():
        val = z_cursor[0]
        z_cursor[0] += 0.01
        return val

    def clamp_alpha(v):
        try:
            a = float(v)
        except Exception:
            return 1.0
        if not math.isfinite(a):
            return 1.0
        return max(0.0, min(1.0, a))

    def resolve_font_family(cmd):
        cmd_fam = str(cmd.get("fontFamily", "")).lower()
        prefer_sans = bool((scene.get("theme", {}).get("style") or {}).get("preferSans", False))
        if any(k in cmd_fam for k in ("helvetica", "arial", "segoe", "sans-serif")):
            return "DejaVu Sans"
        if any(k in cmd_fam for k in ("times", "stix", "georgia", "serif")):
            return "STIXGeneral"
        return "DejaVu Sans" if prefer_sans else "STIXGeneral"

    def draw_cmd(cmd):
        ctype = cmd.get("type")
        if ctype == "rect":
            fill = cmd.get("fill", "none")
            stroke = cmd.get("stroke", "none")
            rw = float(cmd["w"])
            rh = float(cmd["h"])
            rx = max(0.0, min(float(cmd.get("rx", 0) or 0), rw / 2.0, rh / 2.0))
            patch = FancyBboxPatch(
                (cmd["x"], cmd["y"]),
                rw,
                rh,
                boxstyle=f"round,pad=0,rounding_size={rx}",
                facecolor="none" if fill == "none" else fill,
                edgecolor="none" if stroke == "none" else stroke,
                linewidth=float(cmd.get("strokeWidth", 1.0)),
                linestyle=_parse_mpl_linestyle(cmd.get("dash")),
                alpha=clamp_alpha(cmd.get("opacity", 1.0)),
                zorder=next_z(),
            )
            ax.add_patch(patch)
        elif ctype == "polygon":
            pts = cmd.get("points") or []
            if len(pts) < 3:
                return
            fill = cmd.get("fill", "none")
            stroke = cmd.get("stroke", "none")
            poly = Polygon(
                pts,
                closed=True,
                facecolor="none" if fill == "none" else fill,
                edgecolor="none" if stroke == "none" else stroke,
                linewidth=float(cmd.get("strokeWidth", 1.0)),
                linestyle=_parse_mpl_linestyle(cmd.get("dash")),
                alpha=clamp_alpha(cmd.get("opacity", 1.0)),
                zorder=next_z(),
            )
            ax.add_patch(poly)
        elif ctype == "ellipse":
            fill = cmd.get("fill", "none")
            stroke = cmd.get("stroke", "none")
            el = Ellipse(
                (cmd["cx"], cmd["cy"]),
                cmd["rx"] * 2,
                cmd["ry"] * 2,
                facecolor="none" if fill == "none" else fill,
                edgecolor="none" if stroke == "none" else stroke,
                linewidth=float(cmd.get("strokeWidth", 1.0)),
                linestyle=_parse_mpl_linestyle(cmd.get("dash")),
                alpha=clamp_alpha(cmd.get("opacity", 1.0)),
                zorder=next_z(),
            )
            ax.add_patch(el)
        elif ctype == "polyline":
            pts = cmd.get("points") or []
            if len(pts) < 2:
                return
            ax.add_line(
                Line2D(
                    [p[0] for p in pts],
                    [p[1] for p in pts],
                    color=cmd.get("stroke", "#1C2A33"),
                    linewidth=float(cmd.get("strokeWidth", 1.0)),
                    linestyle=_parse_mpl_linestyle(cmd.get("dash")),
                    solid_capstyle="round",
                    solid_joinstyle="round",
                    alpha=clamp_alpha(cmd.get("opacity", 1.0)),
                    zorder=next_z(),
                )
            )
        elif ctype == "path":
            pcmds = cmd.get("cmds") or []
            verts = []
            codes = []
            has_move = False
            def _fin(v):
                return isinstance(v, (int, float)) and math.isfinite(float(v))
            for pc in pcmds:
                if not isinstance(pc, dict):
                    continue
                op = pc.get("op")
                if op == "M" and _fin(pc.get("x")) and _fin(pc.get("y")):
                    verts.append((float(pc["x"]), float(pc["y"])))
                    codes.append(MplPath.MOVETO)
                    has_move = True
                elif op == "L" and has_move and _fin(pc.get("x")) and _fin(pc.get("y")):
                    verts.append((float(pc["x"]), float(pc["y"])))
                    codes.append(MplPath.LINETO)
                elif op == "Q" and has_move and all(_fin(pc.get(k)) for k in ("cx", "cy", "x", "y")):
                    verts.extend([(float(pc["cx"]), float(pc["cy"])), (float(pc["x"]), float(pc["y"]))])
                    codes.extend([MplPath.CURVE3, MplPath.CURVE3])
                elif op == "C" and has_move and all(_fin(pc.get(k)) for k in ("x1", "y1", "x2", "y2", "x", "y")):
                    verts.extend([(float(pc["x1"]), float(pc["y1"])), (float(pc["x2"]), float(pc["y2"])), (float(pc["x"]), float(pc["y"]))])
                    codes.extend([MplPath.CURVE4, MplPath.CURVE4, MplPath.CURVE4])
                elif op == "Z" and has_move and len(verts) > 0:
                    verts.append((0.0, 0.0))
                    codes.append(MplPath.CLOSEPOLY)
            if len(verts) >= 2 and codes[0] == MplPath.MOVETO:
                fill = cmd.get("fill", "none")
                stroke = cmd.get("stroke", "none")
                p = PathPatch(
                    MplPath(verts, codes),
                    facecolor="none" if fill == "none" else fill,
                    edgecolor="none" if stroke == "none" else stroke,
                    linewidth=float(cmd.get("strokeWidth", 1.0)),
                    linestyle=_parse_mpl_linestyle(cmd.get("dash")),
                    capstyle=str(cmd.get("lineCap", "round")),
                    joinstyle=str(cmd.get("lineJoin", "round")),
                    alpha=clamp_alpha(cmd.get("opacity", 1.0)),
                    zorder=next_z(),
                )
                ax.add_patch(p)
        elif ctype == "image":
            src = str(cmd.get("src", ""))
            m = re.match(r"^data:image/(?:png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\r\n]+)$", src, flags=re.IGNORECASE)
            if m:
                raw_img = base64.b64decode(m.group(1))
                if len(raw_img) > MAX_IMAGE_BYTES:
                    return
                from PIL import Image
                import numpy as np
                Image.MAX_IMAGE_PIXELS = 40_000_000
                im = Image.open(io.BytesIO(raw_img)).convert("RGBA")
                bx = float(cmd["x"])
                by = float(cmd["y"])
                bw = float(cmd["w"])
                bh = float(cmd["h"])
                preserve = str(cmd.get("preserveAspectRatio", "xMidYMid meet")).strip().lower()
                if preserve == "none" or im.height == 0 or bh == 0 or bw == 0:
                    ex0, ex1, ey0, ey1 = bx, bx + bw, by + bh, by
                else:
                    scale_fit = min(bw / float(im.width), bh / float(im.height))
                    dw = float(im.width) * scale_fit
                    dh = float(im.height) * scale_fit
                    dx = bx + (bw - dw) / 2.0
                    dy = by + (bh - dh) / 2.0
                    ex0, ex1, ey0, ey1 = dx, dx + dw, dy + dh, dy
                im_artist = ax.imshow(
                    np.asarray(im),
                    extent=(ex0, ex1, ey0, ey1),
                    aspect="equal",
                    interpolation="bilinear",
                    alpha=clamp_alpha(cmd.get("opacity", 1.0)),
                    zorder=next_z(),
                )
                rx = float(cmd.get("rx", 0) or 0)
                if math.isfinite(rx) and rx > 0 and bw > 0 and bh > 0:
                    rx_clamped = min(rx, bw / 2.0, bh / 2.0)
                    clip_patch = FancyBboxPatch(
                        (bx, by),
                        bw,
                        bh,
                        boxstyle=f"round,pad=0,rounding_size={rx_clamped}",
                        transform=ax.transData,
                    )
                    im_artist.set_clip_path(clip_patch)
        elif ctype == "line":
            x1, y1 = float(cmd["x1"]), float(cmd["y1"])
            x2, y2 = float(cmd["x2"]), float(cmd["y2"])
            stroke = cmd.get("stroke", "#1C2A33")
            alpha = clamp_alpha(cmd.get("opacity", 1.0))
            sx1, sy1, sx2, sy2 = x1, y1, x2, y2
            line_len = math.hypot(x2 - x1, y2 - y1) or 1.0
            if cmd.get("arrowEnd"):
                shorten = min(ARROW_TRIM_LEN, line_len * 0.35)
                sx2 = x2 - ((x2 - x1) / line_len) * shorten
                sy2 = y2 - ((y2 - y1) / line_len) * shorten
            if cmd.get("arrowStart"):
                shorten = min(ARROW_TRIM_LEN, line_len * 0.35)
                sx1 = x1 + ((x2 - x1) / line_len) * shorten
                sy1 = y1 + ((y2 - y1) / line_len) * shorten
            ax.add_line(
                Line2D(
                    [sx1, sx2],
                    [sy1, sy2],
                    color=stroke,
                    linewidth=float(cmd.get("strokeWidth", 1.0)),
                    linestyle=_parse_mpl_linestyle(cmd.get("dash")),
                    solid_capstyle="round",
                    alpha=alpha,
                    zorder=next_z(),
                )
            )
            if cmd.get("arrowEnd"):
                poly = _arrow_head_polygon(x2, y2, x1, y1, ARROW_HEAD_LEN, ARROW_HEAD_HALF_W)
                ax.add_patch(Polygon(poly, closed=True, facecolor=stroke, edgecolor="none", alpha=alpha, zorder=next_z()))
            if cmd.get("arrowStart"):
                poly = _arrow_head_polygon(x1, y1, x2, y2, ARROW_HEAD_LEN, ARROW_HEAD_HALF_W)
                ax.add_patch(Polygon(poly, closed=True, facecolor=stroke, edgecolor="none", alpha=alpha, zorder=next_z()))
        elif ctype == "text":
            ha_map = {"start": "left", "left": "left", "center": "center", "middle": "center", "end": "right", "right": "right"}
            ffam = resolve_font_family(cmd)
            base_fs = float(cmd.get("fontSize", 10.0))
            base_alpha = clamp_alpha(cmd.get("opacity", 1.0))
            align = str(cmd.get("align", "start"))
            runs = cmd.get("runs")
            valid_runs = [r for r in runs if isinstance(r, dict)] if isinstance(runs, list) else []
            has_styled_runs = any(r.get("sub") or r.get("sup") or r.get("bold") or r.get("italic") for r in valid_runs)
            if valid_runs and has_styled_runs:
                total_w = 0.0
                for r in valid_runs:
                    r_fs = base_fs * 0.72 if (r.get("sub") or r.get("sup")) else base_fs
                    total_w += _estimate_text_width_pt(str(r.get("text", "")), r_fs)
                ha_key = ha_map.get(align, "left")
                if ha_key == "center":
                    cur_x = float(cmd["x"]) - total_w / 2.0
                elif ha_key == "right":
                    cur_x = float(cmd["x"]) - total_w
                else:
                    cur_x = float(cmd["x"])
                base_y = float(cmd["y"])
                for r in valid_runs:
                    r_text = str(r.get("text", ""))
                    if not r_text:
                        continue
                    is_sub = bool(r.get("sub"))
                    is_sup = bool(r.get("sup"))
                    r_fs = base_fs * 0.72 if (is_sub or is_sup) else base_fs
                    r_y = base_y + base_fs * 0.22 if is_sub else (base_y - base_fs * 0.35 if is_sup else base_y)
                    r_fw = "bold" if r.get("bold") else cmd.get("fontWeight", "normal")
                    r_fst = "italic" if r.get("italic") else cmd.get("fontStyle", "normal")
                    ax.text(
                        cur_x,
                        r_y,
                        r_text,
                        fontsize=r_fs,
                        fontweight=r_fw,
                        fontstyle=r_fst,
                        fontfamily=ffam,
                        color=cmd.get("fill", "#1C2A33"),
                        ha="left",
                        va="baseline",
                        alpha=base_alpha,
                        zorder=next_z(),
                    )
                    cur_x += _estimate_text_width_pt(r_text, r_fs)
            else:
                text_val = "".join(str(r.get("text", "")) for r in valid_runs) if valid_runs else cmd.get("text", "")
                ax.text(
                    cmd["x"],
                    cmd["y"],
                    text_val,
                    fontsize=base_fs,
                    fontweight=cmd.get("fontWeight", "normal"),
                    fontstyle=cmd.get("fontStyle", "normal"),
                    fontfamily=ffam,
                    color=cmd.get("fill", "#1C2A33"),
                    ha=ha_map.get(align, "left"),
                    va="baseline",
                    alpha=base_alpha,
                    zorder=next_z(),
                )
        elif ctype == "math":
            tex = str(cmd.get("tex", "")).strip()
            if tex and not (tex.startswith("$") and tex.endswith("$")):
                tex = f"${tex}$"
            ha_map = {"left": "left", "start": "left", "center": "center", "right": "right", "end": "right"}
            align = cmd.get("align", "left")
            tx = cmd["x"] + (cmd["w"] / 2 if align == "center" else (cmd["w"] if align in ("right", "end") else 0))
            base_alpha = clamp_alpha(cmd.get("opacity", 1.0))
            try:
                ax.text(
                    tx,
                    cmd["y"] + cmd["h"] / 2,
                    tex,
                    fontsize=float(cmd.get("fontSize", 11.0)),
                    color=cmd.get("color", "#1C2A33"),
                    ha=ha_map.get(align, "left"),
                    va="center",
                    fontfamily="STIXGeneral",
                    alpha=base_alpha,
                    zorder=next_z(),
                )
            except Exception:
                ax.text(
                    tx,
                    cmd["y"] + cmd["h"] / 2,
                    cmd.get("fallbackText", tex.strip("$")),
                    fontsize=float(cmd.get("fontSize", 11.0)),
                    color=cmd.get("color", "#1C2A33"),
                    ha=ha_map.get(align, "left"),
                    va="center",
                    alpha=base_alpha,
                    zorder=next_z(),
                )

    for panel in scene.get("panels", []):
        for cmd in panel.get("commands", []):
            draw_cmd(cmd)
    for node in scene.get("nodes", []):
        for cmd in node.get("commands", []):
            draw_cmd(cmd)
    for edge in scene.get("edges", []):
        stroke = edge.get("stroke", "#526575")
        sw = float(edge.get("strokeWidth", 1.2))
        halo_gap = bool(edge.get("haloGap"))
        halo_color = edge.get("haloColor") or scene["theme"].get("canvas", "#FFFFFF")
        arrow_end = edge.get("arrowHead")
        arrow_start = edge.get("arrowStartHead")
        already_trimmed = bool(edge.get("trimmed"))
        shrink_end = 0.0 if already_trimmed else (ARROW_TRIM_LEN if (edge.get("arrowEnd") or arrow_end) else 0.0)
        shrink_start = 0.0 if already_trimmed else (ARROW_TRIM_LEN if (edge.get("arrowStart") or arrow_start) else 0.0)

        if edge.get("pathCmds"):
            raw_cmds = edge["pathCmds"]
            if not arrow_end and edge.get("arrowEnd") and len(raw_cmds) >= 2:
                last, prev = raw_cmds[-1], raw_cmds[-2]
                rx = last.get("x2") if last.get("op") == "C" else (last.get("cx") if last.get("op") == "Q" else prev.get("x"))
                ry = last.get("y2") if last.get("op") == "C" else (last.get("cy") if last.get("op") == "Q" else prev.get("y"))
                if rx is not None and ry is not None and "x" in last and "y" in last:
                    arrow_end = _arrow_head_polygon(float(last["x"]), float(last["y"]), float(rx), float(ry), ARROW_HEAD_LEN, ARROW_HEAD_HALF_W)
            if not arrow_start and edge.get("arrowStart") and len(raw_cmds) >= 2:
                first, second = raw_cmds[0], raw_cmds[1]
                rx = second.get("x1") if second.get("op") == "C" else (second.get("cx") if second.get("op") == "Q" else second.get("x"))
                ry = second.get("y1") if second.get("op") == "C" else (second.get("cy") if second.get("op") == "Q" else second.get("y"))
                if rx is not None and ry is not None and "x" in first and "y" in first:
                    arrow_start = _arrow_head_polygon(float(first["x"]), float(first["y"]), float(rx), float(ry), ARROW_HEAD_LEN, ARROW_HEAD_HALF_W)
            trimmed_cmds = _trim_path_cmds(raw_cmds, shrink_start, shrink_end) if (shrink_start or shrink_end) else raw_cmds
            if halo_gap:
                draw_cmd({
                    "type": "path",
                    "cmds": trimmed_cmds,
                    "fill": "none",
                    "stroke": halo_color,
                    "strokeWidth": sw + 3.2,
                    "lineCap": "round",
                    "lineJoin": "round",
                })
            draw_cmd({
                "type": "path",
                "cmds": trimmed_cmds,
                "fill": "none",
                "stroke": stroke,
                "strokeWidth": sw,
                "dash": edge.get("dash"),
                "lineCap": "round",
                "lineJoin": "round",
            })
        else:
            pts = edge.get("points", [])
            if len(pts) >= 2:
                if not arrow_end and edge.get("arrowEnd"):
                    arrow_end = _arrow_head_polygon(float(pts[-1][0]), float(pts[-1][1]), float(pts[-2][0]), float(pts[-2][1]), ARROW_HEAD_LEN, ARROW_HEAD_HALF_W)
                if not arrow_start and edge.get("arrowStart"):
                    arrow_start = _arrow_head_polygon(float(pts[0][0]), float(pts[0][1]), float(pts[1][0]), float(pts[1][1]), ARROW_HEAD_LEN, ARROW_HEAD_HALF_W)
                trimmed_pts = _trim_points(pts, shrink_start, shrink_end) if (shrink_start or shrink_end) else pts
                if halo_gap:
                    ax.add_line(
                        Line2D(
                            [p[0] for p in trimmed_pts],
                            [p[1] for p in trimmed_pts],
                            color=halo_color,
                            linewidth=sw + 3.2,
                            linestyle="-",
                            solid_capstyle="round",
                            solid_joinstyle="round",
                            zorder=next_z(),
                        )
                    )
                ax.add_line(
                    Line2D(
                        [p[0] for p in trimmed_pts],
                        [p[1] for p in trimmed_pts],
                        color=stroke,
                        linewidth=sw,
                        linestyle=_parse_mpl_linestyle(edge.get("dash")),
                        solid_capstyle="round",
                        solid_joinstyle="round",
                        zorder=next_z(),
                    )
                )
        if arrow_end:
            ax.add_patch(Polygon(arrow_end, closed=True, facecolor=stroke, edgecolor="none", zorder=next_z()))
        if arrow_start:
            ax.add_patch(Polygon(arrow_start, closed=True, facecolor=stroke, edgecolor="none", zorder=next_z()))
        if edge.get("label") and edge.get("labelPos"):
            pill = edge.get("labelPill")
            if pill:
                draw_cmd({
                    "type": "rect",
                    "x": pill["x"],
                    "y": pill["y"],
                    "w": pill["w"],
                    "h": pill["h"],
                    "rx": pill["rx"],
                    "fill": pill.get("fill", "#FFFFFF"),
                    "stroke": pill.get("stroke", "#D8E1EA"),
                    "strokeWidth": pill.get("strokeWidth", 0.65),
                    "opacity": pill.get("opacity", 0.95),
                })
            ax.text(
                edge["labelPos"]["x"],
                edge["labelPos"]["y"],
                edge["label"],
                fontsize=float((pill or {}).get("fontSize", 8.5)),
                fontfamily=resolve_font_family(edge),
                fontstyle="italic",
                color=(pill or {}).get("textColor", scene["theme"].get("mutedInk", "#526575")),
                ha="center",
                va="baseline",
                zorder=next_z(),
            )
    for cmd in scene.get("footerCommands", []):
        draw_cmd(cmd)
    for cmd in scene.get("legendCommands", []):
        draw_cmd(cmd)
    for cmd in scene.get("annotationCommands", []):
        draw_cmd(cmd)

    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    tmp_pdf = out_path + f".{os.getpid()}.tmp.pdf"
    matplotlib.rcParams["pdf.fonttype"] = 42
    matplotlib.rcParams["ps.fonttype"] = 42
    fig.savefig(tmp_pdf, format="pdf")
    os.replace(tmp_pdf, out_path)
    return {"ok": True, "engine": "matplotlib-pdf", "outputPath": out_path}


def _dispatch_command(cmd, payload):
    if cmd == "mathtext":
        return cmd_mathtext(payload)
    if cmd == "procedural":
        return cmd_procedural(payload)
    if cmd == "squint":
        return cmd_squint(payload)
    if cmd == "pdf":
        return cmd_pdf(payload)
    return {"ok": False, "error": f"Unknown subcommand: {cmd}"}


def cmd_batch(payload):
    """Execute multiple subcommands sequentially inside a single Python process and exit on EOF."""
    ops = payload.get("ops", [])
    if not isinstance(ops, list):
        return {"ok": False, "error": "batch payload 'ops' must be a list"}
    if len(ops) > MAX_BATCH_OPS:
        return {"ok": False, "error": f"batch ops count ({len(ops)}) exceeds maximum limit ({MAX_BATCH_OPS})"}
    results = {}
    for idx, op in enumerate(ops):
        if not isinstance(op, dict):
            continue
        op_id = str(op.get("id") or f"op_{idx}")
        op_cmd = str(op.get("cmd") or "").strip()
        op_payload = op.get("payload")
        if not isinstance(op_payload, dict):
            op_payload = {}
        try:
            results[op_id] = _dispatch_command(op_cmd, op_payload)
        except Exception as exc:
            results[op_id] = {"ok": False, "error": str(exc)}
    return {"ok": True, "results": results}


def main():
    ensure_utf8_stdio()
    if len(sys.argv) < 2:
        print(json.dumps({"ok": False, "error": "Missing subcommand"}))
        sys.exit(2)
    cmd = sys.argv[1]
    raw_bytes = sys.stdin.buffer.read(MAX_STDIN_BYTES + 1)
    if len(raw_bytes) > MAX_STDIN_BYTES:
        print(json.dumps({"ok": False, "error": f"Input JSON exceeds {MAX_STDIN_BYTES // (1024 * 1024)} MB limit"}))
        sys.exit(2)
    raw = raw_bytes.decode("utf-8", errors="strict").lstrip("\ufeff")
    payload = json.loads(raw) if raw.strip() else {}
    if not isinstance(payload, dict):
        print(json.dumps({"ok": False, "error": "Input JSON root must be an object"}))
        sys.exit(2)
    if cmd == "batch":
        res = cmd_batch(payload)
    else:
        res = _dispatch_command(cmd, payload)
    print(json.dumps(res, ensure_ascii=True))


if __name__ == "__main__":
    main()
