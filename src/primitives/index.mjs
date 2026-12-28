import { round2 } from '../core/util.mjs';
import {
  renderIsoStack,
  renderTensor3D,
  renderPerspectiveGrid,
  renderPrismLayer,
  renderHeatmapStrip,
  renderDepthStack,
  renderTokenGrid,
  renderMlpGraph,
  renderPatchGrid,
  renderTokenStrip,
  renderTrapezoid,
  renderAttentionHeatmap,
  renderImageSlot,
  renderLayerBar,
} from './dl.mjs';
import {
  renderEegTraces,
  renderEmgBurst,
  renderSpectrogram,
  renderTopomap,
  renderFilterBank,
  renderBrainCortex,
} from './biosignal.mjs';
import {
  renderOrchestratorHub,
  renderAgentRole,
  renderToolBelt,
  renderMemoryBank,
  renderGateShield,
} from './agent.mjs';
import {
  renderVectorProjection,
  renderLowRankFactor,
  renderLatentContrast,
  renderDistributionShift,
  renderFourierTransform,
  renderGradientFlow,
  renderLossLandscape,
  renderGraphMessage,
  renderOperatorNode,
} from './math.mjs';
import { renderFormulaBlock } from './formula.mjs';

/**
 * Fallback plain box — deliberately tracked as `isPlainBox: true` so the
 * Red-Pen De-AI Auditor flags diagrams suffering from "box-itis".
 */
function renderPlainBox(node, theme) {
  const { x, y, w, h } = node;
  const ramp = theme.resolveRamp(node.role, 'neutral');
  const commands = [
    {
      type: 'rect',
      x: round2(x),
      y: round2(y),
      w: round2(w),
      h: round2(h),
      rx: 3,
      fill: ramp.wash,
      stroke: ramp.border,
      strokeWidth: 0.9,
    },
  ];
  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + h / 2 + (node.sublabel ? -2 : 3.5)),
      text: node.label,
      fontSize: 9.6,
      fontWeight: 'bold',
      align: 'center',
      fill: ramp.ink,
    });
  }
  if (node.sublabel) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + h / 2 + 10.5),
      text: node.sublabel,
      fontSize: 8.6,
      align: 'center',
      fill: theme.mutedInk,
    });
  }
  return { commands, isPlainBox: true };
}

