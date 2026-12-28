import { normalizeHex, shadeHex } from './util.mjs';

/**
 * Top-venue academic publication palettes (CVPR / ICLR / NeurIPS / TPAMI / Nature BME).
 * Designed for crisp pure-white paper (#FFFFFF), classic academic serif typography,
 * authoritative steel-blue / crimson / teal architectural accents, and zero SaaS dashboard clutter.
 *
 * Each role provides a 6-step optical ramp:
 *   wash   : ultra-light functional highlight (used only inside compact internal modules)
 *   fill   : soft publication fill
 *   fill2  : deeper gradient stop for 3D architectural depth
 *   border : crisp architectural hairline border
 *   strong : authoritative ink / vector / accent color
 *   ink    : deep readable label ink
 */
function makeRamp(wash, fill, fill2, border, strong, ink) {
  return Object.freeze({ wash, fill, fill2, border, strong, ink });
}

export const THEMES = Object.freeze({
  // Default: Classic CVPR / TPAMI / ICCV Architectural Steel-Blue & Crimson on Pure White Paper
  'academic-blue-coral': {
    id: 'academic-blue-coral',
    name: 'CVPR / TPAMI Architectural Steel-Blue & Crimson',
    canvas: '#FFFFFF',
    surface: '#FFFFFF',
    ink: '#111827',
    mutedInk: '#475569',
    subtleInk: '#64748B',
    hairline: '#CBD5E1',
    panelBg: '#F8FAFC',
    panelBorder: '#CBD5E1',
    edgeStroke: '#334155',
    roles: {
      primary: '#2B5B84',
      secondary: '#B03A2E',
      accent: '#2F7A5B',
      amber: '#C4822A',
      violet: '#8A74B5',
      neutral: '#475569',
      frozen: '#7C8797',
      positive: '#2F7A5B',
    },
    ramps: {
      primary:   makeRamp('#EEF4FA', '#C7DCF0', '#8FB4D8', '#2B5B84', '#234B72', '#15314D'),
      secondary: makeRamp('#FDF1EF', '#F3CBC5', '#DC8E82', '#B03A2E', '#A83228', '#6E1E17'),
      accent:    makeRamp('#EDF7F2', '#CBEAD9', '#8EC7A9', '#2F7A5B', '#276B4F', '#174231'),
      amber:     makeRamp('#FDF6EB', '#F6DFB8', '#E2B46E', '#C4822A', '#B5731D', '#6E4209'),
      violet:    makeRamp('#F4F2FB', '#E0DAF4', '#BFB3E3', '#8A74B5', '#755FA3', '#3A2B5E'),
      frozen:    makeRamp('#F4F6F8', '#E4E8EE', '#CBD2DC', '#727E8E', '#64748B', '#334155'),
      neutral:   makeRamp('#F6F7F9', '#E9EDF2', '#D5DCE5', '#8B95A5', '#475569', '#1E293B'),
      positive:  makeRamp('#EDF7F2', '#CBEAD9', '#8EC7A9', '#2F7A5B', '#276B4F', '#174231'),
    },
    colormap: 'viridis',
    divergingMap: 'rdbu',
  },

  // Nature / Nature BME / LaBraM EEG & Clinical Biosignal on Pure White Paper
  'nature-teal-amber': {
    id: 'nature-teal-amber',
    name: 'Nature Biomedical Teal & Rust (EEG / Clinical)',
    canvas: '#FFFFFF',
    surface: '#FFFFFF',
    ink: '#111827',
    mutedInk: '#475569',
    subtleInk: '#64748B',
    hairline: '#CBD5E1',
    panelBg: '#F6FAFA',
    panelBorder: '#C4D8DA',
    edgeStroke: '#334155',
    roles: {
      primary: '#1B6E78',
      secondary: '#C45B2C',
      accent: '#3E6599',
      amber: '#C48826',
      violet: '#9279B5',
      neutral: '#52656B',
      frozen: '#76888F',
      positive: '#267A5E',
    },
    ramps: {
      primary:   makeRamp('#EDF7F7', '#C8E6E8', '#8FC5CA', '#1B6E78', '#165D66', '#0E3E45'),
      secondary: makeRamp('#FDF3EC', '#F6D7C3', '#E3A47E', '#C45B2C', '#B64E20', '#6E2E10'),
      accent:    makeRamp('#EEF3FA', '#CDDDF2', '#95B5DF', '#3E6599', '#325687', '#1D3557'),
      amber:     makeRamp('#FDF7EC', '#F6E2B8', '#E2BD6B', '#C48826', '#AE751A', '#634109'),
      violet:    makeRamp('#F5F2FA', '#E3DCF0', '#C5B5DE', '#9279B5', '#7B62A0', '#3E2B5C'),
      frozen:    makeRamp('#F4F6F7', '#E4EAEC', '#CBD4D8', '#6D8087', '#607379', '#334247'),
      neutral:   makeRamp('#F6F8F8', '#E9EEEF', '#D4DDE0', '#87989E', '#52656B', '#1E2D32'),
      positive:  makeRamp('#ECF6F2', '#C7E7DB', '#88C4AE', '#267A5E', '#1F6A51', '#124232'),
    },
    colormap: 'batlow',
    divergingMap: 'rdbu',
  },

  // ICLR / MLSys / Anthropic Editorial Systems & Multi-Agent on Crisp Paper
  'slate-indigo-rose': {
    id: 'slate-indigo-rose',
    name: 'ICLR Systems Slate-Blue, Rust & Sage',
    canvas: '#FFFFFF',
    surface: '#FFFFFF',
    ink: '#111827',
    mutedInk: '#4B5563',
    subtleInk: '#6B7280',
    hairline: '#D1D5DB',
    panelBg: '#F8F9FA',
    panelBorder: '#D1D5DB',
    edgeStroke: '#374151',
    roles: {
      primary: '#355B8C',
      secondary: '#B84A39',
      accent: '#3D7A5A',
      amber: '#B88428',
      violet: '#6C5A99',
      neutral: '#525C68',
      frozen: '#7E8691',
      positive: '#3D7A5A',
    },
    ramps: {
      primary:   makeRamp('#EFF4FA', '#CEDDF0', '#96B5DB', '#355B8C', '#2B4C78', '#1A3152'),
      secondary: makeRamp('#FCF1EE', '#F4CFC8', '#DF9689', '#B84A39', '#A63D2D', '#6B2217'),
      accent:    makeRamp('#EEF6F1', '#CCE6D7', '#90C4A7', '#3D7A5A', '#31684B', '#1C402D'),
      amber:     makeRamp('#FCF7EC', '#F4E1B8', '#DEC077', '#B88428', '#9E6E1C', '#5C3F0B'),
      violet:    makeRamp('#F4F2FA', '#DFD9F0', '#B6A9DB', '#6C5A99', '#5A4985', '#362B54'),
      frozen:    makeRamp('#F4F5F7', '#E5E7EB', '#CFD4DC', '#727A85', '#646D78', '#374151'),
      neutral:   makeRamp('#F6F7F8', '#EAECEF', '#D5D9E0', '#8A919C', '#525C68', '#1F2937'),
      positive:  makeRamp('#EEF6F1', '#CCE6D7', '#90C4A7', '#3D7A5A', '#31684B', '#1C402D'),
    },
    colormap: 'viridis',
    divergingMap: 'vik',
  },

  // Okabe-Ito Colorblind-Safe Pure Paper
  'okabe-ito-clean': {
    id: 'okabe-ito-clean',
    name: 'Okabe-Ito Colorblind-Safe Publication Paper',
    canvas: '#FFFFFF',
    surface: '#FFFFFF',
    ink: '#111827',
    mutedInk: '#4B5563',
    subtleInk: '#6B7280',
    hairline: '#D1D5DB',
    panelBg: '#F8FAFC',
    panelBorder: '#CBD5E1',
    edgeStroke: '#374151',
    roles: {
      primary: '#0072B2',
      secondary: '#D55E00',
      accent: '#009E73',
      amber: '#9A6300',
      violet: '#CC79A7',
      neutral: '#64748B',
      frozen: '#7C8999',
      positive: '#009E73',
    },
    ramps: {
      primary:   makeRamp('#EDF6FC', '#CBE6F8', '#89C4EC', '#0072B2', '#006199', '#003C61'),
      secondary: makeRamp('#FFF3EB', '#FAD7C0', '#EF9E68', '#D55E00', '#BD5200', '#753200'),
      accent:    makeRamp('#ECF9F5', '#C5EDE1', '#7ACDB5', '#009E73', '#008560', '#00523B'),
      amber:     makeRamp('#FFF9EB', '#FBE6B5', '#F0C35E', '#B87700', '#9A6300', '#6B4600'),
      violet:    makeRamp('#FCF2F7', '#F2D6E6', '#DC9EC2', '#B55B8F', '#9E4B7B', '#5E2747'),
      frozen:    makeRamp('#F4F6F8', '#E5E9EF', '#CDD4DE', '#6F7E8F', '#64748B', '#334155'),
      neutral:   makeRamp('#F6F8FA', '#EAEFF4', '#D2DAE3', '#8895A4', '#64748B', '#334155'),
      positive:  makeRamp('#ECF9F5', '#C5EDE1', '#7ACDB5', '#009E73', '#008560', '#00523B'),
    },
    colormap: 'viridis',
    divergingMap: 'rdbu',
  },

  // Crisp Monochrome Print Ink + Single Accent
  'monochrome-ink': {
    id: 'monochrome-ink',
    name: 'Monochrome Print Ink & Single Accent',
    canvas: '#FFFFFF',
    surface: '#FFFFFF',
    ink: '#111827',
    mutedInk: '#4B5563',
    subtleInk: '#6B7280',
    hairline: '#D1D5DB',
    panelBg: '#F8F9FA',
    panelBorder: '#CBD5E1',
    edgeStroke: '#374151',
    roles: {
      primary: '#2C4A70',
      secondary: '#B03A2E',
      accent: '#475569',
      amber: '#8B7355',
      violet: '#5B6278',
      neutral: '#64748B',
      frozen: '#808894',
      positive: '#2C4A70',
    },
    ramps: {
      primary:   makeRamp('#F0F4F8', '#D3E0EE', '#9BB5D2', '#2C4A70', '#233D5E', '#14253B'),
      secondary: makeRamp('#FDF1EF', '#F3CBC5', '#DC8E82', '#B03A2E', '#9E3126', '#661C15'),
      accent:    makeRamp('#F4F5F7', '#E4E7EC', '#C5CCD6', '#475569', '#374151', '#1E293B'),
      amber:     makeRamp('#F7F5F0', '#E6DFD3', '#C9BCAA', '#8B7355', '#756046', '#473929'),
      violet:    makeRamp('#F3F4F7', '#DFE2EC', '#B6BCCF', '#5B6278', '#4A5063', '#2B2F3B'),
      frozen:    makeRamp('#F5F6F8', '#E5E8EC', '#CFD4DC', '#727A86', '#6B7280', '#374151'),
      neutral:   makeRamp('#F6F7F8', '#E9ECEF', '#D2D7DE', '#89929E', '#64748B', '#334155'),
      positive:  makeRamp('#F0F4F8', '#D3E0EE', '#9BB5D2', '#2C4A70', '#233D5E', '#14253B'),
    },
    colormap: 'batlow',
    divergingMap: 'rdbu',
  },
});

