# Changelog

All notable changes to **FigForge** will be documented in this file.

## [0.5.0] - 2026-12-26

### Changed — Four Distinct Top-Venue Publication Presets & Ultra-Compact Layouts
- **First-Class Venue Profiles (`spec.venue`)**: Added 4 authentic publication profiles — `cvpr` (CVPR/ICCV/ICLR crisp sans-serif + STIX math, dashed module capsules, vertical hairline dividers), `nature` (Nature Portfolio official Arial/Helvetica sans-serif + bold upright lowercase `a, b, c, d` panel letters, zero boxes/headers), `systems` (SOSP/OSDI/Anthropic modern sans-serif + compact numbered `1/2/3` swimlane trays), and `theory` (NeurIPS/ICML/JMLR Computer Modern/STIX serif + LaTeX `\subfloat`-style `(a)-(h)` bottom subcaptions).
- **Eliminated Cookie-Cutter Top Underlined Headers**: Replaced uniform top banner headers across all 4 reference templates with venue-native labeling grammars (`nature-panel`, `dashed-capsule`, `systems-lane`, `divider-v`, and bottom subcaptions), synchronizing native Arial vs Times New Roman fonts across SVG, PDF, PPTX, and VSDX.
- **Ultra-Compact Panoramic Proportions (`2.65:1`–`3.12:1`)**: Trimmed 70-85 pt of dead vertical margin across all 4 templates (`860-884 x 276-334`), raising minimum double-column print legibility to `>= 4.83 pt`.

## [0.4.0] - 2026-12-26

### Changed — Panoramic Top-Venue Compactness & Zero-Slant Orthogonal Routing
- **Anti-Crooked-Arrow Router (`src/core/layout.mjs`)**: Near-aligned straight connectors automatically snap to exact horizontal (`y1 === y2`) or vertical (`x1 === x2`) centerlines; larger off-axis jumps auto-upgrade to crisp 90-degree rounded-orthogonal elbows with optional shared `busX` / `busY` fan-out/fan-in rails. Zero accidental slanted or wavy arrows.
- **Tight Panoramic Top-Venue Proportions (`2.4:1`–`2.7:1`)**: Tightened all 4 reference templates (`cv-orthogonal-fusion`, `eeg-cross-subject-decode`, `multi-agent-governed-loop`, `math-verbs-showcase`) to match VGGT (CVPR'25 Best Paper), SAM 2 (ICLR'25), VAR (NeurIPS'24 Best Paper), and LaBraM (ICLR'24) spatial density, raising smallest printed typography to `>= 4.55 pt` at 183 mm width.
- **Scientific Spatial-Field & Region-Mask Visuals**: Replaced synthetic pedestrian placeholder fallbacks in `image-slot` with high-resolution continuous 2D spatial feature/depth fields (`spatial-field` / `grid-overlay` with VGGT-style patch grids) and clean regional spatial-attention maps (`region-mask`), while preserving full base64 photo embedding (`props.src`).

## [0.3.0] - 2026-12-26

### Changed — Pure-White Box-Free Top-Venue Paper Craft Overhaul
- **Zero-Box Pure White Paper & Classic Academic Serif**: Replaced SaaS card frames, colored outer panels, step-number badges, and CSS drop shadows with pure-white (`#FFFFFF`) paper, Times New Roman / STIX Two Text serif typography, razor-crisp `0.95-1.15pt` strokes, `paper-header` section titles, and LaBraM-style `compact-module` enclosures.
- **36 Academic Visual Primitives (+3 New)**:
  - Added `perspective-grid` (tilted 3D patch sheet), `prism-layer` (slim 3D vertical prism), and `heatmap-strip` (discrete 1D feature barcodes with crisp white gaps).
  - Rebuilt `iso-stack` into PlotNeuralNet / CVPR tilted 3D gridded slabs (smooth vertical tonal gradient + single compound white spatial lattice path + bright top rim + narrow vertical 3D thickness edge).
  - Rebuilt `tensor-3d` into a gridded volumetric feature cube (`6x10` Gaussian-focused spatial cells + shaded depth slices).
  - Upgraded `image-slot` with smooth-union 3D-lit procedural pedestrian figures and 6-part soft anatomical confidence heatmap masks (`figure-rgb` / `figure-part`) with clean vector fallbacks.
  - Upgraded `vector-projection` to authentic naked orthogonal projection geometry with a circular unit-sphere arc (`g-hat`, `f*`, `alpha r-hat_perp`, `r`, `r_perp`, `r-hat_perp`) and true typographic subscript/superscript `runs` across SVG and PPTX.
