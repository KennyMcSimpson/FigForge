<div align="center">

<img src="./assets/logo.svg" width="96" height="96" alt="FigForge Logo" />

<h1>FigForge</h1>

<p>
  <strong>De-AI Publication Diagram Compiler &amp; Red-Pen Squint Auditor</strong><br />
  One semantic spec &rarr; editable <strong>SVG</strong>, LaTeX <strong>PDF</strong>, native <strong>PowerPoint (<code>.pptx</code>)</strong>, and native <strong>Visio (<code>.vsdx</code>)</strong>.
</p>

<p>
  <a href="https://github.com/KennyMcSimpson/FigForge/actions/workflows/ci.yml"><img src="https://github.com/KennyMcSimpson/FigForge/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <img src="https://img.shields.io/badge/Version-0.5.1-2B5B84?style=flat-square" alt="Version 0.5.1" />
  <img src="https://img.shields.io/badge/Node-%3E%3D22%20Zero--Deps-3E8E63?style=flat-square" alt="Zero npm Dependencies" />
  <img src="https://img.shields.io/badge/Primitives-36%20Academic%20Visuals-B03A2E?style=flat-square" alt="36 Primitives" />
  <img src="https://img.shields.io/badge/Outputs-SVG%20%7C%20PDF%20%7C%20PPTX%20%7C%20VSDX-1B6E78?style=flat-square" alt="Four Native Outputs" />
  <a href="#verification--testing"><img src="https://img.shields.io/badge/Tests-35%20Unit%20%2B%20Red--Team%20PASS-1E4F35?style=flat-square" alt="35 Tests Passing" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-64748B?style=flat-square" alt="MIT License" /></a>
</p>

<p>
  <a href="#compiled-showcase-gallery">Gallery</a> &middot;
  <a href="#dual-aesthetics--native-officevisio-parity">PPTX &amp; Visio Parity</a> &middot;
  <a href="#red-pen-de-ai-auditor--3-second-squint-test">Red-Pen &amp; Squint</a> &middot;
  <a href="#10-second-quickstart">Quickstart</a> &middot;
  <a href="#36-academic-visual-primitives">36 Primitives</a> &middot;
  <a href="#architecture">Architecture</a> &middot;
  <a href="#verification--testing">Verification</a>
</p>

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/hero-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./assets/hero-light.svg" />
  <img src="./assets/hero-light.svg" alt="Before vs After: Eliminating AI box-itis with FigForge" width="100%" />
</picture>

---

## Why FigForge?

When reviewers or advisors say **"this diagram looks too AI-generated"**, it almost always stems from two failure modes:

1. **Pixel image generators** hallucinate broken symbols and force full regeneration just to fix a single subscript.
2. **Naive SVG / Mermaid / flowchart generators** fall into **"AI box-itis"**: 50+ colored rounded rectangles, 6 competing fills, nested frames, and raw code leaks like `w_r = exp(a_r) / Sigma_{j}`.

**FigForge** turns authentic top-venue scientific figure craft (calibrated directly against CVPR / TPAMI / ICLR / NeurIPS Best Papers, Nature Biomedical Engineering, and zero-box publication standards) into a **deterministic, zero-dependency compiler and audit gate**:
- **Venue-native publication grammar (`cvpr` / `nature` / `systems` / `theory`) &amp; zero-slant routing**: Four distinct top-venue visual presets — crisp sans-serif dashed capsules for **CVPR/ICLR**, strict Arial + bold lowercase `a/b/c/d` panel letters for **Nature/Nature BME**, numbered `1/2/3` architectural swimlanes for **SOSP/OSDI/Agents**, and Computer Modern / STIX serif with LaTeX `(a)-(h)` subcaptions for **NeurIPS/JMLR Theory** — backed by **36 domain primitives** and guaranteed dead-horizontal / dead-vertical / 90-degree orthogonal routing.
- **Real 3-Second Squint Test**: Gaussian-blur your rendered figure, measure focal cluster fragmentation, whitespace breathing room, and semantic hue count, and emit a side-by-side diagnostic PNG.
- **Native Editable Everywhere**: Compile a single `diagram.spec.json` directly to semantic **SVG**, filter-free print-ready **LaTeX PDF** (zero Chromium filter rasterization), native **PowerPoint (`.pptx`)** Bezier/gradient shapes with `a:svgBlip` vector math, and native **Visio (`.vsdx`)** shapes with glued 1D dynamic connectors.