export const PRIMITIVE_REGISTRY = Object.freeze({
  // Deep Learning / CV / Multimodal (14)
  'iso-stack': { category: 'dl-cv', description: 'Architectural thin 3D isometric stacked layers with frozen/adapted brackets', render: renderIsoStack },
  'tensor-3d': { category: 'dl-cv', description: '3D gridded volumetric feature cube with etched spatial lattice and channel slices', render: renderTensor3D },
  'perspective-grid': { category: 'dl-cv', description: 'Tilted 3D isometric patchification / multi-scale token sheet', render: renderPerspectiveGrid },
  'prism-layer': { category: 'dl-cv', description: 'Slim architectural 3D vertical prism (GeM, BNNeck, L2 norm, Linear)', render: renderPrismLayer },
  'heatmap-strip': { category: 'dl-cv', description: 'Continuous 1D multi-bin feature heatmap vector bar', render: renderHeatmapStrip },
  'depth-stack': { category: 'dl-cv', description: 'Perspective-fading ghost layer stack (SAM 2 style encoder / memory bank)', render: renderDepthStack },
  'token-grid': { category: 'dl-cv', description: 'Crisp borderless token tile matrix (VGGT / LaBraM style)', render: renderTokenGrid },
  'mlp-graph': { category: 'dl-cv', description: 'Minimalist multi-layer neural node-link prediction head graph', render: renderMlpGraph },
  'patch-grid': { category: 'dl-cv', description: 'Visual input patchification / token grid', render: renderPatchGrid },
  'token-strip': { category: 'dl-cv', description: '1D segmented embedding / feature vector bar', render: renderTokenStrip },
  'trapezoid': { category: 'dl-cv', description: 'Tapering projection / pooling / encoder-decoder funnel', render: renderTrapezoid },
  'attention-heatmap': { category: 'dl-cv', description: 'Structured Transformer attention matrix heatmap', render: renderAttentionHeatmap },
  'image-slot': { category: 'dl-cv', description: 'Photographic / 3D-lit anatomical figure & soft confidence mask cutout slot', render: renderImageSlot },
  'layer-bar': { category: 'dl-cv', description: 'Clean flat normalization / head bar (Conv, GN, GELU, BNNeck, LN)', render: renderLayerBar },

  // Biosignal / EEG / EMG (6)
  'eeg-traces': { category: 'biosignal', description: 'Smooth cubic Bezier multi-channel EEG traces with patch dividers and Nature L-scale bar', render: renderEegTraces },
  'emg-burst': { category: 'biosignal', description: 'Surface EMG contraction bursts with smooth Bezier RMS activation envelope', render: renderEmgBurst },
  'spectrogram': { category: 'biosignal', description: 'High-resolution smooth Morlet time-frequency spectrogram (batlow/viridis) with colorbar', render: renderSpectrogram },
  'topomap': { category: 'biosignal', description: 'MNE-style smooth antialiased 10-20 EEG scalp topography map with Bezier head & electrodes', render: renderTopomap },
  'filter-bank': { category: 'biosignal', description: 'Smooth Bezier Gaussian frequency bandpass curves (delta/theta/alpha/beta/gamma)', render: renderFilterBank },
  'brain-cortex': { category: 'biosignal', description: 'Lateral cerebral cortex editorial vector silhouette with sulci & cortical activation focus', render: renderBrainCortex },

  // Multi-Agent Systems (5)
  'orchestrator-hub': { category: 'multi-agent', description: 'Clean coordinator hub with orbit satellites and minimalist compass icon', render: renderOrchestratorHub },
  'agent-role': { category: 'multi-agent', description: 'Crisp architectural role module with accent rail, vector icon, and status tag', render: renderAgentRole },
  'tool-belt': { category: 'multi-agent', description: 'Horizontal CLI tool bus with matching vector icons', render: renderToolBelt },
  'memory-bank': { category: 'multi-agent', description: 'Tiered persistent memory store with database icon and index bars', render: renderMemoryBank },
  'gate-shield': { category: 'multi-agent', description: 'High-contrast deterministic verification checkpoint with shield-check icon and PASS/REJECT tags', render: renderGateShield },

  // Math Verbs & Formula Typesetting (10)
  'vector-projection': { category: 'math', description: 'Naked orthogonal projection & residual geometry with circular unit-sphere arc', render: renderVectorProjection },
  'low-rank-factor': { category: 'math', description: 'Low-rank matrix factorization / LoRA W = W0 + BA visual', render: renderLowRankFactor },
  'latent-contrast': { category: 'math', description: '3D-equator hypersphere contrastive pull-positive / push-negative geometry', render: renderLatentContrast },
  'distribution-shift': { category: 'math', description: 'Smooth Bezier probability densities with KL / MMD domain alignment arrow', render: renderDistributionShift },
  'fourier-transform': { category: 'math', description: 'Smooth Bezier time-domain wave to spectral magnitude bars transformation', render: renderFourierTransform },
  'gradient-flow': { category: 'math', description: 'Forward activation vs dashed backward gradient with stop-grad barrier', render: renderGradientFlow },
  'loss-landscape': { category: 'math', description: 'Tilted 4-ring smooth loss contours with curved optimization trajectory to theta*', render: renderLossLandscape },
  'graph-message': { category: 'math', description: 'Graph neighborhood message passing and target aggregation', render: renderGraphMessage },
  'operator-node': { category: 'math', description: 'Compact circled mathematical operator (oplus, odot, otimes, sum, check)', render: renderOperatorNode },
  'formula-block': { category: 'math', description: 'Publication-typeset naked STIX math equation stack', render: renderFormulaBlock },

  // Fallback (discouraged by red-pen auditor)
  'plain-box': { category: 'fallback', description: 'Plain text rectangle (discouraged; triggers box-itis audit penalty when overused)', render: renderPlainBox },
});

export function listPrimitives() {
  return Object.entries(PRIMITIVE_REGISTRY).map(([kind, meta]) => ({
    kind,
    category: meta.category,
    description: meta.description,
  }));
}

export function renderNodePrimitive(node, theme) {
  const entry = typeof node?.kind === 'string' && Object.hasOwn(PRIMITIVE_REGISTRY, node.kind)
    ? PRIMITIVE_REGISTRY[node.kind]
    : null;
  if (!entry) {
    throw new Error(`Unknown primitive kind "${node.kind}" on node "${node.id}". Run "figforge primitives" to list valid kinds.`);
  }
  return entry.render(node, theme);
}
