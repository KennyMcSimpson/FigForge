#!/usr/bin/env python3
"""
FigForge Optional Python Helper (Zero-Server Batch Worker)
Supports three deterministic subcommands via JSON stdin/stdout:
  1. mathtext : Batch-render TeX math formulas to pure vector SVG paths (stix) + transparent PNG fallback
  2. squint   : True 3-second squint test (multi-scale Gaussian blur + salience blob & flow metrics + side-by-side PNG)
  3. pdf      : Native matplotlib vector PDF fallback from Scene IR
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
        color = str(item.get("color", "#1A2433"))

        try:
            # Render tightly cropped SVG with pure vector paths
            fig = Figure(figsize=(8, 1.2), dpi=150)
            fig.patch.set_alpha(0.0)
            canvas_svg = FigureCanvasSVG(fig)
            txt = fig.text(0.02, 0.5, tex_expr, fontsize=font_size, color=color, va="center", ha="left")
            buf_svg = io.BytesIO()
            fig.savefig(buf_svg, format="svg", transparent=True, bbox_inches="tight", pad_inches=0.02)
            svg_str = buf_svg.getvalue().decode("utf-8")

            # Extract viewBox dimensions
            vb_match = re.search(r'viewBox="([^"]+)"', svg_str)
            vb = [0.0, 0.0, 100.0, 16.0]
            if vb_match:
                vb = [float(v) for v in vb_match.group(1).split()]

            # Namespace internal IDs in a single pass so multiple embedded formulas never collide or double-prefix
            safe_prefix = re.sub(r"[^a-zA-Z0-9_-]", "_", item_id)
            svg_ns = re.sub(r'\bid="([^"]+)"', lambda m: f'id="ffm_{safe_prefix}_{m.group(1)}"', svg_str)
            svg_ns = re.sub(
                r'(?<![A-Za-z0-9_-])(xlink:href|href)="#([^"]+)"',
                lambda m: f'{m.group(1)}="#ffm_{safe_prefix}_{m.group(2)}"',
                svg_ns,
            )
            svg_ns = re.sub(r'url\(#([^)]+)\)', lambda m: f'url(#ffm_{safe_prefix}_{m.group(1)})', svg_ns)

            # Extract inner body between <svg ...> and </svg>
            inner_match = re.search(r"<svg[^>]*>(.*)</svg>", svg_ns, flags=re.DOTALL)
            inner_svg = inner_match.group(1).strip() if inner_match else ""
            # Strip matplotlib metadata/style wrapper blocks for lean embedding
            inner_svg = re.sub(r"<metadata>.*?</metadata>", "", inner_svg, flags=re.DOTALL)

            # Render transparent PNG fallback for PPTX a:svgBlip compatibility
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
            results[item_id] = {
                "ok": False,
                "error": str(exc),
            }

    return {"ok": True, "engine": "matplotlib-stix-path", "results": results}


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

    # Whitespace ratio (near-white pixels > 245 across channels)
    is_white = (arr[:, :, 0] > 244) & (arr[:, :, 1] > 244) & (arr[:, :, 2] > 244)
    whitespace_ratio = float(np.mean(is_white))

    # Chromatic pixel fraction & hue spread (HSV-like saturation proxy)
    cmax = np.max(arr, axis=2)
    cmin = np.min(arr, axis=2)
    chroma = (cmax - cmin) / np.maximum(cmax, 1.0)
    non_white = ~is_white
    chromatic_mask = non_white & (chroma > 0.18) & (cmax > 35)
    chromatic_ratio = float(np.mean(chromatic_mask))

    # Dominant chromatic hue bins (12 bins of 30 deg)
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
        # Count distinct hue buckets holding >= 4% of chromatic pixels
        hue_bins_active = int(np.sum((hist / max(total_c, 1.0)) >= 0.04))

    # True 3-Second Squint Test: Gaussian blur scaled to image diagonal
    diag = math.hypot(w, h)
    sigma_mild = max(3.5, diag * 0.0045)
    sigma_squint = max(8.0, diag * 0.0105)
    blurred_squint = img.filter(ImageFilter.GaussianBlur(radius=sigma_squint))
    b_arr = np.asarray(blurred_squint, dtype=np.float32)

    # Salience energy: darkness + saturation deviation from white canvas
    salience = (255.0 - np.min(b_arr, axis=2)) / 255.0
    thresh = max(0.08, float(np.percentile(salience, 78)))
    binary = salience > thresh
    labeled, num_features = ndimage.label(binary)

    # Filter out tiny specks (< 0.12% of area)
    min_blob_px = max(25, int(w * h * 0.0012))
    blob_sizes = []
    if num_features > 0:
        counts = np.bincount(labeled.ravel())
        for idx in range(1, len(counts)):
            if counts[idx] >= min_blob_px:
                blob_sizes.append(int(counts[idx]))
    blob_sizes.sort(reverse=True)
    salient_blobs = len(blob_sizes)

    # Flow coherence: check horizontal projection profile continuity vs fragmentation
    col_energy = np.mean(salience, axis=0)
    row_energy = np.mean(salience, axis=1)
    col_span_active = float(np.mean(col_energy > (np.max(col_energy) * 0.18 + 1e-6)))
    row_span_active = float(np.mean(row_energy > (np.max(row_energy) * 0.18 + 1e-6)))
    dominant_blob_share = float(sum(blob_sizes[:3]) / max(sum(blob_sizes), 1)) if blob_sizes else 0.0

    # Score (0..100): high when whitespace balanced (0.45..0.88), blobs concise (1..7), hue bins <= 4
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

    # Optional side-by-side comparison PNG (Original | 3-Second Squint View)
    if comparison_path:
        pad = 24
        header = 44
        out_w = w * 2 + pad * 3
        out_h = h + header + pad * 2
        comp = Image.new("RGB", (out_w, out_h), (248, 250, 252))
        comp.paste(img, (pad, header + pad // 2))
        comp.paste(blurred_squint, (w + pad * 2, header + pad // 2))
        draw = ImageDraw.Draw(comp)
        draw.text((pad, 14), "ORIGINAL RENDER", fill=(26, 36, 51))
        draw.text(
            (w + pad * 2, 14),
            f"3-SECOND SQUINT VIEW (score={score}/100, blobs={salient_blobs}, whitespace={whitespace_ratio:.0%}, {verdict})",
            fill=(185, 28, 28) if verdict == "FAIL" else (26, 36, 51),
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
    """Direct matplotlib vector PDF export from Scene IR (fallback when headless browser unavailable)."""
    import matplotlib
    matplotlib.use("Agg")
    from matplotlib.figure import Figure
    from matplotlib.backends.backend_pdf import FigureCanvasPdf
    from matplotlib.patches import FancyBboxPatch, Polygon, Ellipse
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
                alpha=max(0.0, min(1.0, float(cmd.get("opacity", 1.0)))),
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
                alpha=max(0.0, min(1.0, float(cmd.get("opacity", 1.0)))),
            )
            ax.add_patch(el)
        elif ctype == "polyline":
            pts = cmd.get("points") or []
            if len(pts) < 2:
                return
            xs = [p[0] for p in pts]
            ys = [p[1] for p in pts]
            ax.add_line(
                Line2D(
                    xs,
                    ys,
                    color=cmd.get("stroke", "#1A2433"),
                    linewidth=float(cmd.get("strokeWidth", 1.0)),
                    linestyle="--" if cmd.get("dash") else "-",
                    alpha=max(0.0, min(1.0, float(cmd.get("opacity", 1.0)))),
                )
            )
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
                    color=cmd.get("stroke", "#1A2433"),
                    linewidth=float(cmd.get("strokeWidth", 1.0)),
                    linestyle="--" if cmd.get("dash") else "-",
                    alpha=clamp_alpha(cmd.get("opacity", 1.0)),
                )
            )
        elif ctype == "text":
            ha_map = {"start": "left", "center": "center", "end": "right"}
            ax.text(
                cmd["x"],
                cmd["y"],
                cmd.get("text", ""),
                fontsize=float(cmd.get("fontSize", 9.5)),
                fontweight=cmd.get("fontWeight", "normal"),
                fontstyle=cmd.get("fontStyle", "normal"),
                color=cmd.get("fill", "#1A2433"),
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
                    fontsize=float(cmd.get("fontSize", 10.5)),
                    color=cmd.get("color", "#1A2433"),
                    ha=ha_map.get(align, "left"),
                    va="center",
                    fontfamily="STIXGeneral",
                )
            except Exception:
                ax.text(
                    tx,
                    cmd["y"] + cmd["h"] / 2,
                    cmd.get("fallbackText", tex.strip("$")),
                    fontsize=float(cmd.get("fontSize", 10.5)),
                    color=cmd.get("color", "#1A2433"),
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
        pts = edge.get("points", [])
        if len(pts) >= 2:
            ax.add_line(
                Line2D(
                    [p[0] for p in pts],
                    [p[1] for p in pts],
                    color=edge.get("stroke", "#1A2433"),
                    linewidth=float(edge.get("strokeWidth", 1.2)),
                    linestyle="--" if edge.get("dash") else "-",
                )
            )
            if edge.get("arrowHead"):
                ax.add_patch(Polygon(edge["arrowHead"], closed=True, facecolor=edge.get("stroke", "#1A2433"), edgecolor="none"))
            if edge.get("arrowStartHead"):
                ax.add_patch(Polygon(edge["arrowStartHead"], closed=True, facecolor=edge.get("stroke", "#1A2433"), edgecolor="none"))
        if edge.get("label") and edge.get("labelPos"):
            ax.text(
                edge["labelPos"]["x"],
                edge["labelPos"]["y"],
                edge["label"],
                fontsize=8.0,
                color=scene["theme"].get("mutedInk", "#526071"),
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
    raw = sys.stdin.read()
    payload = json.loads(raw) if raw.strip() else {}
    if cmd == "mathtext":
        res = cmd_mathtext(payload)
    elif cmd == "squint":
        res = cmd_squint(payload)
    elif cmd == "pdf":
        res = cmd_pdf(payload)
    else:
        res = {"ok": False, "error": f"Unknown subcommand: {cmd}"}
    print(json.dumps(res, ensure_ascii=True))


if __name__ == "__main__":
    main()