---

## Compiled Showcase Gallery

Every image below was deterministically compiled by `node bin/figforge.mjs demo` directly from the bundled JSON specs in [`src/templates/`](./src/templates/).

### 1. CVPR / ICCV / ICLR (`venue: "cvpr"`) — Dual-Branch Orthogonal Fusion
> Ultra-compact `2.73:1` layout with zero top banners: sans-serif component labels + STIX math, VGGT-style dashed capsule around 12 tilted 3D gridded ViT slabs, FlashAttention hairline divider, gridded `batlow` spatial input field, 3D `Fg 2048` volumetric cube, vertical &amp; horizontal 1D barcodes, regional attention heatmaps, and unit-sphere orthogonal projection (`4.83 pt` min print size).

<p align="center">
  <img src="./docs/gallery/cv-orthogonal-fusion.png" alt="Dual-Branch Orthogonal Fusion Architecture compiled by FigForge" width="100%" />
</p>

### 2. Nature / Nature BME (`venue: "nature"`) — Cross-Subject EEG &amp; EMG Decoding
> Strict Nature Portfolio official artwork grammar: uniform Arial/Helvetica sans-serif, bold upright lowercase `a, b, c, d` panel letters, zero boxes or underlines, smooth Bezier multi-channel EEG with Nature L-scale bar, lateral motor cortex, MNE-style 10-20 scalp topomap, Crameri `batlow` Morlet spectrogram, and domain-invariant decoding (`Red-Pen Score: 100/100 PASS`).

<p align="center">
  <img src="./docs/gallery/eeg-cross-subject-decode.png" alt="Cross-Subject EEG and EMG Neural Decoding Framework compiled by FigForge" width="100%" />
</p>

### 3. SOSP / OSDI / Systems (`venue: "systems"`) — Governed Multi-Agent Loop
> Ultra-compact `3.12:1` engineering architecture: modern sans-serif typography, three warm editorial numbered swimlane trays (`1 Plan &amp; Route`, `2 Isolated Workers &amp; Shared State`, `3 Verify &amp; Release`), shared-trunk 90-degree orthogonal fan-out/fan-in bus rails, CLI tool dock, central memory log, and deterministic `PASS / REJECT` shield gate.

<p align="center">
  <img src="./docs/gallery/multi-agent-governed-loop.png" alt="Governed Multi-Agent Execution and Red-Team Verification Loop compiled by FigForge" width="100%" />
</p>

### 4. NeurIPS / ICML / JMLR Theory (`venue: "theory"`) — Mathematical Verbs Visual Dictionary
> Classic LaTeX Computer Modern / STIX serif layout with zero top headers or boxes: authentic `\subfloat`-style `(a)-(h)` bottom subcaptions pairing 8 geometric mathematical verbs with crisp STIX vector formulas.

<p align="center">
  <img src="./docs/gallery/math-verbs-showcase.png" alt="Mathematical Verbs Visual Dictionary compiled by FigForge" width="100%" />
</p>

---

## Dual Aesthetics &amp; Native Office/Visio Parity

One single `diagram.spec.json` compiles into **two distinct publication styles** (`--style venue-clean` or `--style hand-drawn`) and opens cleanly with **zero repair dialogs** in desktop **PowerPoint** and **Visio** as individually selectable, editable vector shapes:

| Editorial Hand-Drawn Style (`--style hand-drawn`) | Native Microsoft PowerPoint 2024 Render (`.pptx`) |
| :---: | :---: |
| <img src="./docs/gallery/cv-handdrawn.png" alt="Hand-drawn vector style output from FigForge" width="100%" /> | <img src="./docs/gallery/ppt2024-cv.png" alt="Real Microsoft PowerPoint 2024 export of FigForge PPTX" width="100%" /> |
| *Deterministic organic pen wobble + razor-sharp STIX equations* | *Editable OOXML `<p:sp>` / `<a:custGeom>` + scalable `a:svgBlip` math* |

<details>
<summary><strong>Click to inspect real Microsoft Visio 2024 Professional render of FigForge's zero-dep <code>.vsdx</code></strong></summary>
<br />
<p align="center">
  <img src="./docs/gallery/visio2024-cv.png" alt="Real Microsoft Visio 2024 Professional export of FigForge VSDX" width="96%" />
  <br />
  <sub><em>Individually selectable native Visio shapes with multi-section <code>&lt;Section N="Geometry"&gt;</code> gridded 3D slabs + 1D dynamic connectors with <code>&lt;Connects&gt;</code> glue, built purely in zero-dependency Node.js without COM.</em></sub>
