#!/usr/bin/env python3
"""
FigForge Optional Python Helper (Zero-Server Batch Worker)
Supports four deterministic subcommands via JSON stdin/stdout:
  1. mathtext   : Batch-render TeX math formulas to pure vector SVG paths (stix) + transparent PNG fallback
  2. procedural : Generate high-resolution smooth scientific raster inserts (Morlet spectrogram, MNE-style scalp topomap)
  3. squint     : True 3-second squint test (multi-scale Gaussian blur + salience blob & flow metrics + side-by-side PNG)
  4. pdf        : Native matplotlib vector PDF fallback from Scene IR
"""
import base64
import io
import json
import math
import os
import re
import sys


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
    results = {}

    for item in items:
        item_id = str(item["id"])
        tex = str(item.get("tex", "")).strip()
        if not tex:
            continue
        if not (tex.startswith("$") and tex.endswith("$")):
            tex_expr = f"${tex}$"
        else:
            tex_expr = tex
        font_size = float(item.get("fontSize", 11))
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
                # Subtle smooth organic texture
                from scipy.ndimage import gaussian_filter
                noise = gaussian_filter(rng.normal(0.0, 0.09, size=(h, w)), sigma=(3.0, 6.0))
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

    return {"ok": True, "engine": "numpy-scipy-pil", "results": results}


def cmd_squint(payload):
    from PIL import Image, ImageFilter, ImageDraw
    import numpy as np
    from scipy import ndimage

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
    binary = salience > thresh
    labeled, num_features = ndimage.label(binary)

    min_blob_px = max(25, int(w * h * 0.0015))
    blob_sizes = []
    if num_features > 0:
        counts = np.bincount(labeled.ravel())
        for idx in range(1, len(counts)):
            if counts[idx] >= min_blob_px:
                blob_sizes.append(int(counts[idx]))
    blob_sizes.sort(reverse=True)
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