export const VENUES = Object.freeze({
  cvpr: {
    id: 'cvpr',
    name: 'CVPR / ICCV / ICLR (Vision & Multimodal)',
    fontFamily: 'Helvetica Neue, Arial, Segoe UI, sans-serif',
    officeFont: 'Arial',
    preferSans: true,
    defaultPrintWidthMm: 175,
  },
  nature: {
    id: 'nature',
    name: 'Nature / Nature BME (Biosignals & Life Sciences)',
    fontFamily: 'Arial, Helvetica Neue, Helvetica, sans-serif',
    officeFont: 'Arial',
    preferSans: true,
    defaultPrintWidthMm: 183,
  },
  systems: {
    id: 'systems',
    name: 'SOSP / OSDI / ACL Systems & Agents',
    fontFamily: 'Segoe UI, Helvetica Neue, Arial, sans-serif',
    officeFont: 'Arial',
    preferSans: true,
    defaultPrintWidthMm: 178,
  },
  theory: {
    id: 'theory',
    name: 'NeurIPS / ICML / JMLR (Theory & Math)',
    fontFamily: 'Times New Roman, STIX Two Text, Georgia, Liberation Serif, serif',
    officeFont: 'Times New Roman',
    preferSans: false,
    defaultPrintWidthMm: 140,
  },
});

