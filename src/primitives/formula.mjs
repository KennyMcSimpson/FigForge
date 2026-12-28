import { clamp, round2 } from '../core/util.mjs';

const GREEK_MAP = {
  alpha: '\u03b1', beta: '\u03b2', gamma: '\u03b3', delta: '\u03b4',
  epsilon: '\u03b5', varepsilon: '\u03b5', zeta: '\u03b6', eta: '\u03b7',
  theta: '\u03b8', iota: '\u03b9', kappa: '\u03ba', lambda: '\u03bb',
  mu: '\u03bc', nu: '\u03bd', xi: '\u03be', pi: '\u03c0',
  rho: '\u03c1', sigma: '\u03c3', tau: '\u03c4', phi: '\u03c6',
  varphi: '\u03c6', chi: '\u03c7', psi: '\u03c8', omega: '\u03c9',
  Gamma: '\u0393', Delta: '\u0394', Theta: '\u0398', Lambda: '\u039b',
  Xi: '\u039e', Pi: '\u03a0', Sigma: '\u03a3', Phi: '\u03a6',
  Psi: '\u03a8', Omega: '\u03a9',
};

const SYMBOL_MAP = {
  sum: '\u2211', prod: '\u220f', int: '\u222b',
  in: '\u2208', notin: '\u2209', subset: '\u2282', subseteq: '\u2286',
  forall: '\u2200', exists: '\u2203',
  cdot: '\u00b7', times: '\u00d7', oplus: '\u2295', otimes: '\u2297', odot: '\u2299',
  perp: '\u22a5', top: '\u22a4', nabla: '\u2207', partial: '\u2202',
  leq: '\u2264', le: '\u2264', geq: '\u2265', ge: '\u2265', neq: '\u2260', approx: '\u2248',
  sim: '\u223c', equiv: '\u2261', to: '\u2192', rightarrow: '\u2192', leftarrow: '\u2190',
  iff: '\u21d4', Leftrightarrow: '\u21d4', implies: '\u21d2', Rightarrow: '\u21d2',
  wedge: '\u2227', land: '\u2227', vee: '\u2228', lor: '\u2228', parallel: '\u2225',
  mapsto: '\u21a6', infty: '\u221e', ldots: '\u2026', cdots: '\u22ef',
  pm: '\u00b1', mp: '\u2213', mid: '|', vert: '|', Vert: '\u2016',
  langle: '\u27e8', rangle: '\u27e9',
};

const CAL_MAP = {
  A: '\uD835\uDC9C', B: '\u212C', C: '\uD835\uDC9E', D: '\uD835\uDC9F',
  E: '\u2130', F: '\u2131', G: '\uD835\uDCA2', H: '\u210B',
  I: '\u2110', J: '\uD835\uDCA5', K: '\uD835\uDCA6', L: '\u2112',
  M: '\u2133', N: '\uD835\uDCA9', O: '\uD835\uDCAA', P: '\uD835\uDCAB',
  Q: '\uD835\uDCAC', R: '\u211B', S: '\uD835\uDCAE', T: '\uD835\uDCAF',
  U: '\uD835\uDCB0', V: '\uD835\uDCB1', W: '\uD835\uDCB2', X: '\uD835\uDCB3',
  Y: '\uD835\uDCB4', Z: '\uD835\uDCB5',
};

const BB_MAP = {
  R: '\u211D', N: '\u2115', Z: '\u2124', Q: '\u211A', C: '\u2102', E: '\uD835\uDD3C', P: '\u2119',
};

function readBraced(str, startIdx) {
  if (str[startIdx] !== '{') {
    return { content: str[startIdx] || '', nextIdx: startIdx + 1 };
  }
  let depth = 0;
  let i = startIdx;
  for (; i < str.length; i += 1) {
    if (str[i] === '{') depth += 1;
    else if (str[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        return { content: str.slice(startIdx + 1, i), nextIdx: i + 1 };
      }
    }
  }
  return { content: str.slice(startIdx + 1), nextIdx: str.length };
}

