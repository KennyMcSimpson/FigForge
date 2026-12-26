---
name: figforge
description: Publication-grade De-AI academic architecture & flowchart compiler (editable SVG, vector PDF, native PPTX, native Visio .vsdx) with a deterministic Red-Pen Auditor and 3-Second Squint Test. Use when creating, auditing, or redesigning research method diagrams, model architectures (CV/DL/Multimodal), biosignal (EEG/EMG) pipelines, multi-agent closed loops, or mathematical concept visuals. Do not use for empirical data plots (use matplotlib/R data plotting instead).
---

# FigForge — De-AI Academic Diagram Compiler & Red-Pen Auditor

## Resolve `<pluginRoot>` Dynamically

Never hardcode absolute user paths. Resolve `<pluginRoot>` relative to this `SKILL.md` (`../..`), or read `cliPath` from `.local-config.json` inside the installed skill/plugin directory.

CLI entrypoint:
```bash
node "<pluginRoot>/bin/figforge.mjs" <command> [args...]
```

## Five Non-Negotiable De-AI Rules

Before drawing a single shape, answer: **"What is the ONE thing a reviewer must grasp in 3 seconds?"**

1. **3-Second Squint Spine (`SQUINT_SPINE`)**: Blur the figure until every word disappears. If only a soup of colored blocks remains, the hierarchy failed. One unmistakable directional spine must survive the squint.
2. **Replace Boxes With What Things Look Like & Match Venue Grammar (`BOX_ITIS`)**: Ask *"what does it physically look like?"* for every box, and match the exact target journal's visual language using `spec.venue` (`cvpr` / `nature` / `systems` / `theory`) — **never** slap a uniform row of underlined top banners across every paper type:
   - **`cvpr` (CVPR / ICCV / ICLR)**: crisp sans-serif component labels + STIX math, VGGT-style `dashed-capsule` and FlashAttention `divider-v` separators, zero top banners (`iso-stack`, `tensor-3d`, `perspective-grid`, `heatmap-strip`, `image-slot` spatial fields).
   - **`nature` (Nature / Nature BME / Neurosci)**: strict `Arial`/`Helvetica` sans-serif, bold upright lowercase `a, b, c, d` `nature-panel` corner labels, zero boxes/underlines (`eeg-traces`, `brain-cortex`, `topomap`, `spectrogram`, `filter-bank`, `emg-burst`).
   - **`systems` (SOSP / OSDI / ACL / Agents)**: clean modern sans-serif, compact numbered `systems-lane` trays (`1`, `2`, `3`), shared-trunk 90-degree orthogonal `busX` rails (`orchestrator-hub`, `agent-role`, `tool-belt`, `memory-bank`, `gate-shield`).
   - **`theory` (NeurIPS / ICML / JMLR Math)**: classic STIX / Computer Modern serif, LaTeX `(a)...(h)` bottom subcaptions, zero top headers (`vector-projection`, `low-rank-factor`, `latent-contrast`, `distribution-shift`, `fourier-transform`, `gradient-flow`, `loss-landscape`, `graph-message`).
3. **Draw the Verb Inside Every Formula (`VISUAL_VERBS`)**: Never dump a wall of equations and expect the reader to simulate them mentally. Pair key equations with visual math-verb primitives (`vector-projection`, `low-rank-factor`, `latent-contrast`, `distribution-shift`, `fourier-transform`, `gradient-flow`, `loss-landscape`, `graph-message`).
4. **One Color, One Semantic Job (`SEMANTIC_PALETTE`)**: Limit chromatic hues to 2–3 roles on a crisp white canvas plus neutral gray for frozen/auxiliary elements. Every chromatic role in `spec.palette` must carry an explicit `"meaning"` string. If a color cannot justify itself, delete it.
5. **Typeset Math, Zero Leaked Code (`ZERO_CODE_LEAK`)**: Never leak raw ASCII/LaTeX identifiers (`w_r`, `_{j}`, `\mathcal`, `torch.*`, `exp(a_r)`) into prose labels. Put equations inside `formula-block` / `footerFormula` (compiled into crisp STIX vector paths) or proper Unicode symbols.

## Mandatory 3-Stage Workflow

### Stage 1 — Inspect Environment & Primitives
```bash
node "<pluginRoot>/bin/figforge.mjs" doctor --json
node "<pluginRoot>/bin/figforge.mjs" primitives
```

### Stage 2 — Author `diagram.spec.json` & Compile Four Native Formats
Write a clean semantic `diagram.spec.json` (refer to `<pluginRoot>/src/templates/*.json` for complete publication blueprints across CV/Multimodal, EEG/EMG, Multi-Agent, and Math Verbs), then compile:

```bash
node "<pluginRoot>/bin/figforge.mjs" build path/to/diagram.spec.json \
  --out path/to/output \
  --formats svg,pdf,pptx,vsdx,png \
  --style venue-clean \
  --strict
```

- Switch `--style hand-drawn` for an editorial hand-sketched aesthetic while keeping exact mathematical alignment and editable vector export.
- All four targets are generated from the same Scene IR:
  - `.svg` — clean semantic `<g>` layers, explicit `<polygon>` arrowheads, embedded vector math paths.
  - `.pdf` — print-ready vector PDF for LaTeX `\includegraphics`.
  - `.pptx` — zero-dependency native editable PowerPoint shapes + `a:svgBlip` vector equations.
  - `.vsdx` — zero-dependency `[MS-VSDX]` Visio 2013+ shapes + 1D dynamic connectors with `<Connects>` glue.

### Stage 3 — Red-Pen & 3-Second Squint Verification Loop
Never deliver a figure before verifying both the numeric Red-Pen report AND visually inspecting the rendered `.png` + `.squint-compare.png`:

```bash
node "<pluginRoot>/bin/figforge.mjs" audit path/to/existing-or-new-figure.svg \
  --squint-out path/to/squint-compare.png \
  --strict --json
```

If any check returns `FAIL` (`BOX_ITIS`, `VISUAL_VERBS`, `SEMANTIC_PALETTE`, `ZERO_CODE_LEAK`, `PRINT_GEOMETRY`, or `SQUINT_SPINE`), apply the emitted `actions`, rebuild, and re-audit until `verdict === "PASS"`.

## Safety & Scope Guardrails

- **No empirical data fabrication**: FigForge builds conceptual/method/architecture diagrams; empirical charts from experimental numbers must still be plotted directly from real data.
- **Zero deletion APIs & zero shell execution**: FigForge never deletes user files and never passes commands through a shell.
- **Verify exit codes**: Treat `--strict` exit code `0` plus visual inspection of rendered PNG/squint output as the completion gate.