</p>
</details>

---

## Red-Pen De-AI Auditor &amp; 3-Second Squint Test

Every `figforge build` and `figforge audit` runs **six deterministic gates** (works on FigForge specs AND external `.svg`, `.pptx`, `.vsdx`, and `.png` files). Any individual `FAIL` forces `--strict` exit code `1`:

<p align="center">
  <img src="./docs/gallery/cv-squint-compare.png" alt="Original render vs 3-Second Gaussian Squint diagnostic comparison" width="100%" />
  <br />
  <sub><em>Automated side-by-side <strong>Original vs. 3-Second Squint</strong> diagnostic output generated by <code>figforge audit --squint-out</code>.</em></sub>
</p>

| Gate ID | What It Catches | Fail / Warn Trigger |
|---|---|---|
| `SQUINT_SPINE` | Weak hierarchy collapsing into noisy color blocks when blurred | Multi-scale Gaussian blur (`PIL`/`numpy`/`scipy`) blob fragmentation, low whitespace, or &gt;4 active hue bands |
| `BOX_ITIS` | Plain-rectangle overuse (`Block 1 -> Block 12`), capsule-box spam, and heavy nested frames | Box ratio &gt;45%, sequential layer text boxes, or panel nesting depth &ge;2 |
| `VISUAL_VERBS` | Dense formula walls forcing readers to mentally simulate math | &ge;4 stacked equations with zero non-degenerate geometric math-verb primitives |
| `SEMANTIC_PALETTE` | Undisciplined rainbow fills without clear semantic roles | &gt;4 chromatic hue families or chromatic roles missing `"meaning"` |
| `ZERO_CODE_LEAK` | Raw ASCII/LaTeX identifiers leaking into any visible text | Any `w_r`, `loss_total`, `_{j}`, `\mathcal`, `torch.*`, or `model.forward()` across titles, labels, metadata, legends, or decoded XML entities |
| `PRINT_GEOMETRY` | Overlapping nodes, canvas clipping, or unreadable tiny text | Bounding-box overlap &gt;14%, out-of-bounds shapes, or scaled print size &lt;4.0 pt at target column width |

---

## 10-Second Quickstart

Requires **Node.js &ge; 22** (zero `npm install` needed). Optional Python (`matplotlib`, `Pillow`, `numpy`, `scipy`) + Chrome/Edge unlock STIX vector math paths, real Gaussian squint blurring, and headless vector PDF export — with clean zero-dependency fallbacks when absent.

```bash
# 1. Inspect local runtime capabilities
node bin/figforge.mjs doctor

# 2. Compile all 4 showcase figures (SVG + PDF + PPTX + VSDX + PNG + Squint Audit)
node bin/figforge.mjs demo --out out/demo

# 3. Compile your own spec (venue-clean or hand-drawn) with strict Red-Pen gating
node bin/figforge.mjs build src/templates/cv-orthogonal-fusion.json \
  --out out/my-paper \
  --formats svg,pdf,pptx,vsdx,png \
  --style venue-clean \
  --strict

# 4. Audit any existing .json, .svg, .pptx, .vsdx, or .png figure
node bin/figforge.mjs audit path/to/figure.svg --squint-out out/squint.png --strict
```

---

## 36 Academic Visual Primitives

| Domain | Built-in Primitives |
|---|---|
| **Deep Learning / CV / Multimodal (14)** | `iso-stack` (tilted 3D gridded frozen/adapted slabs), `tensor-3d` (gridded volumetric feature cube), `perspective-grid` (tilted 3D patch sheet), `prism-layer` (slim 3D vertical prism), `heatmap-strip` (discrete 1D feature barcode), `depth-stack`, `token-grid`, `mlp-graph`, `patch-grid`, `token-strip`, `trapezoid`, `attention-heatmap`, `image-slot` (real photos, gridded 2D spatial fields &amp; region masks), `layer-bar` |
| **Biosignals / EEG / EMG (6)** | `eeg-traces` (smooth Bezier + Nature L-scale bar), `emg-burst`, `spectrogram` (smooth Morlet `batlow`/`viridis`), `topomap` (MNE-style 10-20 scalp dipole), `filter-bank`, `brain-cortex` |
| **Multi-Agent Systems (5)** | `orchestrator-hub`, `agent-role` (icon-badged cards), `tool-belt` (icon dock), `memory-bank` (tiered card), `gate-shield` (`PASS / REJECT` deterministic card) |
| **Mathematical Verbs &amp; Formulas (10)** | `vector-projection` (unit-sphere arc + orthogonal drop), `low-rank-factor`, `latent-contrast`, `distribution-shift`, `fourier-transform`, `gradient-flow`, `loss-landscape`, `graph-message`, `operator-node`, `formula-block` |
| **Discouraged Fallback (1)** | `plain-box` (explicitly penalized by `BOX_ITIS` when overused) |

