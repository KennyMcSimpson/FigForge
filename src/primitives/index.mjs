import { round2, shadeHex } from '../core/util.mjs';
import {
  renderIsoStack,
  renderTensor3D,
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
  const color = theme.resolveRoleColor(node.role, 'neutral');
  const commands = [
    {
      type: 'rect',
      x: round2(x),
      y: round2(y),
      w: round2(w),
      h: round2(h),
      rx: 4,
      fill: shadeHex(color, 0.86),
      stroke: color,
      strokeWidth: 1.1,
    },
  ];
  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + h / 2 + (node.sublabel ? -2 : 3.5)),
      text: node.label,
      fontSize: 9.5,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
  }
  if (node.sublabel) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + h / 2 + 10),
      text: node.sublabel,
      fontSize: 8.2,
      align: 'center',
      fill: theme.mutedInk,
    });
  }
  return { commands, isPlainBox: true };
}

export const PRIMITIVE_REGISTRY = Object.freeze({
  // Deep Learning / CV / Multimodal (8)
  'iso-stack': { category: 'dl-cv', description: '3D isometric stacked layers (frozen vs adapted slabs)', render: renderIsoStack },
  'tensor-3d': { category: 'dl-cv', description: 'Volumetric 3D feature map / tensor cube with internal slices', render: renderTensor3D },
  'patch-grid': { category: 'dl-cv', description: 'Visual input patchification / token grid', render: renderPatchGrid },
  'token-strip': { category: 'dl-cv', description: '1D segmented embedding / feature vector bar', render: renderTokenStrip },
  'trapezoid': { category: 'dl-cv', description: 'Tapering projection / pooling / encoder-decoder funnel', render: renderTrapezoid },
  'attention-heatmap': { category: 'dl-cv', description: 'Self or cross-attention matrix heatmap (supports causal mask)', render: renderAttentionHeatmap },
  'image-slot': { category: 'dl-cv', description: 'Sample image / anatomical cutout / grid-overlay slot', render: renderImageSlot },
  'layer-bar': { category: 'dl-cv', description: 'Slim normalization / head capsule (BNNeck, LN, Softmax)', render: renderLayerBar },

  // Biosignal / EEG / EMG (5)
  'eeg-traces': { category: 'biosignal', description: 'Multi-channel EEG time-series waveforms with event window', render: renderEegTraces },
  'emg-burst': { category: 'biosignal', description: 'Surface EMG burst signal with rectified RMS activation envelope', render: renderEmgBurst },
  'spectrogram': { category: 'biosignal', description: 'Time-frequency STFT / wavelet power spectrogram', render: renderSpectrogram },
  'topomap': { category: 'biosignal', description: '10-20 EEG scalp topography map with activation lobes', render: renderTopomap },
  'filter-bank': { category: 'biosignal', description: 'Frequency bandpass filter curves (delta/theta/alpha/beta/gamma)', render: renderFilterBank },

  // Multi-Agent Systems (5)
  'orchestrator-hub': { category: 'multi-agent', description: 'Central coordinator ring with radial spoke satellites', render: renderOrchestratorHub },
  'agent-role': { category: 'multi-agent', description: 'Minimalist role pill with badge medallion and role metadata', render: renderAgentRole },
  'tool-belt': { category: 'multi-agent', description: 'Horizontal callable tool / API spine rail', render: renderToolBelt },
  'memory-bank': { category: 'multi-agent', description: 'Layered cylindrical persistent memory store', render: renderMemoryBank },
  'gate-shield': { category: 'multi-agent', description: 'Deterministic verification / red-team / policy gate shield', render: renderGateShield },

  // Math Verbs & Formula Typesetting (10)
  'vector-projection': { category: 'math', description: 'Geometric orthogonal projection and residual decomposition (g-hat, r, r_perp)', render: renderVectorProjection },
  'low-rank-factor': { category: 'math', description: 'Low-rank matrix factorization / LoRA W = W0 + BA visual', render: renderLowRankFactor },
  'latent-contrast': { category: 'math', description: 'Contrastive learning pull-positive / push-negative manifold geometry', render: renderLatentContrast },
  'distribution-shift': { category: 'math', description: 'Two probability densities with KL / MMD domain alignment arrow', render: renderDistributionShift },
  'fourier-transform': { category: 'math', description: 'Time-domain wave to frequency-domain spectrum transformation', render: renderFourierTransform },
  'gradient-flow': { category: 'math', description: 'Forward activation vs dashed backward gradient with stop-grad barrier', render: renderGradientFlow },
  'loss-landscape': { category: 'math', description: 'Loss contour ellipses with optimization descent path to theta*', render: renderLossLandscape },
  'graph-message': { category: 'math', description: 'Graph neighborhood message passing and target aggregation', render: renderGraphMessage },
  'operator-node': { category: 'math', description: 'Compact circled mathematical operator (oplus, otimes, sum, concat)', render: renderOperatorNode },
  'formula-block': { category: 'math', description: 'Publication-typeset math equation stack (vector path or Unicode runs)', render: renderFormulaBlock },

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
  const entry = PRIMITIVE_REGISTRY[node.kind];
  if (!entry) {
    throw new Error(`Unknown primitive kind "${node.kind}" on node "${node.id}". Run "figforge primitives" to list valid kinds.`);
  }
  return entry.render(node, theme);
}