function hasOuterParens(expr) {
  const s = String(expr ?? '').replace(/\\(?:left|right)\b/g, '').trim();
  if (!s.startsWith('(') || !s.endsWith(')')) return false;
  let depth = 0;
  for (let i = 0; i < s.length; i += 1) {
    if (s[i] === '(') depth += 1;
    else if (s[i] === ')') depth -= 1;
    if (depth === 0 && i < s.length - 1) return false;
  }
  return depth === 0;
}

function needsFracParens(expr) {
  const s = String(expr ?? '').replace(/\\(?:left|right)\b/g, '').trim();
  if (!s || hasOuterParens(s)) return false;
  let braceDepth = 0;
  let parenDepth = 0;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (ch === '{') braceDepth += 1;
    else if (ch === '}') braceDepth = Math.max(0, braceDepth - 1);
    else if (ch === '(') parenDepth += 1;
    else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1);
    else if (braceDepth === 0 && parenDepth === 0) {
      if (ch === '+' || ch === '-' || ch === ' ') return true;
      if (ch === '\\') {
        const m = /^([A-Za-z]+)/.exec(s.slice(i + 1));
        if (m && (m[1] === 'pm' || m[1] === 'mp' || m[1] === 'frac' || m[1] === 'cdot' || m[1] === 'times')) {
          return true;
        }
      }
    }
  }
  return false;
}

function applyAccentToRuns(subRuns, mark, spreadOverAll = false) {
  if (subRuns.length === 0) return;
  if (spreadOverAll) {
    for (const r of subRuns) {
      if (r.sub || r.sup) continue;
      r.text = r.text.replace(/([^\s\u0300-\u036f])/g, `$1${mark}`);
    }
    return;
  }
  // Attach single accent to the first base (non-sub/sup) run so `\hat{x_1}` hats `x`, not `1`.
  const target = subRuns.find((r) => !r.sub && !r.sup) || subRuns[0];
  if (target.text) {
    target.text += mark;
  }
}

/**
 * Parse lightweight TeX math string into clean Unicode + structured sub/sup/italic runs.
 * Used as fallback when matplotlib path rendering is unavailable AND for PPTX/Visio native text.
 */
