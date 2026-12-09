// @ts-check
// components/ore-shaft.js — вертикальна «шахта Terraria» для Атласу руд (#/ores, G10):
//   - адаптивний SVG-розріз виміру на реальних 16×16 текстурах порід (ore-strata.js);
//   - порівняння до 3 закріплених руд різними кольорами (активна/наведена крива завжди поверх);
//   - інтерактивний «шахтарський сканер глибини Y» (hover + click фіксація);
//   - вертикальна мініатюра глибини біля кожної руди у списку;
//   - жива світна лінія-виноска linkLine (roundedPath як у #/keys).
import { buildStrataVisuals } from './ore-strata.js';
import { densityAt } from './ore-chart.js';
import { roundedPath } from '../graph/tree-svg.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

export const CMP_COLORS = ['var(--ore-cmp-0)', 'var(--ore-cmp-1)', 'var(--ore-cmp-2)'];

const STRATA_ROLE_MINI = /** @type {Record<string, string>} */ ({
  bedrock: 'var(--muted)',
  void: 'var(--x-held)',
  end_stone: 'var(--accent)',
  netherrack: 'var(--bad)',
  deep_rock: 'var(--muted)',
  stone: 'var(--line-2)',
  lava: 'var(--warn)',
  water: 'var(--link)',
  surface: 'var(--ok)',
  sky: 'var(--link)',
});

/** @param {string} tag @param {Record<string, any>} [attrs] @param {...any} children */
function svgEl(tag, attrs = {}, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v != null && v !== false) el.setAttribute(k, String(v));
  }
  for (const ch of children.flat()) {
    if (ch == null || ch === false) continue;
    el.append(typeof ch === 'string' ? document.createTextNode(ch) : ch);
  }
  return el;
}

/** Векторна піктограма шпильки для кнопки порівняння руд (currentColor, без системних емодзі). */
export function pinIconSvg() {
  return svgEl('svg', { class: 'ores-pin-svg', viewBox: '0 0 16 16', 'aria-hidden': 'true' },
    svgEl('path', { d: 'M5.5 2.5h5l-.8 4 2.1 2.1v1.2H4.2V8.6L6.3 6.5l-.8-4z' }),
    svgEl('line', { x1: 8, y1: 9.8, x2: 8, y2: 14.3 }));
}

/** @param {string} text @param {number} [fontPx] */
function estTextPx(text, fontPx = 9.8) {
  let u = 0;
  for (const ch of String(text || '')) {
    if ('шщжюфмШЩЖЮФМ↔'.includes(ch)) u += 1.24;
    else if ('іїl.,!|/:() '.includes(ch)) u += 0.56;
    else if ((ch >= 'А' && ch <= 'Я') || (ch >= 'A' && ch <= 'Z')) u += 1.08;
    else u += 0.96;
  }
  return u * fontPx * 0.65;
}

/** @param {string} label @param {number} yVal @param {number} maxPx @param {number} [fontPx] */
function wrapSvgLabel(label, yVal, maxPx, fontPx = 9.8) {
  const full = `${label} (${yVal})`;
  if (estTextPx(full, fontPx) <= maxPx) return [full];
  for (const sep of [' ↔ ', ' / ']) {
    const idx = label.indexOf(sep);
    if (idx > 0) {
      const l1 = `${label.slice(0, idx)} ${sep.trim()}`;
      const l2 = `${label.slice(idx + sep.length)} (${yVal})`;
      if (estTextPx(l1, fontPx) <= maxPx && estTextPx(l2, fontPx) <= maxPx) return [l1, l2];
    }
  }
  const words = String(label || '').trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    /** @type {{ lines: string[], score: number } | null} */
    let best = null;
    for (let k = 1; k < words.length; k++) {
      const l1 = words.slice(0, k).join(' ');
      const l2 = `${words.slice(k).join(' ')} (${yVal})`;
      const w1 = estTextPx(l1, fontPx);
      const w2 = estTextPx(l2, fontPx);
      const score = Math.max(w1, w2) + Math.abs(w1 - w2) * 0.25;
      if (!best || score < best.score) best = { lines: [l1, l2], score };
    }
    if (best) return best.lines;
  }
  return [label, `(${yVal})`];
}

