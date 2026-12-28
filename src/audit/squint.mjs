import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { renderSvgToPng } from '../exporters/pdf.mjs';
import { runPyHelper } from '../bridge/runtime.mjs';

const SQUINT_SLOT_COUNT = 8;
let squintSeq = 0;

/**
 * Run a real 3-second squint test using bounded fixed temp slots (zero unbounded temp file leaks).
 */
export function runSquintTest({ pngPath, svgContent, widthPt, heightPt, comparisonPath }) {
  let targetPng = pngPath ? path.resolve(pngPath) : null;

  if (!targetPng && svgContent) {
    const tmpDir = process.env.TEMP || process.env.TMP || os.tmpdir();
    fs.mkdirSync(tmpDir, { recursive: true });
    const slot = (process.pid + squintSeq) % SQUINT_SLOT_COUNT;
    squintSeq = (squintSeq + 1) % SQUINT_SLOT_COUNT;
    targetPng = path.join(tmpDir, `figforge-squint-slot-${slot}.png`);
    const renderRes = renderSvgToPng(svgContent, widthPt || 1080, heightPt || 560, targetPng, 1.5);
    if (!renderRes.ok) {
      return {
        ok: false,
        mode: 'unavailable',
        reason: renderRes.reason || renderRes.error || 'Could not rasterize SVG for squint test',
      };
    }
  }

  if (!targetPng || !fs.existsSync(targetPng)) {
    return { ok: false, mode: 'unavailable', reason: 'Input PNG not found for squint test' };
  }

  const pyRes = runPyHelper('squint', {
    imagePath: targetPng,
    comparisonPath: comparisonPath ? path.resolve(comparisonPath) : null,
  });

  if (!pyRes || !pyRes.ok) {
    return {
      ok: false,
      mode: 'unavailable',
      reason: pyRes?.reason || pyRes?.error || 'Python PIL/numpy unavailable for squint blur',
    };
  }

  return {
    ...pyRes,
    mode: 'raster-gaussian-squint',
    sourcePngPath: targetPng,
  };
}