export const STYLES = Object.freeze({
  'venue-clean': {
    id: 'venue-clean',
    name: 'Top-Venue Publication Paper (CVPR / ICLR / Nature)',
    fontFamily: 'Times New Roman, STIX Two Text, Georgia, Liberation Serif, serif',
    serifFont: 'Times New Roman, STIX Two Text, Georgia, serif',
    sansFont: 'Helvetica Neue, Arial, sans-serif',
    monoFont: 'Consolas, DejaVu Sans Mono, monospace',
    officeFont: 'Times New Roman',
    preferSans: false,
    roughness: 0,
    strokeWidth: 0.9,
    thinStroke: 0.6,
    boldStroke: 1.45,
    cornerRadius: 4,
    edgeCornerRadius: 5.5,
    useElevation: false,
  },
  'hand-drawn': {
    id: 'hand-drawn',
    name: 'Editorial Hand-Drawn Vector',
    fontFamily: 'Segoe Print, Chalkboard SE, Comic Sans MS, Georgia, serif',
    serifFont: 'Georgia, Times New Roman, serif',
    sansFont: 'Segoe Print, Arial, sans-serif',
    monoFont: 'Consolas, DejaVu Sans Mono, monospace',
    officeFont: 'Georgia',
    preferSans: false,
    roughness: 0.68,
    strokeWidth: 1.2,
    thinStroke: 0.8,
    boldStroke: 1.65,
    cornerRadius: 6,
    edgeCornerRadius: 8,
    useElevation: false,
  },
});

