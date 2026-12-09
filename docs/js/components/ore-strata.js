// @ts-check
// components/ore-strata.js — спільний рендер реальних піксельних текстур порід (docs/img/strata/)
// та атмосферних шарів вимірів (небо, море лави, підземні води, порожнеча, зоряне небо Місяця)
// для вертикальних розрізів у стилі Terraria на #/ores, #/mod/<id> та #/assistant (G10).

const SVG_NS = 'http://www.w3.org/2000/svg';
const SAFE_BLOCK_RE = /^[a-z0-9_.-]+:[a-z0-9_.-]+$/;
const LIGHT_BLOCKS = new Set([
  'minecraft:end_stone',
  'minecraft:stone',
  'aether_ii:holystone',
  'aether_ii:undershale',
  'minecraft:dirt',
  'minecraft:grass_block',
]);

/** Світовий лічильник для унікальних SVG ID (defs/patterns/clipPaths), щоб кілька графіків на сторінці не конфліктували. */
let uidSeq = 1;

/** Кеш профілів вимірів із docs/data/ores.json (щоб підставляти block навіть для карток від живого моста без поля block).
 * @type {Map<string, { y_min: number, y_max: number, role?: string, block?: string }[]>} */
const dimStrataCache = new Map();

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

/** Реєструє meta.dims із docs/data/ores.json для автоматичного розв'язання block-текстур у всіх графіках сайту.
 * @param {OresData['meta'] | undefined | null} oresMeta */
export function registerStrataMeta(oresMeta) {
  const dims = oresMeta?.dims;
  if (!dims || typeof dims !== 'object') return;
  for (const [dimId, dm] of Object.entries(dims)) {
    const list = dm?.profile?.strata;
    if (Array.isArray(list) && list.length) dimStrataCache.set(dimId, list);
  }
}

/** Безпечний відносний URL плоскої 16×16 текстури породи (docs/img/strata/<ns>/<name>.png).
 * @param {string | undefined | null} blockId */
export function strataTileUrl(blockId) {
  const s = String(blockId || '').trim();
  if (!SAFE_BLOCK_RE.test(s)) return '';
  const idx = s.indexOf(':');
  const ns = s.slice(0, idx);
  const name = s.slice(idx + 1);
  if (ns.startsWith('.') || name.startsWith('.') || ns.includes('..') || name.includes('..')) return '';
  return `img/strata/${ns}/${name}.png`;
}

/** Визначає block ID для шару породи (пряме поле або підстановка з кешу ores.json за dimId + межами Y).
 * @param {string} dimId @param {{ yMin?: number, yMax?: number, y_min?: number, y_max?: number, role?: string, block?: string }} st */
export function resolveStratumBlock(dimId, st) {
  if (st.block && SAFE_BLOCK_RE.test(st.block)) return st.block;
  const cached = dimId ? dimStrataCache.get(dimId) : null;
  if (!cached) return '';
  const lo = st.yMin ?? st.y_min;
  const hi = st.yMax ?? st.y_max;
  const exact = cached.find((c) => c.block && c.y_min === lo && c.y_max === hi);
  if (exact?.block) return exact.block;
  if (st.role) {
    const byRole = cached.find((c) => c.block && c.role === st.role);
    if (byRole?.block) return byRole.block;
  }
  return '';
}

/** Оцінка ширини тексту в SVG-пікселях (кирилиця з запасом). @param {string} text @param {number} [fontPx] */
function estTagPx(text, fontPx = 9.5) {
  let u = 0;
  for (const ch of String(text || '')) {
    if ('шщжюфмШЩЖЮФМ↔'.includes(ch)) u += 1.24;
    else if ('іїl.,!|/:() '.includes(ch)) u += 0.56;
    else if ((ch >= 'А' && ch <= 'Я') || (ch >= 'A' && ch <= 'Z')) u += 1.08;
    else u += 0.96;
  }
  return u * fontPx * 0.65;
}

/**
 * Створює `<defs>` і два шари тла (`bgCore`, `bgPlot`) з реальними піксельними текстурами порід
 * та атмосферними градієнтами (небо, море лави, підземні води, порожнеча, зоряне небо Місяця).
 * @param {{
 *   dimId: string,
 *   strata: { yMin?: number, yMax?: number, y_min?: number, y_max?: number, role?: string, label?: string, block?: string }[],
 *   dimYMin: number,
 *   vMin: number,
 *   vMax: number,
 *   yToPx: (y: number) => number,
 *   padT: number,
 *   plotH: number,
 *   coreX: number,
 *   coreW: number,
 *   plotL: number,
 *   plotW: number,
 *   tileSize?: number,
 *   showTags?: boolean,
 *   minTagH?: number,
 * }} cfg
 */