- **Visio 2024 Multi-Subpath & Cross-Engine Parity**: Upgraded `vsdx.mjs` (`multiPathShapeXml`) to emit valid multi-section `<Section N="Geometry" IX="k">` shapes for compound lattice paths with zero diagonal jump lines, verified across real Microsoft PowerPoint 2024 and Visio 2024 Professional COM exports.

## [0.2.0] - 2026-12-26

### Changed — Top-Venue Publication Aesthetics Overhaul
- **5-Step Optical Pastel Theme Ramps**: Recalibrated all 5 themes (`academic-blue-coral`, `nature-teal-amber`, `slate-indigo-rose`, `okabe-ito-clean`, `monochrome-ink`) to CVPR/ICLR/NeurIPS Best Paper, Nature Biomedical Engineering, and Anthropic Research aesthetics (`wash`, `fill`, `fill2`, `border`, `strong`, `ink`).
- **Scene IR v2 & Smooth Geometry**: Added `soft-zone`, `dashed-loop`, and `clean-divider` panel styles; rounded-orthogonal (`Q` arcs) and cubic-Bezier (`C`) connectors; sleek notched stealth arrowheads; white pill edge labels; micro-gradients (`gradFill`); and soft elevation shadows (`shadow: 'sm'|'md'`).
- **33 Visual Primitives (+4 New) & 21 Minimalist Vector Icons**:
  - Added `depth-stack` (SAM 2 ghost stack), `token-grid` (VGGT/LaBraM candy tiles), `mlp-graph` (minimalist node-link head), and `brain-cortex` (lateral cerebral cortex silhouette with sulci & focus hotspot).
  - Upgraded `eeg-traces`, `emg-burst`, `filter-bank`, `distribution-shift`, `fourier-transform`, and `loss-landscape` to silky cubic-Bezier curves (`Catmull-Rom`), Nature L-shaped scale bars, and tilted contours.
  - Upgraded `spectrogram` and `topomap` with batched high-resolution smooth scientific rasters (Crameri `batlow`/`viridis` Morlet spectrograms + MNE-style antialiased 10-20 dipole scalp topomaps) with clean pure-vector fallbacks.
  - Replaced clipart agent shapes with Anthropic-grade elevated icon-badged cards, tool docks, tiered memory cards, and deterministic `PASS / REJECT` shield cards powered by 21 pure-vector icons (`src/primitives/icons.mjs`).
- **Four-Format Fidelity & Vector PDF Safeguard**:
  - Added filter-free `forPdf: true` SVG compilation path to prevent Chromium SVG filter rasterization (`Chromium 360404666`), preserving 100% crisp vector PDFs.
  - Upgraded native `.pptx` exporter with valid OOXML `roundRect` `fmla="val N"`, `<a:gradFill>`, `<a:outerShdw>`, native `<a:quadBezTo>`/`<a:cubicBezTo>` Bezier paths, and stealth arrowheads.
  - Upgraded native `.vsdx` exporter with flattened smooth curve paths, dynamic theme colors, and vector fallbacks for procedural fields.

## [0.1.0] - 2026-12-25

### Added
- Zero-dependency ESM declarative diagram compiler (`diagram.spec.json` -> Scene IR).
- 29 publication-grade visual primitives spanning Deep Learning/CV/Multimodal, Biosignals (EEG/EMG), Multi-Agent systems, and Mathematical Verbs.
- Native cross-platform exporters for semantic editable **SVG**, print-ready **PDF**, native **PowerPoint (.pptx)** with `a:svgBlip` vector math, and native **Visio (.vsdx)** (`[MS-VSDX]` 2012/main XML + 1D dynamic connectors with `<Connects>` glue).
- Deterministic `$0` **Red-Pen De-AI Auditor** covering 6 checks: `BOX_ITIS`, `VISUAL_VERBS`, `SEMANTIC_PALETTE`, `ZERO_CODE_LEAK`, `PRINT_GEOMETRY`, and real Gaussian **3-Second Squint Test** (`SQUINT_SPINE`) with side-by-side diagnostic PNG output.
- Dual aesthetic presets (`venue-clean` and `hand-drawn`) and 5 colorblind-aware academic themes.
- 4 complete scientific reference templates (`cv-orthogonal-fusion`, `eeg-cross-subject-decode`, `multi-agent-governed-loop`, `math-verbs-showcase`).
- Pure-file-copy Antigravity plugin installer, `SKILL.md` agent workflow, public hygiene scanner, and cross-platform CI workflow.