def cmd_pdf(payload):
    """Direct matplotlib vector PDF fallback from Scene IR."""
    import matplotlib
    matplotlib.use("Agg")
    from matplotlib.figure import Figure
    from matplotlib.backends.backend_pdf import FigureCanvasPdf
    from matplotlib.patches import FancyBboxPatch, Polygon, Ellipse, PathPatch
    from matplotlib.path import Path as MplPath
    from matplotlib.lines import Line2D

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

    def clamp_alpha(v):
        try:
            a = float(v)
        except Exception:
            return 1.0
        if not math.isfinite(a):
            return 1.0
        return max(0.0, min(1.0, a))

    def draw_cmd(cmd):
        ctype = cmd.get("type")
        if ctype == "rect":
            fill = cmd.get("fill", "none")
            stroke = cmd.get("stroke", "none")
            rx = float(cmd.get("rx", 0))
            patch = FancyBboxPatch(
                (cmd["x"], cmd["y"]),
                cmd["w"],
                cmd["h"],
                boxstyle=f"round,pad=0,rounding_size={rx}",
                facecolor="none" if fill == "none" else fill,
                edgecolor="none" if stroke == "none" else stroke,
                linewidth=float(cmd.get("strokeWidth", 1.0)),
                linestyle="--" if cmd.get("dash") else "-",
                alpha=clamp_alpha(cmd.get("opacity", 1.0)),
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
                alpha=clamp_alpha(cmd.get("opacity", 1.0)),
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
                linestyle="--" if cmd.get("dash") else "-",
                alpha=clamp_alpha(cmd.get("opacity", 1.0)),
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
                    linestyle="--" if cmd.get("dash") else "-",
                    alpha=clamp_alpha(cmd.get("opacity", 1.0)),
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
                    linestyle="--" if cmd.get("dash") else "-",
                    alpha=clamp_alpha(cmd.get("opacity", 1.0)),
                )
                ax.add_patch(p)
        elif ctype == "image":
            src = str(cmd.get("src", ""))
            m = re.match(r"^data:image/(?:png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\r\n]+)$", src, flags=re.IGNORECASE)
            if m:
                from PIL import Image
                import numpy as np
                Image.MAX_IMAGE_PIXELS = 40_000_000
                im = Image.open(io.BytesIO(base64.b64decode(m.group(1)))).convert("RGBA")
                ax.imshow(np.asarray(im), extent=(cmd["x"], cmd["x"] + cmd["w"], cmd["y"] + cmd["h"], cmd["y"]), aspect="auto", zorder=2)
        elif ctype == "line":
            ax.add_line(
                Line2D(
                    [cmd["x1"], cmd["x2"]],
                    [cmd["y1"], cmd["y2"]],
                    color=cmd.get("stroke", "#1C2A33"),
                    linewidth=float(cmd.get("strokeWidth", 1.0)),
                    linestyle="--" if cmd.get("dash") else "-",
                    alpha=clamp_alpha(cmd.get("opacity", 1.0)),
                )
            )
        elif ctype == "text":
            ha_map = {"start": "left", "center": "center", "end": "right"}
            cmd_fam = str(cmd.get("fontFamily", "")).lower()
            prefer_sans = bool((scene.get("theme", {}).get("style") or {}).get("preferSans", False))
            if any(k in cmd_fam for k in ("helvetica", "arial", "segoe", "sans-serif")):
                ffam = "DejaVu Sans"
            elif any(k in cmd_fam for k in ("times", "stix", "georgia", "serif")):
                ffam = "STIXGeneral"
            else:
                ffam = "DejaVu Sans" if prefer_sans else "STIXGeneral"
            ax.text(
                cmd["x"],
                cmd["y"],
                cmd.get("text", ""),
                fontsize=float(cmd.get("fontSize", 10.0)),
                fontweight=cmd.get("fontWeight", "normal"),
                fontstyle=cmd.get("fontStyle", "normal"),
                fontfamily=ffam,
                color=cmd.get("fill", "#1C2A33"),
                ha=ha_map.get(cmd.get("align", "start"), "left"),
                va="baseline",
            )
        elif ctype == "math":
            tex = str(cmd.get("tex", "")).strip()
            if tex and not (tex.startswith("$") and tex.endswith("$")):
                tex = f"${tex}$"
            ha_map = {"left": "left", "start": "left", "center": "center", "right": "right", "end": "right"}
            align = cmd.get("align", "left")
            tx = cmd["x"] + (cmd["w"] / 2 if align == "center" else (cmd["w"] if align in ("right", "end") else 0))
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
                )

    for panel in scene.get("panels", []):
        for cmd in panel.get("commands", []):
            draw_cmd(cmd)
    for node in scene.get("nodes", []):
        for cmd in node.get("commands", []):
            draw_cmd(cmd)
    for edge in scene.get("edges", []):
        if edge.get("pathCmds"):
            draw_cmd({
                "type": "path",
                "cmds": edge["pathCmds"],
                "fill": "none",
                "stroke": edge.get("stroke", "#526575"),
                "strokeWidth": float(edge.get("strokeWidth", 1.2)),
                "dash": edge.get("dash"),
            })
            if edge.get("arrowHead"):
                ax.add_patch(Polygon(edge["arrowHead"], closed=True, facecolor=edge.get("stroke", "#526575"), edgecolor="none"))
            if edge.get("arrowStartHead"):
                ax.add_patch(Polygon(edge["arrowStartHead"], closed=True, facecolor=edge.get("stroke", "#526575"), edgecolor="none"))
        else:
            pts = edge.get("points", [])
            if len(pts) >= 2:
                ax.add_line(
                    Line2D(
                        [p[0] for p in pts],
                        [p[1] for p in pts],
                        color=edge.get("stroke", "#526575"),
                        linewidth=float(edge.get("strokeWidth", 1.2)),
                        linestyle="--" if edge.get("dash") else "-",
                    )
                )
                if edge.get("arrowHead"):
                    ax.add_patch(Polygon(edge["arrowHead"], closed=True, facecolor=edge.get("stroke", "#526575"), edgecolor="none"))
                if edge.get("arrowStartHead"):
                    ax.add_patch(Polygon(edge["arrowStartHead"], closed=True, facecolor=edge.get("stroke", "#526575"), edgecolor="none"))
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
                color=(pill or {}).get("textColor", scene["theme"].get("mutedInk", "#526575")),
                ha="center",
                va="baseline",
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
    fig.savefig(tmp_pdf, format="pdf")
    os.replace(tmp_pdf, out_path)
    return {"ok": True, "engine": "matplotlib-pdf", "outputPath": out_path}


def main():
    ensure_utf8_stdio()
    if len(sys.argv) < 2:
        print(json.dumps({"ok": False, "error": "Missing subcommand"}))
        sys.exit(2)
    cmd = sys.argv[1]
    raw = sys.stdin.read().lstrip("\ufeff")
    payload = json.loads(raw) if raw.strip() else {}
    if cmd == "mathtext":
        res = cmd_mathtext(payload)
    elif cmd == "procedural":
        res = cmd_procedural(payload)
    elif cmd == "squint":
        res = cmd_squint(payload)
    elif cmd == "pdf":
        res = cmd_pdf(payload)
    else:
        res = {"ok": False, "error": f"Unknown subcommand: {cmd}"}
    print(json.dumps(res, ensure_ascii=True))


if __name__ == "__main__":
    main()