export function buildStrataVisuals(cfg) {
  const pfx = `os${uidSeq++}`;
  const tileSize = cfg.tileSize || 32;
  const minTagH = cfg.minTagH ?? 34;
  const plotR = cfg.plotL + cfg.plotW;

  const defsKids = [];
  /** @type {Map<string, string>} */
  const patByBlock = new Map();
  let patSeq = 0;

  const mkGrad = (/** @type {string} */ id, /** @type {string} */ c1, /** @type {string} */ c2) => svgEl('linearGradient', { id: `${pfx}-${id}`, x1: '0', y1: '0', x2: '0', y2: '1' },
    svgEl('stop', { offset: '0%', 'stop-color': c1 }),
    svgEl('stop', { offset: '100%', 'stop-color': c2 }));

  defsKids.push(
    mkGrad('sky', 'var(--ore-sky-top)', 'var(--ore-sky-bot)'),
    mkGrad('sky-other', 'var(--ore-other-sky-top)', 'var(--ore-other-sky-bot)'),
    mkGrad('sky-end', 'var(--ore-end-sky-top)', 'var(--ore-end-sky-bot)'),
    mkGrad('sky-moon', 'var(--ore-moon-sky-top)', 'var(--ore-moon-sky-bot)'),
    mkGrad('lava', 'var(--ore-lava-top)', 'var(--ore-lava-bot)'),
    mkGrad('water', 'var(--ore-water-top)', 'var(--ore-water-bot)'),
    mkGrad('void', 'var(--ore-void-top)', 'var(--ore-void-bot)'),
    svgEl('clipPath', { id: `${pfx}-clip-core` }, svgEl('rect', { x: cfg.coreX, y: cfg.padT, width: cfg.coreW, height: cfg.plotH, rx: 2.5 })),
    svgEl('clipPath', { id: `${pfx}-clip-plot` }, svgEl('rect', { x: cfg.plotL, y: cfg.padT, width: cfg.plotW, height: cfg.plotH, rx: 3.5 })),
  );

  const sorted = [...(cfg.strata || [])].sort((a, b) => (a.yMin ?? a.y_min ?? 0) - (b.yMin ?? b.y_min ?? 0));
  for (const st of sorted) {
    const blk = resolveStratumBlock(cfg.dimId, st);
    if (!blk || patByBlock.has(blk)) continue;
    const url = strataTileUrl(blk);
    if (!url) continue;
    const pid = `${pfx}-p${patSeq++}`;
    patByBlock.set(blk, pid);
    const sz = blk === 'minecraft:grass_block' ? Math.max(16, Math.round(tileSize * 0.75)) : tileSize;
    defsKids.push(svgEl('pattern', { id: pid, width: sz, height: sz, patternUnits: 'userSpaceOnUse' },
      svgEl('image', { href: url, width: sz, height: sz, preserveAspectRatio: 'none', style: 'image-rendering: pixelated' })));
  }

  const bgCore = svgEl('g', { 'clip-path': `url(#${pfx}-clip-core)` });
  const bgPlot = svgEl('g', { 'clip-path': `url(#${pfx}-clip-plot)` });

  for (const st of sorted) {
    const stMin = st.yMin ?? st.y_min ?? cfg.vMin;
    const stMax = st.yMax ?? st.y_max ?? cfg.vMax;
    const lo = Math.max(cfg.vMin, stMin);
    const hi = Math.min(cfg.vMax, stMax);
    if (lo > hi) continue;

    let y1 = cfg.yToPx(hi);
    const y2 = cfg.yToPx(lo);
    let hPx = Math.max(2, y2 - y1);
    const role = st.role || 'stone';
    const blk = resolveStratumBlock(cfg.dimId, st);
    const label = st.label || '';

    // Тонкі 1-блокові шари (трава на поверхні, бедрок дна) підсилюємо до чіткої видимої смужки
    if (blk === 'minecraft:grass_block' && hPx < 11) {
      hPx = 11;
      y1 = Math.max(cfg.padT, y1 - 4);
    } else if (role === 'bedrock' && hPx < 6.5) {
      hPx = 6.5;
      if (stMin <= cfg.dimYMin + 1) y1 = cfg.padT + cfg.plotH - hPx;
    }

    const pid = blk ? patByBlock.get(blk) : null;
    if (pid) {
      let fillRef = `url(#${pid})`;
      if (blk === 'minecraft:grass_block') {
        const gId = `${pfx}-gr-${Math.round(y1)}`;
        const gSz = Math.max(16, Math.round(tileSize * 0.75));
        defsKids.push(svgEl('pattern', {
          id: gId, width: gSz, height: gSz, patternUnits: 'userSpaceOnUse',
          patternTransform: `translate(0, ${y1.toFixed(1)})`,
        }, svgEl('image', {
          href: strataTileUrl(blk), width: gSz, height: gSz,
          preserveAspectRatio: 'none', style: 'image-rendering: pixelated',
        })));
        fillRef = `url(#${gId})`;
      }

      bgCore.append(svgEl('rect', { x: cfg.coreX, y: y1.toFixed(1), width: cfg.coreW, height: hPx.toFixed(1), fill: fillRef }));
      bgPlot.append(svgEl('rect', { x: cfg.plotL, y: y1.toFixed(1), width: cfg.plotW, height: hPx.toFixed(1), fill: fillRef }));

      const veilVar = LIGHT_BLOCKS.has(blk) ? 'var(--ore-veil-light-rock)' : 'var(--ore-veil-dark)';
      bgCore.append(svgEl('rect', { x: cfg.coreX, y: y1.toFixed(1), width: cfg.coreW, height: hPx.toFixed(1), fill: 'var(--ore-core-veil)' },
        svgEl('title', {}, `${label} (Y ${stMin}..${stMax})`)));
      bgPlot.append(svgEl('rect', {
        x: cfg.plotL, y: y1.toFixed(1), width: cfg.plotW, height: hPx.toFixed(1), fill: veilVar,
        opacity: blk === 'minecraft:grass_block' ? '0.42' : null,
      }));

      if (role === 'lava') {
        bgCore.append(svgEl('rect', { x: cfg.coreX, y: y1.toFixed(1), width: cfg.coreW, height: hPx.toFixed(1), fill: `url(#${pfx}-lava)` }));
        bgPlot.append(svgEl('rect', { x: cfg.plotL, y: y1.toFixed(1), width: cfg.plotW, height: hPx.toFixed(1), fill: `url(#${pfx}-lava)` }));
      } else if (role === 'water') {
        bgCore.append(svgEl('rect', { x: cfg.coreX, y: y1.toFixed(1), width: cfg.coreW, height: hPx.toFixed(1), fill: `url(#${pfx}-water)` }));
        bgPlot.append(svgEl('rect', { x: cfg.plotL, y: y1.toFixed(1), width: cfg.plotW, height: hPx.toFixed(1), fill: `url(#${pfx}-water)` }));
      }
    } else {
      let gName = 'sky';
      if (role === 'void') gName = 'void';
      else if (cfg.dimId === 'stellaris:moon') gName = 'sky-moon';
      else if (cfg.dimId === 'minecraft:the_end') gName = 'sky-end';
      else if (cfg.dimId === 'allthemodium:the_other') gName = 'sky-other';

      bgCore.append(svgEl('rect', { x: cfg.coreX, y: y1.toFixed(1), width: cfg.coreW, height: hPx.toFixed(1), fill: `url(#${pfx}-${gName})` },
        svgEl('title', {}, `${label} (Y ${stMin}..${stMax})`)));
      bgPlot.append(svgEl('rect', { x: cfg.plotL, y: y1.toFixed(1), width: cfg.plotW, height: hPx.toFixed(1), fill: `url(#${pfx}-${gName})` }));

      if ((cfg.dimId === 'stellaris:moon' || cfg.dimId === 'minecraft:the_end' || role === 'void') && hPx > 26) {
        const stars = [[0.14, 0.22], [0.29, 0.56], [0.44, 0.18], [0.58, 0.44], [0.72, 0.26], [0.85, 0.62], [0.22, 0.78], [0.65, 0.76], [0.9, 0.2]];
        for (const [fx, fy] of stars) {
          bgPlot.append(svgEl('rect', {
            x: (cfg.plotL + fx * cfg.plotW).toFixed(1),
            y: (y1 + fy * hPx).toFixed(1),
            width: 2.4, height: 2.4,
            fill: 'var(--text)', 'fill-opacity': 0.32,
          }));
        }
      } else if (role !== 'void' && hPx > 32) {
        const clouds = [[0.16, 0.24, Math.min(44, cfg.plotW * 0.18), 7.5], [0.6, 0.38, Math.min(54, cfg.plotW * 0.22), 8.5], [0.35, 0.58, Math.min(36, cfg.plotW * 0.15), 6.5]];
        for (const [fx, fy, cw, ch] of clouds) {
          bgPlot.append(svgEl('rect', {
            x: (cfg.plotL + fx * Math.max(10, cfg.plotW - cw)).toFixed(1),
            y: (y1 + fy * hPx).toFixed(1),
            width: cw.toFixed(1), height: ch, rx: 1,
            fill: 'var(--ore-sky-cloud)',
          }));
        }
        // Тонка піксельна кромка трави на рівні поверхні Верхнього світу
        if (cfg.dimId === 'minecraft:overworld' && role === 'surface') {
          const gUrl = strataTileUrl('minecraft:grass_block');
          if (gUrl) {
            const gy = y2 - 7;
            const gId = `${pfx}-ovg-${Math.round(gy)}`;
            defsKids.push(svgEl('pattern', {
              id: gId, width: 20, height: 20, patternUnits: 'userSpaceOnUse',
              patternTransform: `translate(0, ${gy.toFixed(1)})`,
            }, svgEl('image', { href: gUrl, width: 20, height: 20, preserveAspectRatio: 'none', style: 'image-rendering: pixelated' })));
            bgCore.append(svgEl('rect', { x: cfg.coreX, y: gy.toFixed(1), width: cfg.coreW, height: 7, fill: `url(#${gId})` }));
            bgPlot.append(svgEl('rect', { x: cfg.plotL, y: gy.toFixed(1), width: cfg.plotW, height: 5.5, fill: `url(#${gId})`, 'fill-opacity': 0.45 }));
          }
        }
      }
    }

    if (y1 > cfg.padT + 2) {
      bgPlot.append(svgEl('line', { class: 'soc-stratum-sep', x1: cfg.plotL, y1: y1.toFixed(1), x2: plotR, y2: y1.toFixed(1) }));
    }
    if (cfg.showTags !== false && hPx >= minTagH && label) {
      const shortLbl = label.replace(/\s*\([^)]*\)/g, '');
      const tw = Math.min(cfg.plotW - 16, estTagPx(shortLbl, 9.2) + 11);
      const tx = cfg.plotL + 6;
      const ty = y1 + 5;
      bgPlot.append(
        svgEl('rect', { class: 'soc-stratum-tag-bg', x: tx.toFixed(1), y: ty.toFixed(1), width: tw.toFixed(1), height: 14.5, rx: 3 }),
        svgEl('text', { class: 'soc-stratum-tag-txt', x: (tx + 5.5).toFixed(1), y: (ty + 10.3).toFixed(1) }, shortLbl),
      );
    }
  }

  return { defs: svgEl('defs', {}, ...defsKids), bgCore, bgPlot };
}