/** @param {any} lm @param {any} prof */
function lmCls(lm, prof) {
  if (lm.kind === 'ceiling') return ' is-ceiling';
  if (lm.kind === 'surface') return ' is-surface';
  if (lm.kind === 'void') return ' is-void';
  if (lm.kind === 'fluid') return prof?.fluid === 'lava' ? ' is-lava' : ' is-fluid';
  return '';
}

/** @param {number} n */
function oreWordShort(n) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return `${n} руда`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${n} руди`;
  return `${n} руд`;
}

/** Вертикальна мініатюра глибини (14×38 px) біля кожної руди у списку.
 * @param {OreDimProfile | undefined} prof
 * @param {{ yMin: number, yMax: number }[]} spans
 * @param {number | null} peakY
 * @param {{ colorVar?: string, scanY?: number | null }} [opts] */
export function buildMiniVerticalSvg(prof, spans, peakY, opts = {}) {
  const yMin = prof?.y_min ?? -64;
  const yMax = prof?.y_max ?? 319;
  const span = Math.max(1, yMax - yMin);
  const W = 14;
  const H = 38;
  const toY = (/** @type {number} */ y) => 1.5 + ((yMax - Math.max(yMin, Math.min(yMax, y))) / span) * (H - 3);
  const kids = [];

  for (const st of prof?.strata || []) {
    const y1 = toY(st.y_max);
    const y2 = toY(st.y_min);
    const fill = STRATA_ROLE_MINI[st.role] || 'var(--line-2)';
    kids.push(svgEl('rect', {
      x: 1.5,
      y: y1.toFixed(1),
      width: W - 3,
      height: Math.max(1, y2 - y1).toFixed(1),
      fill,
      'fill-opacity': st.role === 'sky' ? '0.12' : '0.26',
    }));
  }
  for (const sp of spans || []) {
    const y1 = toY(sp.yMax);
    const y2 = toY(sp.yMin);
    kids.push(svgEl('rect', {
      class: 'ores-mini-span',
      x: 2.5,
      y: y1.toFixed(1),
      width: W - 5,
      height: Math.max(2.5, y2 - y1).toFixed(1),
      rx: 1.5,
    }));
  }
  if (peakY != null) {
    const py = toY(peakY);
    kids.push(svgEl('circle', { class: 'ores-mini-peak', cx: W / 2, cy: py.toFixed(1), r: 2.3 }));
  }
  if (opts.scanY != null && opts.scanY >= yMin && opts.scanY <= yMax) {
    const sy = toY(opts.scanY);
    kids.push(svgEl('line', { class: 'ores-mini-scan', x1: 0.5, y1: sy.toFixed(1), x2: W - 0.5, y2: sy.toFixed(1) }));
  }
  kids.push(svgEl('rect', { class: 'ores-mini-frame', x: 1, y: 1, width: W - 2, height: H - 2, rx: 2.5 }));
  return svgEl('svg', {
    class: 'ores-mini-v',
    viewBox: `0 0 ${W} ${H}`,
    style: `--mc: ${opts.colorVar || CMP_COLORS[0]}`,
    'aria-hidden': 'true',
  }, ...kids);
}

/**
 * Рендерить великий вертикальний геологічний розріз виміру у стилі Terraria всередині `stageEl`.
 * Повертає геометрію якорів для `drawOreLinkLine`.
 * @param {HTMLElement} stageEl
 * @param {{
 *   dimId: string,
 *   dimName: string,
 *   prof: OreDimProfile,
 *   wealthPts: { y: number, cnt: number }[],
 *   maxWealth: number,
 *   activeCurves: { entry: any, color: string, mode: string }[],
 *   frontOreId?: string,
 *   zoom: boolean,
 *   canZoom: boolean,
 *   scanY: number | null,
 *   countOresAtY: (y: number) => number,
 *   onHoverY: (y: number | null) => void,
 *   onClickY: (y: number) => void,
 * }} cfg
 */
export function renderDimensionShaft(stageEl, cfg) {
  const rect = stageEl.getBoundingClientRect();
  const W = Math.max(320, Math.round(rect.width) - 10);
  const H = Math.max(300, Math.round(rect.height) - 10);

  const PAD_T = 14;
  const PAD_B = 14;
  const AXIS_X = 35;
  const CORE_X = 40;
  const CORE_W = W >= 430 ? 24 : 18;
  const PLOT_L = CORE_X + CORE_W + 4;
  const LBL_W = W >= 560 ? 148 : W >= 460 ? 128 : W >= 380 ? 108 : 88;
  const PLOT_R = Math.max(PLOT_L + 120, W - LBL_W - 8);
  const LBL_X = PLOT_R + 7;
  const LBL_MAX_W = Math.max(60, W - LBL_X - 4);
  const PLOT_W = PLOT_R - PLOT_L;
  const PLOT_H = H - PAD_T - PAD_B;

  const prof = cfg.prof;
  let vMin = prof.y_min;
  let vMax = prof.y_max;
  if (cfg.zoom && cfg.canZoom) {
    const ranged = cfg.activeCurves.filter((c) => !c.entry.curve.surfaceOnly && c.entry.curve.oreMin != null);
    if (ranged.length) {
      const lo = Math.min(...ranged.map((c) => c.entry.curve.oreMin));
      const hi = Math.max(...ranged.map((c) => c.entry.curve.oreMax));
      const pad = Math.max(18, Math.round((hi - lo) * 0.22));
      vMin = Math.max(prof.y_min, lo - pad);
      vMax = Math.min(prof.y_max, hi + pad);
      if (vMax - vMin < 48) {
        const mid = Math.round((vMin + vMax) / 2);
        vMin = Math.max(prof.y_min, mid - 24);
        vMax = Math.min(prof.y_max, mid + 24);
      }
    }
  }
  const spanY = Math.max(1, vMax - vMin);
  const yToPx = (/** @type {number} */ y) => PAD_T + ((vMax - y) / spanY) * PLOT_H;

  const strataVis = buildStrataVisuals({
    dimId: cfg.dimId,
    strata: prof.strata || [],
    dimYMin: prof.y_min,
    vMin,
    vMax,
    yToPx,
    padT: PAD_T,
    plotH: PLOT_H,
    coreX: CORE_X,
    coreW: CORE_W,
    plotL: PLOT_L,
    plotW: PLOT_W,
    tileSize: 32,
    showTags: true,
    minTagH: 34,
  });

  const kids = [strataVis.bgCore, strataVis.bgPlot];

  // 1) Фоновий силует сумарної кількості руд по висоті Y
  const wPts = cfg.wealthPts.filter((p) => p.y >= vMin && p.y <= vMax);
  if (wPts.length >= 2) {
    const wMaxX = PLOT_W * (cfg.activeCurves.length ? 0.35 : 0.72);
    const poly = [`M ${PLOT_L + 1} ${yToPx(wPts[0].y).toFixed(1)}`];
    const line = [];
    for (const p of wPts) {
      const px = (PLOT_L + 1 + (p.cnt / Math.max(1, cfg.maxWealth)) * wMaxX).toFixed(1);
      const py = yToPx(p.y).toFixed(1);
      poly.push(`L ${px} ${py}`);
      line.push(`${line.length ? 'L' : 'M'} ${px} ${py}`);
    }
    poly.push(`L ${PLOT_L + 1} ${yToPx(wPts[wPts.length - 1].y).toFixed(1)} Z`);
    kids.push(
      svgEl('path', { class: 'sh-wealth-fill', d: poly.join(' '), opacity: cfg.activeCurves.length ? '0.42' : '0.95' }),
      svgEl('path', { class: 'sh-wealth-stroke', d: line.join(' '), opacity: cfg.activeCurves.length ? '0.35' : '0.9' }),
    );
  }

  // 2) Сітка та ліва вісь Y
  const step = spanY > 300 ? 64 : spanY > 160 ? 32 : spanY > 70 ? 16 : 8;
  /** @type {number[]} */
  const chosenTicks = [vMax, vMin];
  const pyTop = yToPx(vMax);
  const pyBot = yToPx(vMin);
  const hasClear = (/** @type {number} */ py, /** @type {number} */ gap) => chosenTicks.every((ey) => Math.abs(yToPx(ey) - py) >= gap);
  for (const lm of prof.landmarks || []) {
    if (lm.y > vMin && lm.y < vMax && hasClear(yToPx(lm.y), 18)) chosenTicks.push(lm.y);
  }
  for (let y = Math.ceil(vMin / step) * step; y <= vMax; y += step) {
    const py = yToPx(y);
    if (py - pyTop >= 18 && pyBot - py >= 18 && hasClear(py, 20)) chosenTicks.push(y);
  }
  for (const ty of chosenTicks.sort((a, b) => b - a)) {
    const py = yToPx(ty);
    if (ty !== vMin && ty !== vMax) {
      kids.push(svgEl('line', { class: 'sh-grid', x1: PLOT_L, y1: py.toFixed(1), x2: PLOT_R, y2: py.toFixed(1) }));
    }
    const isBound = ty === vMin || ty === vMax;
    kids.push(svgEl('text', { class: `sh-tick${isBound ? ' is-bound' : ''}`, x: AXIS_X, y: (py + 3.5).toFixed(1), 'text-anchor': 'end' }, String(ty)));
  }

  // 3) Орієнтири виміру праворуч (1–2 рядки без обрізання + 2-прохідне розведення)
  const rawLms = (prof.landmarks || []).filter((l) => l.y >= vMin && l.y <= vMax).sort((a, b) => b.y - a.y);
  const LINE_H = 12;
  const lmBlocks = rawLms.map((lm) => {
    const py = yToPx(lm.y);
    const lines = wrapSvgLabel(lm.label, lm.y, LBL_MAX_W, 9.6);
    const blockH = lines.length === 1 ? 13 : 25;
    const top = Math.max(PAD_T - 2, py - (lines.length === 1 ? 6.5 : 12));
    return { lm, py, cls: lmCls(lm, prof), lines, blockH, top };
  });
  for (let i = 1; i < lmBlocks.length; i++) {
    const prev = lmBlocks[i - 1];
    const cur = lmBlocks[i];
    if (cur.top < prev.top + prev.blockH + 3) cur.top = prev.top + prev.blockH + 3;
  }
  const maxBot = H - 4;
  if (lmBlocks.length) {
    const last = lmBlocks[lmBlocks.length - 1];
    if (last.top + last.blockH > maxBot) {
      last.top = Math.max(PAD_T - 2, maxBot - last.blockH);
      for (let i = lmBlocks.length - 2; i >= 0; i--) {
        const cur = lmBlocks[i];
        const nxt = lmBlocks[i + 1];
        if (cur.top + cur.blockH + 3 > nxt.top) cur.top = Math.max(PAD_T - 2, nxt.top - cur.blockH - 3);
      }
    }
  }
  for (const blk of lmBlocks) {
    kids.push(svgEl('line', { class: `sh-lm-line${blk.cls}`, x1: CORE_X, y1: blk.py.toFixed(1), x2: PLOT_R, y2: blk.py.toFixed(1) }));
    const cy = blk.top + blk.blockH / 2;
    if (Math.abs(cy - blk.py) > 4) {
      kids.push(svgEl('path', { class: 'sh-lm-leader', d: `M ${PLOT_R} ${blk.py.toFixed(1)} L ${(LBL_X - 2).toFixed(1)} ${cy.toFixed(1)}` }));
    }
    kids.push(svgEl('text', { class: `sh-lm-lbl${blk.cls}`, x: LBL_X, y: (blk.top + 9.5).toFixed(1) },
      ...blk.lines.map((ln, idx) => svgEl('tspan', { x: LBL_X, dy: idx === 0 ? '0' : String(LINE_H) }, ln))));
  }

  // 4) Криві густини (активну/відкриту малюємо ПОВЕРХ решти, щоб її контур ніколи не губився)
  const orderedCurves = [...cfg.activeCurves].sort((a, b) => {
    const aFront = a.entry.id === cfg.frontOreId ? 1 : (a.mode === 'preview' ? 2 : 0);
    const bFront = b.entry.id === cfg.frontOreId ? 1 : (b.mode === 'preview' ? 2 : 0);
    return aFront - bFront;
  });
  const maxX = PLOT_W - 18;
  const toX = (/** @type {number} */ v) => PLOT_L + 2 + (Math.max(0, Math.min(100, v)) / 100) * maxX;
  /** @type {Map<string, { yPx: number, xPx: number, color: string, preview: boolean }>} */
  const anchorMap = new Map();
  /** @type {number[]} */
  const placedPeakTags = [];

  for (const item of orderedCurves) {
    const c = item.entry.curve;
    const isPrev = item.mode === 'preview';
    const pts = (c.points || []).filter((/** @type {any} */ p) => p.y >= vMin && p.y <= vMax);
    const g = svgEl('g', { style: `--cc: ${item.color}` });

    if (pts.length >= 2) {
      const poly = [`M ${PLOT_L + 1} ${yToPx(pts[0].y).toFixed(1)}`];
      const line = [];
      for (const p of pts) {
        const px = toX(p.v).toFixed(1);
        const py = yToPx(p.y).toFixed(1);
        poly.push(`L ${px} ${py}`);
        line.push(`${line.length ? 'L' : 'M'} ${px} ${py}`);
      }
      poly.push(`L ${PLOT_L + 1} ${yToPx(pts[pts.length - 1].y).toFixed(1)} Z`);
      g.append(
        svgEl('path', { class: `sh-curve-fill${isPrev ? ' is-preview' : ''}`, d: poly.join(' ') }),
        svgEl('path', { class: `sh-curve-stroke${isPrev ? ' is-preview' : ''}`, d: line.join(' ') }),
      );
      if (c.peakY != null && c.peakY >= vMin && c.peakY <= vMax) {
        const pkX = toX(densityAt(pts, c.peakY));
        const pkY = yToPx(c.peakY);
        anchorMap.set(item.entry.id, { yPx: pkY, xPx: pkX, color: item.color, preview: isPrev });
        g.append(
          svgEl('line', { class: 'sh-peak-line', x1: PLOT_L, y1: pkY.toFixed(1), x2: PLOT_R, y2: pkY.toFixed(1) }),
          svgEl('circle', { class: 'sh-peak-dot', cx: pkX.toFixed(1), cy: pkY.toFixed(1), r: isPrev ? 3.5 : 4.4 }),
        );
        const shortName = orderedCurves.length > 1 ? `${item.entry.ore.name.split(' ')[0]} ` : '';
        const tagTxt = `★ ${shortName}Y ${c.peakY}`;
        const tagW = Math.max(58, estTextPx(tagTxt, 9.6) + 14);
        const tagH = 17;
        let tagY = pkY - tagH - 6;
        if (tagY < PAD_T + 4) tagY = pkY + 6;
        for (const prevY of placedPeakTags) {
          if (Math.abs(tagY - prevY) < tagH + 3) {
            tagY = tagY >= prevY ? prevY + tagH + 3 : prevY - tagH - 3;
          }
        }
        tagY = Math.max(PAD_T + 4, Math.min(H - PAD_B - tagH - 4, tagY));
        placedPeakTags.push(tagY);
        const tagX = Math.max(PLOT_L + 6, Math.min(PLOT_R - tagW - 6, pkX - tagW * 0.72));
        g.append(
          svgEl('rect', { class: 'sh-pill-mask', x: tagX.toFixed(1), y: tagY.toFixed(1), width: tagW.toFixed(1), height: tagH, rx: 4 }),
          svgEl('rect', { class: 'sh-peak-bg', x: tagX.toFixed(1), y: tagY.toFixed(1), width: tagW.toFixed(1), height: tagH, rx: 4 }),
          svgEl('text', { class: 'sh-peak-txt', x: (tagX + tagW / 2).toFixed(1), y: (tagY + 12).toFixed(1), 'text-anchor': 'middle' }, tagTxt),
        );
      }
    } else if (c.surfaceOnly) {
      const sy = c.peakY ?? prof.surface_y ?? prof.sea_level ?? Math.round((vMin + vMax) / 2);
      const py = yToPx(Math.max(vMin, Math.min(vMax, sy)));
      anchorMap.set(item.entry.id, { yPx: py, xPx: PLOT_L + PLOT_W * 0.5, color: item.color, preview: isPrev });
      const lbl = c.surfaceKind === 'ocean_floor' ? 'Дно водойм' : 'На поверхні';
      const tagW = 94;
      const tagH = 17;
      const cx = PLOT_L + PLOT_W * 0.5;
      const tagY = Math.max(PAD_T + 4, py - tagH - 6);
      g.append(
        svgEl('line', { class: 'sh-peak-line', x1: PLOT_L, y1: py.toFixed(1), x2: PLOT_R, y2: py.toFixed(1) }),
        svgEl('circle', { class: 'sh-peak-dot', cx: cx.toFixed(1), cy: py.toFixed(1), r: 4.5 }),
        svgEl('rect', { class: 'sh-pill-mask', x: (cx - tagW / 2).toFixed(1), y: tagY.toFixed(1), width: tagW, height: tagH, rx: 4 }),
        svgEl('rect', { class: 'sh-peak-bg', x: (cx - tagW / 2).toFixed(1), y: tagY.toFixed(1), width: tagW, height: tagH, rx: 4 }),
        svgEl('text', { class: 'sh-peak-txt', x: cx.toFixed(1), y: (tagY + 12).toFixed(1), 'text-anchor': 'middle' }, lbl),
      );
    }
    kids.push(g);
  }

  // 5) Зафіксована лінія сканера глибини Y
  if (cfg.scanY != null && cfg.scanY >= vMin && cfg.scanY <= vMax) {
    const sy = yToPx(cfg.scanY);
    const cnt = cfg.countOresAtY(cfg.scanY);
    const txt = `⛏ Y ${cfg.scanY} · ${oreWordShort(cnt)}`;
    const bw = Math.max(82, estTextPx(txt, 9.5) + 14);
    const bh = 17;
    const by = Math.max(PAD_T + 3, Math.min(H - PAD_B - bh - 3, sy - bh / 2));
    kids.push(
      svgEl('line', { class: 'sh-scan-line', x1: CORE_X, y1: sy.toFixed(1), x2: PLOT_R, y2: sy.toFixed(1) }),
      svgEl('rect', { class: 'sh-pill-mask', x: PLOT_L + 6, y: by.toFixed(1), width: bw.toFixed(1), height: bh, rx: 4 }),
      svgEl('rect', { class: 'sh-scan-bg', x: PLOT_L + 6, y: by.toFixed(1), width: bw.toFixed(1), height: bh, rx: 4 }),
      svgEl('text', { class: 'sh-scan-txt', x: (PLOT_L + 6 + bw / 2).toFixed(1), y: (by + 11.8).toFixed(1), 'text-anchor': 'middle' }, txt),
    );
  }

  kids.push(
    svgEl('rect', { class: 'sh-frame', x: CORE_X, y: PAD_T, width: CORE_W, height: PLOT_H, rx: 2.5 }),
    svgEl('rect', { class: 'sh-frame', x: PLOT_L, y: PAD_T, width: PLOT_W, height: PLOT_H, rx: 3.5 }),
  );

  // Інтерактивні елементи сканера (рух миші + клік)
  const hLine = svgEl('line', { class: 'sh-hover-line', x1: CORE_X, y1: PAD_T, x2: PLOT_R, y2: PAD_T, visibility: 'hidden' });
  const hBadgeBg = svgEl('rect', { class: 'sh-hover-badge-bg', x: PLOT_R - 86, y: PAD_T, width: 82, height: 17, rx: 4, visibility: 'hidden' });
  const hBadgeTxt = svgEl('text', { class: 'sh-hover-badge-txt', x: PLOT_R - 45, y: PAD_T + 12, 'text-anchor': 'middle', visibility: 'hidden' }, '');
  const hDots = orderedCurves.map((c) => svgEl('circle', { class: 'sh-hover-dot', style: `--cc: ${c.color}`, cx: PLOT_L, cy: PAD_T, r: 3.6, visibility: 'hidden' }));
  const hit = svgEl('rect', { class: 'sh-hit', x: CORE_X, y: PAD_T, width: PLOT_R - CORE_X, height: PLOT_H });

  const svg = svgEl('svg', {
    class: 'ores-shaft-svg',
    viewBox: `0 0 ${W} ${H}`,
    role: 'img',
    'aria-label': `Вертикальний розріз: ${cfg.dimName}`,
  }, strataVis.defs, ...kids, hLine, ...hDots, hBadgeBg, hBadgeTxt, hit);

  const yFromEvent = (/** @type {PointerEvent | MouseEvent} */ e) => {
    const r = svg.getBoundingClientRect();
    const sy = ((e.clientY - r.top) / Math.max(1, r.height)) * H;
    const py = Math.max(PAD_T, Math.min(H - PAD_B, sy));
    const yVal = Math.round(vMin + ((H - PAD_B - py) / PLOT_H) * spanY);
    return { py, yVal };
  };

  hit.addEventListener('pointermove', (e) => {
    const { py, yVal } = yFromEvent(e);
    hLine.setAttribute('y1', py.toFixed(1));
    hLine.setAttribute('y2', py.toFixed(1));
    hLine.setAttribute('visibility', 'visible');

    const cnt = cfg.countOresAtY(yVal);
    const label = `Y ${yVal} · ${cnt}`;
    const bw = Math.max(64, estTextPx(label, 9.5) + 12);
    const by = Math.max(PAD_T + 3, Math.min(H - PAD_B - 20, py - 8.5));
    hBadgeBg.setAttribute('x', (PLOT_R - bw - 4).toFixed(1));
    hBadgeBg.setAttribute('y', by.toFixed(1));
    hBadgeBg.setAttribute('width', bw.toFixed(1));
    hBadgeBg.setAttribute('visibility', 'visible');
    hBadgeTxt.setAttribute('x', (PLOT_R - bw / 2 - 4).toFixed(1));
    hBadgeTxt.setAttribute('y', (by + 11.8).toFixed(1));
    hBadgeTxt.textContent = label;
    hBadgeTxt.setAttribute('visibility', 'visible');

    orderedCurves.forEach((c, idx) => {
      const pct = densityAt(c.entry.curve.points, yVal);
      if (pct > 0) {
        hDots[idx].setAttribute('cx', toX(pct).toFixed(1));
        hDots[idx].setAttribute('cy', py.toFixed(1));
        hDots[idx].setAttribute('visibility', 'visible');
      } else {
        hDots[idx].setAttribute('visibility', 'hidden');
      }
    });
    cfg.onHoverY(yVal);
  });

  hit.addEventListener('pointerleave', () => {
    hLine.setAttribute('visibility', 'hidden');
    hBadgeBg.setAttribute('visibility', 'hidden');
    hBadgeTxt.setAttribute('visibility', 'hidden');
    hDots.forEach((d) => d.setAttribute('visibility', 'hidden'));
    cfg.onHoverY(null);
  });

  hit.addEventListener('click', (e) => {
    const { yVal } = yFromEvent(e);
    cfg.onClickY(yVal);
  });

  stageEl.replaceChildren(svg);
  return { svg, H, W, anchorMap, vMin, vMax };
}

/**
 * Малює живу світну SVG-лінію-виноску між піком ★ Y на лівій шахті та карткою руди у правому списку (як linkLine на #/keys).
 * @param {SVGSVGElement} linkSvg
 * @param {HTMLElement} splitEl
 * @param {HTMLElement} shaftPanelEl
 * @param {HTMLElement} scrollEl
 * @param {HTMLElement | null | undefined} cardEl
 * @param {{ svg: SVGElement, H: number, anchorMap: Map<string, { yPx: number, xPx: number, color: string, preview: boolean }> } | null} shaftGeo
 * @param {string} targetId
 */
export function drawOreLinkLine(linkSvg, splitEl, shaftPanelEl, scrollEl, cardEl, shaftGeo, targetId) {
  linkSvg.replaceChildren();
  if (!targetId || !cardEl || !shaftGeo?.svg || window.innerWidth <= 980) return;
  const anchor = shaftGeo.anchorMap.get(targetId);
  if (!anchor) return;

  const hostR = splitEl.getBoundingClientRect();
  const scrollR = scrollEl.getBoundingClientRect();
  const rowEl = /** @type {HTMLElement} */ (cardEl.querySelector('.ores-card-row') || cardEl);
  const cardR = rowEl.getBoundingClientRect();
  if (cardR.bottom < scrollR.top + 4 || cardR.top > scrollR.bottom - 4) return;

  const svgR = shaftGeo.svg.getBoundingClientRect();
  const panelR = shaftPanelEl.getBoundingClientRect();
  if (!svgR.height || panelR.right >= cardR.left) return;

  const scaleY = svgR.height / Math.max(1, shaftGeo.H);
  const y1 = (svgR.top - hostR.top) + anchor.yPx * scaleY;
  const x1 = (panelR.right - hostR.left) - 1;
  const x2 = (cardR.left - hostR.left) + 1;
  const y2 = Math.max(scrollR.top - hostR.top + 8, Math.min(scrollR.bottom - hostR.top - 8, (cardR.top + cardR.height / 2) - hostR.top));
  const mx = (x1 + x2) / 2;

  const d = roundedPath([{ x: x1, y: y1 }, { x: mx, y: y1 }, { x: mx, y: y2 }, { x: x2, y: y2 }], 10);
  const g = svgEl('g', { style: `--lk-c: ${anchor.color}` },
    svgEl('path', { class: 'ores-link-glow', d }),
    svgEl('path', { class: `ores-link-path${anchor.preview ? ' is-preview' : ''}`, d }),
    svgEl('circle', { class: 'ores-link-dot', cx: x1.toFixed(1), cy: y1.toFixed(1), r: 4.2 }),
    svgEl('circle', { class: 'ores-link-dot', cx: x2.toFixed(1), cy: y2.toFixed(1), r: 4.2 }),
  );
  linkSvg.append(g);
}