export function parseTexToRuns(texInput) {
  let s = String(texInput ?? '').trim();
  if (s.startsWith('$') && s.endsWith('$')) {
    s = s.slice(1, -1).trim();
  }
  const runs = [];
  const pushRunTo = (target, text, style = {}) => {
    if (!text) return;
    const prev = target[target.length - 1];
    if (
      prev &&
      Boolean(prev.sub) === Boolean(style.sub) &&
      Boolean(prev.sup) === Boolean(style.sup) &&
      Boolean(prev.italic) === Boolean(style.italic) &&
      Boolean(prev.bold) === Boolean(style.bold)
    ) {
      prev.text += text;
    } else {
      target.push({
        text,
        sub: Boolean(style.sub),
        sup: Boolean(style.sup),
        italic: Boolean(style.italic),
        bold: Boolean(style.bold),
      });
    }
  };

  function walk(input, inherited = {}, outRuns = runs) {
    const pushRun = (text, style) => pushRunTo(outRuns, text, style);
    let i = 0;
    while (i < input.length) {
      const ch = input[i];
      if (ch === '\\') {
        const rest = input.slice(i + 1);
        const cmdMatch = /^([A-Za-z]+|[{}\\|,;:\s])/.exec(rest);
        if (!cmdMatch) {
          i += 1;
          continue;
        }
        const cmd = cmdMatch[1];
        i += 1 + cmd.length;

        if (cmd === ',' || cmd === ';' || cmd === ':' || cmd === ' ') {
          pushRun(' ', inherited);
        } else if (cmd === 'quad' || cmd === 'qquad') {
          pushRun('  ', inherited);
        } else if (cmd === '{' || cmd === '}') {
          pushRun(cmd, inherited);
        } else if (cmd === '|') {
          pushRun('\u2016', inherited);
        } else if (cmd === 'mathcal') {
          const { content, nextIdx } = readBraced(input, i);
          i = nextIdx;
          const mapped = content.split('').map((c) => (Object.hasOwn(CAL_MAP, c) ? CAL_MAP[c] : c)).join('');
          pushRun(mapped, { ...inherited, italic: false });
        } else if (cmd === 'mathbb') {
          const { content, nextIdx } = readBraced(input, i);
          i = nextIdx;
          const mapped = content.split('').map((c) => (Object.hasOwn(BB_MAP, c) ? BB_MAP[c] : c)).join('');
          pushRun(mapped, { ...inherited, italic: false });
        } else if (cmd === 'mathbf' || cmd === 'boldsymbol') {
          const { content, nextIdx } = readBraced(input, i);
          i = nextIdx;
          walk(content, { ...inherited, bold: true, italic: false }, outRuns);
        } else if (cmd === 'mathrm' || cmd === 'text' || cmd === 'operatorname') {
          const { content, nextIdx } = readBraced(input, i);
          i = nextIdx;
          walk(content, { ...inherited, italic: false }, outRuns);
        } else if (cmd === 'hat' || cmd === 'tilde' || cmd === 'bar' || cmd === 'overline') {
          const { content, nextIdx } = readBraced(input, i);
          i = nextIdx;
          const accentMark = cmd === 'hat' ? '\u0302' : cmd === 'tilde' ? '\u0303' : '\u0304';
          const subRuns = [];
          walk(
            content,
            { ...inherited, italic: inherited.italic !== undefined ? inherited.italic : true },
            subRuns,
          );
          applyAccentToRuns(subRuns, accentMark, cmd === 'overline' && subRuns.map((r) => r.text).join('').length > 1);
          for (const sr of subRuns) {
            pushRun(sr.text, sr);
          }
        } else if (cmd === 'sqrt') {
          const { content, nextIdx } = readBraced(input, i);
          i = nextIdx;
          pushRun('\u221a(', { ...inherited, italic: false });
          walk(content, inherited, outRuns);
          pushRun(')', { ...inherited, italic: false });
        } else if (cmd === 'frac') {
          const num = readBraced(input, i);
          const den = readBraced(input, num.nextIdx);
          i = den.nextIdx;
          const wrapNum = needsFracParens(num.content);
          const wrapDen = needsFracParens(den.content);
          if (wrapNum) pushRun('(', { ...inherited, italic: false });
          walk(num.content, inherited, outRuns);
          if (wrapNum) pushRun(')', { ...inherited, italic: false });
          pushRun(' / ', { ...inherited, italic: false });
          if (wrapDen) pushRun('(', { ...inherited, italic: false });
          walk(den.content, inherited, outRuns);
          if (wrapDen) pushRun(')', { ...inherited, italic: false });
        } else if (Object.hasOwn(GREEK_MAP, cmd)) {
          pushRun(GREEK_MAP[cmd], { ...inherited, italic: cmd[0] >= 'a' });
        } else if (Object.hasOwn(SYMBOL_MAP, cmd)) {
          pushRun(SYMBOL_MAP[cmd], { ...inherited, italic: false });
        } else if (cmd === 'left' || cmd === 'right') {
          // Skip sizing modifier, keep delimiter
        } else {
          pushRun(cmd, { ...inherited, italic: false });
        }
      } else if (ch === '_' || ch === '^') {
        const isSub = ch === '_';
        const { content, nextIdx } = readBraced(input, i + 1);
        i = nextIdx;
        walk(content, { ...inherited, sub: isSub, sup: !isSub }, outRuns);
      } else if (ch === '{' || ch === '}') {
        i += 1;
      } else if (/[A-Za-z]/.test(ch)) {
        // Check multi-letter operator words like exp, log, sg, LN, softmax
        const wordMatch = /^(softmax|sigmoid|concat|argmin|argmax|diag|exp|log|sin|cos|min|max|sg|LN|KL|ID|ReLU|GeLU)\b/.exec(input.slice(i));
        if (wordMatch && !inherited.sub && !inherited.sup) {
          pushRun(wordMatch[1], { ...inherited, italic: false });
          i += wordMatch[1].length;
        } else {
          pushRun(ch, { ...inherited, italic: inherited.italic !== undefined ? inherited.italic : true });
          i += 1;
        }
      } else if (ch === '-') {
        pushRun('\u2212', { ...inherited, italic: false });
        i += 1;
      } else {
        pushRun(ch, { ...inherited, italic: false });
        i += 1;
      }
    }
  }

  walk(s, {}, runs);
  return runs;
}