Run `node bin/figforge.mjs primitives` to inspect all 36 primitives and categories.

---

## Four Native Editable Outputs

| Format | Engine | Editable &amp; Publication Guarantees |
|---|---|---|
| **SVG** | Zero-dep ESM | Semantic `<g id="node-...">` layers, explicit `<polygon>` arrowheads, STIX vector `<path>` math, dual `venue-clean` / `hand-drawn` styles |
| **PDF** | Headless Chrome/Edge or `matplotlib` | True vector paths, dashed strokes, arrowheads, subsetted fonts, zero rasterization (tested: 349 drawings, 0 images) |
| **PPTX** | Zero-dep OOXML ZIP | Native PowerPoint `<p:sp>` preset shapes + `<a:custGeom>` 3D slabs/curves + `a:svgBlip` scalable vector formulas + PNG fallback |
| **Visio `.vsdx`** | Zero-dep `[MS-VSDX]` OPC ZIP | Visio 2013+ `2012/main` schema, bottom-left inch coordinates, editable shapes, and 1D dynamic connectors with `<Connects>` glue |

---

## Architecture

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/architecture-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./assets/architecture-light.svg" />
  <img src="./assets/architecture-light.svg" alt="FigForge Four-Stage Pipeline Architecture" width="100%" />
</picture>

---

## Verification &amp; Testing

FigForge is validated across unit tests, adversarial negative controls, security hardening checks, real desktop Office/Visio engines, and a 6-matrix cross-platform GitHub Actions CI:

```bash
npm run scan   # Public hygiene gate: 0 CJK, 0 personal paths/emails, 0 secrets, 0 delete APIs, strict plugin.json whitelist
npm test       # 35 automated unit, exporter, security, and adversarial red-team regression tests
```

| Verification Layer | Coverage &amp; Status |
|---|---|
| **Unit &amp; Negative Controls (`test/*.test.mjs`)** | **35/35 PASS** — all 36 primitives, 4 templates &times; 2 styles, PDF filter-free vector safeguard, PPTX `fmla` compliance, Visio multi-subpath &amp; inch-unit parity, fixpoint SVG sanitizer, prototype/DoS/ZIP hardening, single-process Python batching, strict `--strict` exit-code gating, box-itis / code-leak / rainbow / overlap / bypass negative controls |
| **Security &amp; Boundary Hardening** | Headless CSP + `--disable-javascript` + SVG `<script>`/`<foreignObject>`/`on*` stripping, base64 image allowlist, Windows path/ADS/UNC/reserved-name guards, ZIP bounds &amp; CRC32 checks, bounded fixed temp slots |
| **Desktop Office &amp; Visio Verification** | All 4 templates verified against OOXML XSD validator (`4/4 PASS`), real **Microsoft PowerPoint 2024** export (`4/4 PASS`), real **Microsoft Visio 2024 Professional** export (`4/4 PASS`), and PyMuPDF vector PDF inspection |
| **Cross-Platform CI** | GitHub Actions matrix across `ubuntu-latest`, `macos-latest`, and `windows-latest` &times; Node `22` &amp; `24` |

---

## Agent Skill Integration

Install FigForge into Antigravity via pure file copy (zero symlinks, zero global host config edits):

```bash
node bin/figforge.mjs install --host antigravity
```

The bundled [`skills/figforge/SKILL.md`](./skills/figforge/SKILL.md) guides coding and research agents through the 3-stage semantic blueprint &rarr; multi-format build &rarr; Red-Pen &amp; 3-Second Squint loop.

---

## License

MIT &mdash; see [LICENSE](./LICENSE).