/** Міні-смуга порід для карток 8 вимірів у режимі «Усі виміри» (з реальними 16×16 текстурами порід).
 * @param {any} prof @param {string} [dimId] */
export function buildTexturedMiniStrata(prof, dimId = '') {
  const pfx = `ms${uidSeq++}`;
  const yMin = prof.yMin;
  const yMax = prof.yMax;
  const span = Math.max(1, yMax - yMin);
  const W = 220;
  const H = 16;
  const xOf = (/** @type {number} */ y) => ((Math.max(yMin, Math.min(yMax, y)) - yMin) / span) * W;

  const defsKids = [
    svgEl('clipPath', { id: `${pfx}-c` }, svgEl('rect', { x: 0, y: 2, width: W, height: 12, rx: 2.5 })),
  ];
  const barG = svgEl('g', { 'clip-path': `url(#${pfx}-c)` });
  /** @type {Map<string, string>} */
  const patMap = new Map();
  let pSeq = 0;

  for (const s of prof.strata || []) {
    const x1 = xOf(s.yMin);
    const wPx = Math.max(2, xOf(s.yMax) - x1);
    const blk = resolveStratumBlock(dimId, s);
    const url = blk ? strataTileUrl(blk) : '';
    if (url) {
      let pid = patMap.get(blk);
      if (!pid) {
        pid = `${pfx}-p${pSeq++}`;
        patMap.set(blk, pid);
        defsKids.push(svgEl('pattern', { id: pid, width: 14, height: 14, patternUnits: 'userSpaceOnUse' },
          svgEl('image', { href: url, width: 14, height: 14, preserveAspectRatio: 'none', style: 'image-rendering: pixelated' })));
      }
      barG.append(svgEl('rect', { x: x1.toFixed(1), y: 2, width: wPx.toFixed(1), height: 12, fill: `url(#${pid})` },
        svgEl('title', {}, `${s.label} (Y ${s.yMin}..${s.yMax})`)));
      if (s.role === 'lava') {
        barG.append(svgEl('rect', { x: x1.toFixed(1), y: 2, width: wPx.toFixed(1), height: 12, fill: 'var(--ore-lava-bot)' }));
      } else if (s.role === 'water') {
        barG.append(svgEl('rect', { x: x1.toFixed(1), y: 2, width: wPx.toFixed(1), height: 12, fill: 'var(--ore-water-bot)' }));
      }
    } else {
      barG.append(svgEl('rect', { class: `soc-st-${s.role || 'stone'}`, x: x1.toFixed(1), y: 2, width: wPx.toFixed(1), height: 12 },
        svgEl('title', {}, `${s.label} (Y ${s.yMin}..${s.yMax})`)));
    }
  }
  return { defs: svgEl('defs', {}, ...defsKids), barG, W, H, xOf };
}
