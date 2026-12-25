import { normalizeHex, shadeHex } from './util.mjs';

/**
 * Publication-grade semantic color themes.
 * Every palette enforces restraint: white canvas + neutral slate + 2-3 semantic hues.
 */
export const THEMES = Object.freeze({
  'academic-blue-coral': {
    id: 'academic-blue-coral',
    name: 'Academic Blue & Coral (CVPR / NeurIPS)',
    canvas: '#FFFFFF',
    ink: '#1A2433',
    mutedInk: '#526071',
    hairline: '#CBD5E1',
    panelBg: '#F8FAFC',
    panelBorder: '#CBD5E1',
    roles: {
      primary: '#2B5B84',
      secondary: '#C94A38',
      accent: '#C98A2E',
      neutral: '#64748B',
      frozen: '#94A3B8',
      positive: '#2E7D5B',
    },
  },
  'nature-teal-amber': {
    id: 'nature-teal-amber',
    name: 'Nature Teal & Amber (Bio / EEG / Clinical)',
    canvas: '#FFFFFF',
    ink: '#172326',
    mutedInk: '#4E6066',
    hairline: '#CBD7DA',
    panelBg: '#F7FAFA',
    panelBorder: '#C7D6DA',
    roles: {
      primary: '#1E6F78',
      secondary: '#C96D2D',
      accent: '#4F5D8C',
      neutral: '#64748B',
      frozen: '#9AA8AD',
      positive: '#2A7B5F',
    },
  },
  'slate-indigo-rose': {
    id: 'slate-indigo-rose',
    name: 'Slate Indigo & Rose (Systems / Multi-Agent)',
    canvas: '#FFFFFF',
    ink: '#181D2B',
    mutedInk: '#525B70',
    hairline: '#D0D5E2',
    panelBg: '#F8F9FC',
    panelBorder: '#CFD5E4',
    roles: {
      primary: '#35508F',
      secondary: '#B8425B',
      accent: '#2F7A6F',
      neutral: '#64708A',
      frozen: '#9BA3B5',
      positive: '#2E7D5B',
    },
  },
  'okabe-ito-clean': {
    id: 'okabe-ito-clean',
    name: 'Okabe-Ito Colorblind-Safe Clean',
    canvas: '#FFFFFF',
    ink: '#1A1E24',
    mutedInk: '#535B66',
    hairline: '#D1D5DB',
    panelBg: '#F9FAFB',
    panelBorder: '#D1D5DB',
    roles: {
      primary: '#0072B2',
      secondary: '#D55E00',
      accent: '#009E73',
      neutral: '#6B7280',
      frozen: '#9CA3AF',
      positive: '#009E73',
    },
  },
  'monochrome-ink': {
    id: 'monochrome-ink',
    name: 'Monochrome Ink & Single Accent (Print / Math)',
    canvas: '#FFFFFF',
    ink: '#14181F',
    mutedInk: '#555E6B',
    hairline: '#CBD2DC',
    panelBg: '#FAFAFB',
    panelBorder: '#D2D7E0',
    roles: {
      primary: '#263859',
      secondary: '#B43E32',
      accent: '#4B5563',
      neutral: '#6B7280',
      frozen: '#9CA3AF',
      positive: '#263859',
    },
  },
});

export const STYLES = Object.freeze({
  'venue-clean': {
    id: 'venue-clean',
    name: 'Top-Venue Clean Vector',
    fontFamily: 'Arial, Helvetica, DejaVu Sans, sans-serif',
    serifFont: 'Georgia, Times New Roman, serif',
    monoFont: 'Consolas, DejaVu Sans Mono, monospace',
    roughness: 0,
    strokeWidth: 1.25,
    thinStroke: 0.9,
    boldStroke: 1.75,
    cornerRadius: 4,
  },
  'hand-drawn': {
    id: 'hand-drawn',
    name: 'Editorial Hand-Drawn Vector',
    fontFamily: 'Segoe Print, Comic Sans MS, Chalkboard SE, Arial, sans-serif',
    serifFont: 'Georgia, Times New Roman, serif',
    monoFont: 'Consolas, DejaVu Sans Mono, monospace',
    roughness: 0.85,
    strokeWidth: 1.45,
    thinStroke: 1.0,
    boldStroke: 2.0,
    cornerRadius: 5,
  },
});

export function resolveTheme(spec) {
  const base = THEMES[spec.theme] || THEMES['academic-blue-coral'];
  const style = STYLES[spec.style] || STYLES['venue-clean'];
  const roles = { ...base.roles };
  const paletteRegistry = {};

  if (spec.palette && typeof spec.palette === 'object') {
    for (const [role, entry] of Object.entries(spec.palette)) {
      if (typeof entry === 'string') {
        const hex = normalizeHex(entry, roles[role] || base.roles.primary);
        roles[role] = hex;
        paletteRegistry[role] = { color: hex, meaning: '' };
      } else if (entry && typeof entry === 'object' && entry.color) {
        const hex = normalizeHex(entry.color, roles[role] || base.roles.primary);
        roles[role] = hex;
        paletteRegistry[role] = { color: hex, meaning: String(entry.meaning || '').trim() };
      }
    }
  }

  return {
    ...base,
    style,
    roles,
    paletteRegistry,
    resolveRoleColor(roleOrHex, fallbackRole = 'primary') {
      if (!roleOrHex) return roles[fallbackRole] || base.roles.primary;
      if (roles[roleOrHex]) return roles[roleOrHex];
      if (typeof roleOrHex === 'string' && roleOrHex.startsWith('#')) {
        return normalizeHex(roleOrHex, roles[fallbackRole] || base.roles.primary);
      }
      return roles[fallbackRole] || base.roles.primary;
    },
    tint(hex, amount = 0.84) {
      return shadeHex(hex, amount);
    },
    darken(hex, amount = -0.22) {
      return shadeHex(hex, amount);
    },
  };
}