export function runsToPlainUnicode(runs) {
  const SUB_MAP = {
    '0': '\u2080', '1': '\u2081', '2': '\u2082', '3': '\u2083', '4': '\u2084',
    '5': '\u2085', '6': '\u2086', '7': '\u2087', '8': '\u2088', '9': '\u2089',
    '+': '\u208a', '-': '\u208b', '\u2212': '\u208b', '=': '\u208c',
    'a': '\u2090', 'e': '\u2091', 'h': '\u2095', 'i': '\u1d62', 'j': '\u2c7c',
    'k': '\u2096', 'l': '\u2097', 'm': '\u2098', 'n': '\u2099', 'o': '\u2092',
    'p': '\u209a', 'r': '\u1d63', 's': '\u209b', 't': '\u209c', 'u': '\u1d64',
    'v': '\u1d65', 'x': '\u2093',
  };
  const SUP_MAP = {
    '0': '\u2070', '1': '\u00b9', '2': '\u00b2', '3': '\u00b3', '4': '\u2074',
    '5': '\u2075', '6': '\u2076', '7': '\u2077', '8': '\u2078', '9': '\u2079',
    '+': '\u207a', '-': '\u207b', '\u2212': '\u207b', 'T': '\u1d40', 'n': '\u207f', 'i': '\u2071',
  };
  return runs
    .map((r) => {
      if (r.sub) return r.text.split('').map((c) => (Object.hasOwn(SUB_MAP, c) ? SUB_MAP[c] : c)).join('');
      if (r.sup) return r.text.split('').map((c) => (Object.hasOwn(SUP_MAP, c) ? SUP_MAP[c] : c)).join('');
      return r.text;
    })
    .join('');
}

/**
 * Primitive: `formula-block`
 * Renders one or more typeset mathematical equations cleanly (never raw code).
 */
export function renderFormulaBlock(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const equations = Array.isArray(props.equations)
    ? props.equations
    : props.tex
      ? [props.tex]
      : node.label
        ? [node.label]
        : [];
  const color = props.color ? theme.resolveRoleColor(props.color, 'ink') : theme.ink;
  const fontSize = clamp(Number(props.fontSize ?? 11), 8, 18);
  const align = props.align || 'left';
  const showRule = Boolean(props.leftRule);
  const roleColor = theme.resolveRoleColor(node.role, 'primary');

  const commands = [];
  const ramp = theme.resolveRamp(node.role, 'primary');
  if (props.subtleBg) {
    commands.push({
      type: 'rect',
      x: round2(x),
      y: round2(y),
      w: round2(w),
      h: round2(h),
      rx: 3,
      fill: '#FAFBFC',
      stroke: theme.hairline,
      strokeWidth: 0.65,
    });
  }
  if (showRule) {
    commands.push({
      type: 'rect',
      x: round2(x + 2),
      y: round2(y + 4),
      w: 2.2,
      h: round2(Math.max(8, h - 8)),
      rx: 1,
      fill: ramp.strong,
      stroke: 'none',
    });
  }

  let topOffset = 0;
  if (node.title) {
    commands.push({
      type: 'text',
      x: round2(align === 'center' ? x + w / 2 : x + (showRule ? 12 : 6)),
      y: round2(y + 15),
      text: node.title,
      fontSize: 9.4,
      fontWeight: 'bold',
      align,
      fill: ramp.ink,
    });
    topOffset = 19;
  }

  const availH = Math.max(16, h - topOffset - 6);
  const rowH = equations.length > 0 ? availH / equations.length : availH;
  for (let i = 0; i < equations.length; i += 1) {
    const eq = String(equations[i]);
    const rowY = y + topOffset + i * rowH;
    commands.push({
      type: 'math',
      id: `${node.id}-eq-${i}`,
      x: round2(x + (showRule ? 12 : 6)),
      y: round2(rowY),
      w: round2(w - (showRule ? 18 : 12)),
      h: round2(rowH),
      tex: eq,
      runs: parseTexToRuns(eq),
      fontSize,
      color,
      align,
    });
  }

  return {
    commands,
    isPlainBox: false,
    meta: { formulaCount: equations.length },
  };
}
