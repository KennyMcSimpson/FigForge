<div align="center">

<img src="./assets/logo.svg" width="96" height="96" alt="FigForge Logo" />

<h1>FigForge</h1>

<p>
  <strong>De-AI Publication Diagram Compiler &amp; Red-Pen Squint Auditor — one semantic spec to editable SVG, LaTeX PDF, native PPTX, and native Visio (<code>.vsdx</code>).</strong>
</p>

<p>
  <a href="./.github/workflows/ci.yml"><img src="https://img.shields.io/badge/CI-Ubuntu%20%7C%20macOS%20%7C%20Windows-2B5B84?style=flat-square" alt="CI Matrix" /></a>
  <img src="https://img.shields.io/badge/Version-0.1.0-1E6F78?style=flat-square" alt="Version 0.1.0" />
  <img src="https://img.shields.io/badge/Node-%3E%3D22%20Zero--Deps-2E7D5B?style=flat-square" alt="Zero npm Dependencies" />
  <img src="https://img.shields.io/badge/Primitives-29%20Academic%20Visuals-C94A38?style=flat-square" alt="29 Primitives" />
  <img src="https://img.shields.io/badge/Outputs-SVG%20%7C%20PDF%20%7C%20PPTX%20%7C%20VSDX-35508F?style=flat-square" alt="Four Native Outputs" />
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-64748B?style=flat-square" alt="MIT License" /></a>
</p>

<p>
  <a href="#10-second-quickstart">Quickstart</a> &middot;
  <a href="#red-pen-de-ai-auditor">Red-Pen Auditor</a> &middot;
  <a href="#29-academic-visual-primitives">Visual Primitives</a> &middot;
  <a href="#four-native-editable-outputs">Four Outputs</a> &middot;
  <a href="#architecture">Architecture</a> &middot;
  <a href="#agent-skill-integration">Agent Skill</a>
</p>

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/hero-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./assets/hero-light.svg" />
  <img src="./assets/hero-light.svg" alt="Before vs After: Eliminating AI box-itis with FigForge" width="100%" />
</picture>

---

## Why FigForge?

AI-generated method diagrams usually fail in one of two ways:
1. **Pixel image generators** hallucinate garbled equations and force full regeneration to fix a single subscript.
2. **Naive SVG/Mermaid/box-diagram generators** suffer from **"AI box-itis"**: 50+ colored rounded rectangles, 6 competing fills, nested frames, and raw code leaks like `w_r = exp(a_r) / Sigma_{j}`.

**FigForge** solves both with a zero-dependency declarative compiler and a deterministic **Red-Pen De-AI Auditor**:
- **Zero box-itis**: Replace flat rectangles with 29 domain-authentic visual primitives (3D frozen/adapted slabs, 1D token strips, EEG waveforms, 10-20 topomaps, Multi-Agent hubs, and geometric mathematical verbs).
- **Real 3-Second Squint Test**: Gaussian-blur your rendered figure and score focal cluster fragmentation, whitespace balance, and semantic hue restraint — outputting a side-by-side diagnostic PNG.
- **Editable everywhere**: Emit clean **SVG**, print-ready **PDF**, native **PowerPoint (`.pptx`)** shapes, and native **Visio (`.vsdx`)** shapes + glued 1D connectors from a single `diagram.spec.json`.

---

## 10-Second Quickstart

```bash
# 1. Inspect local capabilities (zero npm install required)
node bin/figforge.mjs doctor

# 2. Build all 4 scientific showcase figures (SVG + PDF + PPTX + VSDX + PNG + Squint Audit)
node bin/figforge.mjs demo --out out/demo

# 3. Build your own spec in venue-clean or hand-drawn style with strict red-pen gating
node bin/figforge.mjs build src/templates/cv-orthogonal-fusion.json \
  --out out/my-paper \
  --formats svg,pdf,pptx,vsdx,png \
  --style venue-clean \
  --strict

# 4. Audit any existing .json, .svg, .pptx, .vsdx, or .png figure for AI box-itis & code leaks
node bin/figforge.mjs audit path/to/figure.svg --squint-out out/squint.png --strict
```

---

## Red-Pen De-AI Auditor

Every `figforge build` and `figforge audit` runs six deterministic checks:

| Gate ID | What It Catches | Fail / Warn Trigger |
|---|---|---|
| `SQUINT_SPINE` | Weak hierarchy that collapses into noisy color blocks when blurred | Real Gaussian blur (`PIL`/`numpy`/`scipy`) blob fragmentation, low whitespace, or >4 active hue bands |
| `BOX_ITIS` | Plain-rectangle overuse (`Block 1 -> Block 12`) and heavy nested boxes | Plain-box ratio >45% or >=8 plain boxes, sequential layer text boxes, or nesting depth >=2 |
| `VISUAL_VERBS` | Dense formula walls forcing readers to mentally simulate operations | >=4 stacked equations with zero companion geometric math-verb primitives |
| `SEMANTIC_PALETTE` | Undisciplined rainbow fills without clear semantic roles | >4 chromatic hue families or chromatic palette roles missing `"meaning"` |
| `ZERO_CODE_LEAK` | Raw ASCII/LaTeX identifiers leaking into figure prose | Any `w_r`, `_{j}`, `\mathcal`, `torch.*`, or `exp(a_r)` inside non-math text labels |
| `PRINT_GEOMETRY` | Overlapping nodes, out-of-bounds shapes, or unreadable tiny text | Bounding-box overlap >14%, canvas clipping, or scaled print size <4.0 pt at column width |

---

## 29 Academic Visual Primitives

| Domain | Primitives |
|---|---|
| **Deep Learning / CV / Multimodal (8)** | `iso-stack` (3D frozen/adapted layers), `tensor-3d`, `patch-grid`, `token-strip`, `trapezoid`, `attention-heatmap`, `image-slot`, `layer-bar` |
| **Biosignals / EEG / EMG (5)** | `eeg-traces`, `emg-burst`, `spectrogram`, `topomap` (10-20 scalp map), `filter-bank` |
| **Multi-Agent Systems (5)** | `orchestrator-hub`, `agent-role`, `tool-belt`, `memory-bank`, `gate-shield` |
| **Mathematical Verbs & Formulas (10)** | `vector-projection`, `low-rank-factor`, `latent-contrast`, `distribution-shift`, `fourier-transform`, `gradient-flow`, `loss-landscape`, `graph-message`, `operator-node`, `formula-block` |
| **Discouraged Fallback (1)** | `plain-box` (tracked by `BOX_ITIS` to discourage lazy box-heavy drafts) |

---

## Four Native Editable Outputs

| Format | Engine | Editable & Publication Guarantees |
|---|---|---|
| **SVG** | Zero-dep ESM | Semantic `<g id="node-...">` layers, explicit `<polygon>` arrowheads (no fragile `<marker>`), STIX vector `<path>` math (via optional `matplotlib`), dual `venue-clean` / `hand-drawn` styles |
| **PDF** | Headless Chrome/Edge or `matplotlib` | Crisp vector paths, dashed strokes, arrowheads, and subsetted fonts sized directly for LaTeX `\includegraphics` |
| **PPTX** | Zero-dep OOXML ZIP | Native PowerPoint `<p:sp>` preset shapes + `<a:custGeom>` 3D slabs/curves + `a:svgBlip` scalable vector formulas with transparent PNG fallback |
| **Visio `.vsdx`** | Zero-dep `[MS-VSDX]` OPC ZIP | Visio 2013+ `2012/main` schema, bottom-left inch geometry, editable shapes, and 1D dynamic connectors with `<Connects>` glue |

---

## Architecture

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/architecture-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./assets/architecture-light.svg" />
  <img src="./assets/architecture-light.svg" alt="FigForge Four-Stage Pipeline Architecture" width="100%" />
</picture>

---

## Agent Skill Integration

Install FigForge into Antigravity via pure file copy (zero symlinks, zero global host config edits):

```bash
node bin/figforge.mjs install --host antigravity
```

The bundled [`skills/figforge/SKILL.md`](./skills/figforge/SKILL.md) guides coding and research agents through the 3-stage semantic blueprint -> multi-format compile -> Red-Pen & 3-Second Squint verification loop.

---

## Verification & Hygiene

```bash
npm run scan   # Zero CJK, zero personal paths, zero secrets, zero delete APIs, strict plugin.json whitelist
npm test       # Unit, schema, exporter, security, and negative-control test suites
```

## License

MIT — see [LICENSE](./LICENSE).