function buildCustomRamp(hex) {
  return {
    wash: shadeHex(hex, 0.92),
    fill: shadeHex(hex, 0.72),
    fill2: shadeHex(hex, 0.42),
    border: hex,
    strong: shadeHex(hex, -0.1),
    ink: shadeHex(hex, -0.4),
  };
}

const FORBIDDEN_PROTO_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function resolveTheme(spec) {
  const themeKey = typeof spec?.theme === 'string' ? spec.theme : '';
  const base = themeKey && Object.hasOwn(THEMES, themeKey) ? THEMES[themeKey] : THEMES['academic-blue-coral'];
  const styleKey = typeof spec?.style === 'string' ? spec.style : '';
  const baseStyle = styleKey && Object.hasOwn(STYLES, styleKey) ? STYLES[styleKey] : STYLES['venue-clean'];
  const venueKey = typeof spec?.venue === 'string' ? spec.venue.trim().toLowerCase() : '';
  const venue = venueKey && Object.hasOwn(VENUES, venueKey) ? VENUES[venueKey] : null;
  const style = venue && baseStyle.id === 'venue-clean'
    ? {
      ...baseStyle,
      fontFamily: venue.fontFamily,
      officeFont: venue.officeFont,
      preferSans: venue.preferSans,
    }
    : baseStyle;
  const roles = Object.assign(Object.create(null), base.roles);
  const ramps = Object.assign(Object.create(null), base.ramps);
  const paletteRegistry = Object.create(null);

  if (spec?.palette && typeof spec.palette === 'object' && !Array.isArray(spec.palette)) {
    for (const [role, entry] of Object.entries(spec.palette)) {
      if (FORBIDDEN_PROTO_KEYS.has(role)) continue;
      const fallbackRoleColor = Object.hasOwn(roles, role) ? roles[role] : base.roles.primary;
      const baseRoleColor = Object.hasOwn(base.roles, role) ? base.roles[role] : '';
      if (typeof entry === 'string') {
        const hex = normalizeHex(entry, fallbackRoleColor);
        roles[role] = hex;
        if (!Object.hasOwn(ramps, role) || normalizeHex(baseRoleColor) !== hex) {
          ramps[role] = buildCustomRamp(hex);
        }
        paletteRegistry[role] = { color: hex, meaning: '' };
      } else if (entry && typeof entry === 'object' && entry.color) {
        const hex = normalizeHex(entry.color, fallbackRoleColor);
        roles[role] = hex;
        if (!Object.hasOwn(ramps, role) || normalizeHex(baseRoleColor) !== hex) {
          ramps[role] = buildCustomRamp(hex);
        }
        paletteRegistry[role] = { color: hex, meaning: String(entry.meaning || '').trim() };
      }
    }
  }

  return {
    ...base,
    venue: venue ? venue.id : null,
    style,
    roles,
    ramps,
    paletteRegistry,
    resolveRoleColor(roleOrHex, fallbackRole = 'primary') {
      const fb = typeof fallbackRole === 'string' && Object.hasOwn(roles, fallbackRole)
        ? roles[fallbackRole]
        : base.roles.primary;
      if (!roleOrHex) return fb;
      if (typeof roleOrHex === 'string' && Object.hasOwn(roles, roleOrHex)) return roles[roleOrHex];
      if (typeof roleOrHex === 'string' && roleOrHex.startsWith('#')) {
        return normalizeHex(roleOrHex, fb);
      }
      return fb;
    },
    resolveRamp(roleOrHex, fallbackRole = 'primary') {
      const fb = typeof fallbackRole === 'string' && Object.hasOwn(ramps, fallbackRole)
        ? ramps[fallbackRole]
        : ramps.primary;
      if (typeof roleOrHex === 'string' && Object.hasOwn(ramps, roleOrHex)) return ramps[roleOrHex];
      if (typeof roleOrHex === 'string' && roleOrHex.startsWith('#')) {
        const fbColor = typeof fallbackRole === 'string' && Object.hasOwn(roles, fallbackRole)
          ? roles[fallbackRole]
          : base.roles.primary;
        return buildCustomRamp(normalizeHex(roleOrHex, fbColor));
      }
      return fb;
    },
    tint(hex, amount = 0.84) {
      return shadeHex(hex, amount);
    },
    darken(hex, amount = -0.22) {
      return shadeHex(hex, amount);
    },
  };
}
